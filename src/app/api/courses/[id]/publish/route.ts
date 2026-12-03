import { NextResponse, after } from "next/server";
import { publishEvents, recordPlaceEvents } from "@/lib/server/placeEvents";
import type { Prisma } from "@/generated/prisma/client";
import { db, writePublishMeta } from "@/lib/server/db";
import { cleanPublishMeta } from "@/lib/server/publishMeta";
import { toMyCourse } from "@/lib/server/mappers";
import { grantVerifyReward, VERIFY_REWARD } from "@/lib/server/rewards";
import { isOwnUploadUrl } from "@/lib/server/s3";
import { jsonError, withUser } from "@/lib/server/session";
import { readJson } from "@/lib/server/validate";
import { isLodging, validBookingUrl } from "@/lib/booking";
import type { BookingProvider, EditorStop, StoredTag } from "@/lib/types";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };
const MAX_TAGS = 8;

/**
 * 코스 게시 + 인증: { showTasteCards, agreed, photos: [{ stopIndex, photoUrl, tags, bookingProvider?, bookingUrl? }],
 *   visibility: "public" | "link", coverUrl?, meta?: PublishMeta }
 * - 모든 장소에 사진이 있으면 🏅 인증 코스가 되고, 처음 인증한 코스면 하루 한 번 발자국 3개를 받아요. 사진이 일부만 있어도 게시할 수 있어요
 * - visibility "link"면 커뮤니티 목록에는 안 올리고, 공유 링크를 받은 사람만 봐요
 * - meta(소개글·해시태그·추천 대상·공개 항목·별점·한줄평·추가 사진)는 Course.publishMeta에 (DB 업그레이드 전이면 metaSaved=false)
 */
export const POST = withUser<Ctx>(async (user, { params }, req) => {
  const { id } = await params;
  const b = await readJson(req, 64 * 1024);
  if (!b) return jsonError(400, "요청 형식이 올바르지 않아요");
  const prisma = db();
  const course = await prisma.course.findFirst({ where: { id, userId: user.id } });
  if (!course) return jsonError(404, "코스를 찾을 수 없어요");
  const stops = (Array.isArray(course.spots) ? course.spots : []) as unknown as EditorStop[];

  const rawPhotos = Array.isArray(b.photos) ? (b.photos as Record<string, unknown>[]) : [];
  const seen = new Set<number>();
  const photos: Prisma.StopPhotoCreateManyInput[] = [];
  for (const p of rawPhotos) {
    const i = Number(p?.stopIndex);
    if (!Number.isInteger(i) || i < 0 || i >= stops.length || seen.has(i)) return jsonError(400, "사진의 장소 정보가 올바르지 않아요");
    seen.add(i);
    if (!isOwnUploadUrl(p.photoUrl, user.id)) return jsonError(400, "직접 올린 사진만 쓸 수 있어요");
    const tags: StoredTag[] = [];
    for (const t of Array.isArray(p.tags) ? (p.tags as Record<string, unknown>[]).slice(0, MAX_TAGS) : []) {
      const x = Number(t?.x), y = Number(t?.y);
      const label = String(t?.label ?? "").trim().slice(0, 30);
      if (!(x >= 0 && x <= 100 && y >= 0 && y <= 100) || !label || (t.kind !== "menu" && t.kind !== "spot")) {
        return jsonError(400, "태그 정보가 올바르지 않아요");
      }
      tags.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, kind: t.kind, label });
    }
    const place = stops[i].options[stops[i].selected];
    let bookingProvider: BookingProvider | null = null;
    let bookingUrl: string | null = null;
    if (p.bookingProvider && p.bookingUrl) {
      if (!isLodging(place.category)) return jsonError(400, "예약 링크는 숙소에만 달 수 있어요");
      bookingProvider = p.bookingProvider as BookingProvider;
      bookingUrl = String(p.bookingUrl).trim();
      if (!validBookingUrl(bookingProvider, bookingUrl)) return jsonError(400, "고른 예약처의 링크(https)가 맞는지 확인해 주세요");
    }
    photos.push({ courseId: id, stopIndex: i, placeId: place.id, placeName: place.name, photoUrl: p.photoUrl as string, tags: tags as object[], bookingProvider, bookingUrl });
  }
  if (photos.length && b.agreed !== true) {
    return jsonError(400, "직접 촬영한 사진이라는 안내에 동의해 주세요", "AGREEMENT_REQUIRED");
  }

  // 게시 꾸미기: 장소별 내용은 지금 그 자리에 있는 장소일 때만 남겨요
  const meta = cleanPublishMeta(b.meta, stops.length, user.id);
  if (meta.stops) {
    for (const [k, m] of Object.entries(meta.stops)) {
      const s = stops[Number(k)];
      if (!s || s.options[s.selected]?.id !== m.placeId) delete meta.stops[k];
    }
  }
  const visibility = b.visibility === "link" ? "link" : "public";
  // 커버 사진: 고른 사진이 이번에 올린 사진 중 하나면 그것, 아니면 첫 장소 사진
  const allPhotos = [...photos.map((p) => p.photoUrl), ...Object.values(meta.stops ?? {}).flatMap((m) => m.photos ?? [])];
  const firstMain = [...photos].sort((a, c) => a.stopIndex - c.stopIndex)[0]?.photoUrl ?? allPhotos[0] ?? null;
  const cover = typeof b.coverUrl === "string" && allPhotos.includes(b.coverUrl) ? b.coverUrl : firstMain;

  const verified = stops.length > 0 && photos.length === stops.length;
  const firstVerify = verified && !course.verifiedAt;
  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    await tx.stopPhoto.deleteMany({ where: { courseId: id } });
    if (photos.length) await tx.stopPhoto.createMany({ data: photos });
    const updated = await tx.course.update({
      where: { id },
      data: {
        isPublic: visibility === "public",
        publishedAt: visibility === "public" ? (course.publishedAt ?? now) : course.publishedAt,
        showTasteCards: b.showTasteCards !== false,
        isVerified: verified,
        verifiedAt: verified ? (course.verifiedAt ?? now) : null,
        coverPhotoUrl: cover,
      },
    });
    const reward = firstVerify ? await grantVerifyReward(tx, user.id, course.title) : 0;
    return { updated, reward };
  });
  const metaSaved = await writePublishMeta(id, meta);
  // 행동 기록: 남은 장소 kept · 사진 올린 장소 verified · 별점 rated (같은 코스에서는 장소·종류마다 한 번만, 응답 뒤에)
  const ratings = Object.fromEntries(
    Object.entries(meta.stops ?? {}).flatMap(([k, m]) => (typeof m.rating === "number" ? [[Number(k), m.rating]] : [])),
  ) as Record<number, number>;
  after(() =>
    recordPlaceEvents(
      publishEvents(stops, photos.map((p) => p.stopIndex), ratings),
      { courseId: id, userId: user.id, region: course.region },
    ),
  );

  return NextResponse.json({
    course: toMyCourse(result.updated),
    reward: result.reward,
    visibility,
    metaSaved,
    rewardNote: firstVerify && !result.reward ? `인증 보상(발자국 ${VERIFY_REWARD}개)은 하루에 한 번만 받을 수 있어요` : undefined,
  });
});

/** 게시 취소 (사진은 남겨 둬요. 다시 게시하면 그대로 보여요) */
export const DELETE = withUser<Ctx>(async (user, { params }) => {
  const { id } = await params;
  const { count } = await db().course.updateMany({ where: { id, userId: user.id }, data: { isPublic: false } });
  if (!count) return jsonError(404, "코스를 찾을 수 없어요");
  return NextResponse.json({ ok: true });
});
