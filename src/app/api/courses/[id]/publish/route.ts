import { NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/server/db";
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
 * 코스 게시 + 인증: { showTasteCards, agreed, photos: [{ stopIndex, photoUrl, tags, bookingProvider?, bookingUrl? }] }
 * 모든 장소에 사진이 있으면 🏅 인증 코스가 되고, 처음 인증한 코스면 하루 한 번 발자국 3개를 받아요.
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

  const verified = stops.length > 0 && photos.length === stops.length;
  const firstVerify = verified && !course.verifiedAt;
  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    await tx.stopPhoto.deleteMany({ where: { courseId: id } });
    if (photos.length) await tx.stopPhoto.createMany({ data: photos });
    const updated = await tx.course.update({
      where: { id },
      data: {
        isPublic: true,
        publishedAt: course.publishedAt ?? now,
        showTasteCards: b.showTasteCards !== false,
        isVerified: verified,
        verifiedAt: verified ? (course.verifiedAt ?? now) : null,
        coverPhotoUrl: [...photos].sort((a, c) => a.stopIndex - c.stopIndex)[0]?.photoUrl ?? null,
      },
    });
    const reward = firstVerify ? await grantVerifyReward(tx, user.id, course.title) : 0;
    return { updated, reward };
  });

  return NextResponse.json({
    course: toMyCourse(result.updated),
    reward: result.reward,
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
