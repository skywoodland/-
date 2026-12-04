/**
 * 직장인 점심 추천 글
 * GET  /api/office/posts?x=&y=&r=1000&kind=restaurant|cafe&tags=fast,solo&users=1&sort=mix|latest|popular|near&seed=&cursor=0&placeId=
 *      tags: 고른 칩을 모두 가진 글만 (예전 tag=fast 한 개도 읽어요), users=1: '맘대로 에디터' 글을 빼고 사용자가 쓴 글만
 *      로그인 없이 볼 수 있어요. 기준 좌표가 없으면 전국
 *      sort=mix(둘러보기): 시드마다 다른 가중 무작위 순서 (`src/lib/server/feedMix.ts`), 기준 위치가 있으면 그 반경 안에서만
 * POST /api/office/posts { place: { id, name, x, y }, tags[1~5], tip?(소개글 300자), photos?, meta?(제목·별점·메뉴·해시태그·상황) } (로그인 + 내 직장 등록)
 *      → { post, updated, metaSaved } (metaSaved false = 12단계 SQL 전이라 꾸미기만 저장 못 함)
 *      같은 가게에 이미 쓴 글이 있으면 그 글을 고쳐요 (한 사람이 한 가게에 글 1개)
 */
import { after, NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { haversineMeters } from "@/lib/itinerary";
import { OFFICE_PHOTO_MAX, cleanOfficeMeta, cleanOfficeTags, type OfficeKind } from "@/lib/office";
import { OFFICIAL_LUNCH_PREFIX } from "@/lib/officialOffice";
import { db } from "@/lib/server/db";
import {
  boxWhere,
  officeGuard,
  parseCenter,
  parseRadius,
  postInclude,
  refreshOfficePlace,
  cleanOfficeBody,
  toPostDtos,
  verifyOfficePlace,
  writeOfficeMeta,
} from "@/lib/server/office";
import { ensureOfficialLunch } from "@/lib/server/officialOffice";
import { cleanSeed, mixOrder } from "@/lib/server/feedMix";
import { isOwnUploadUrl } from "@/lib/server/s3";
import { dbErrorText, jsonError, withUser } from "@/lib/server/session";
import { viewerIdOf } from "@/lib/server/viewer";
import { readJson } from "@/lib/server/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE = 20;
/** 반경 안 글을 거리·인기로 정렬하려고 한 번에 읽는 최대 수 */
const SCAN = 400;
const DAILY_POSTS = 10;

export async function GET(req: Request) {
  if (!process.env.DATABASE_URL) return jsonError(500, "서버에 DATABASE_URL이 설정되지 않았어요", "MISSING_KEYS");
  const q = new URL(req.url).searchParams;
  const center = parseCenter(q);
  const radius = parseRadius(q);
  const kind = q.get("kind") === "cafe" ? "cafe" : q.get("kind") === "restaurant" ? "restaurant" : null;
  const tags = [...new Set((q.get("tags") ?? q.get("tag") ?? "").split(",").map((t) => t.trim().slice(0, 20)).filter(Boolean))].slice(0, 10);
  const usersOnly = q.get("users") === "1";
  const sortQ = q.get("sort");
  const sort = sortQ === "popular" ? "popular" : sortQ === "near" && center ? "near" : sortQ === "mix" ? "mix" : "latest";
  const seed = cleanSeed(q.get("seed"));
  const skip = Math.max(0, Number(q.get("cursor")) || 0);
  const placeId = (q.get("placeId") ?? "").replace(/^kakao-/, "").slice(0, 20);
  // 운영팀 에디터 점심 글을 응답 뒤에 확인 (서버마다 6시간에 한 번)
  after(() => ensureOfficialLunch());

  try {
    return await officeGuard(async () => {
      const prisma = db();
      const where: Prisma.OfficePostWhereInput = {
        hidden: false,
        ...(placeId ? { placeId } : center ? boxWhere(center.x, center.y, radius) : {}),
        ...(kind ? { placeKind: kind } : {}),
        ...(tags.length ? { tags: { hasEvery: tags } } : {}),
        ...(usersOnly ? { NOT: { id: { startsWith: OFFICIAL_LUNCH_PREFIX } } } : {}),
      };
      const orderBy: Prisma.OfficePostOrderByWithRelationInput[] =
        sort === "popular" ? [{ likesCount: "desc" }, { createdAt: "desc" }] : [{ createdAt: "desc" }];
      const [rows, me] = await Promise.all([
        (center || sort === "mix") && !placeId
          ? prisma.officePost.findMany({ where, include: postInclude, orderBy, take: SCAN })
          : prisma.officePost.findMany({ where, include: postInclude, orderBy, skip, take: PAGE + 1 }),
        viewerIdOf(),
      ]);
      let list = rows;
      let nextCursor: number | null = null;
      if ((center || sort === "mix") && !placeId) {
        // 상자 안에서 정확한 거리로 한 번 더 거르고, 가까운 순이면 거리로 정렬
        let inRange = center ? rows.filter((r) => haversineMeters(center, { x: r.lng, y: r.lat }) <= radius) : rows;
        if (sort === "near" && center) {
          const d = (r: (typeof rows)[number]) => haversineMeters(center, { x: r.lng, y: r.lat });
          inRange = [...inRange].sort((a, b) => d(a) - d(b));
        }
        if (sort === "mix") inRange = mixOrder(inRange, seed, (r) => ({ id: r.id, popularity: r.likesCount * 2, at: r.createdAt }));
        nextCursor = inRange.length > skip + PAGE ? skip + PAGE : null;
        list = inRange.slice(skip, skip + PAGE);
      } else {
        nextCursor = rows.length > PAGE ? skip + PAGE : null;
        list = rows.slice(0, PAGE);
      }
      return NextResponse.json({ posts: await toPostDtos(list, me, center), nextCursor });
    });
  } catch (e) {
    console.error("[office/posts]", e);
    return jsonError(500, dbErrorText(e), "DB_ERROR");
  }
}

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export const POST = withUser<unknown>(async (user, _ctx, req) =>
  officeGuard(async () => {
    const prisma = db();
    const b = await readJson(req, 16 * 1024);
    const p = (b?.place ?? {}) as Record<string, unknown>;
    const placeIn = { id: clean(p.id, 30), name: clean(p.name, 60), x: Number(p.x), y: Number(p.y) };
    if (!/^(kakao-)?\d{1,20}$/.test(placeIn.id) || !placeIn.name || !(placeIn.x > 124 && placeIn.y > 33)) {
      return jsonError(400, "추천할 식당이나 카페를 골라 주세요");
    }
    const workplace = await prisma.workplace.findUnique({ where: { userId: user.id }, select: { userId: true } });
    if (!workplace) return jsonError(403, "내 직장을 먼저 등록해 주세요", "NO_WORKPLACE");

    const since = new Date(Date.now() - 86400_000);
    const today = await prisma.officePost.count({ where: { userId: user.id, createdAt: { gte: since } } });

    const place = await verifyOfficePlace(placeIn);
    if (typeof place === "string") return jsonError(422, place);
    const tags = cleanOfficeTags(place.kind as OfficeKind, b?.tags);
    if (!tags.length) return jsonError(400, "칩을 1개 이상 골라 주세요");
    const tip = cleanOfficeBody(b?.tip) || null;
    const meta = cleanOfficeMeta(b?.meta);
    const photos = (Array.isArray(b?.photos) ? b.photos : []).filter((u): u is string => isOwnUploadUrl(u, user.id)).slice(0, OFFICE_PHOTO_MAX);

    const existing = await prisma.officePost.findUnique({ where: { userId_placeId: { userId: user.id, placeId: place.id } }, select: { id: true } });
    if (!existing && today >= DAILY_POSTS) return jsonError(429, `추천은 하루 ${DAILY_POSTS}곳까지 남길 수 있어요`);
    const data = {
      placeName: place.name,
      placeKind: place.kind,
      category: place.category,
      categoryName: place.categoryName,
      address: place.address,
      lat: place.y,
      lng: place.x,
      tags,
      tip,
      photos,
    };
    const row = existing
      ? await prisma.officePost.update({ where: { id: existing.id }, data, include: postInclude })
      : await prisma.officePost.create({ data: { userId: user.id, placeId: place.id, ...data }, include: postInclude });
    const metaSaved = await writeOfficeMeta(row.id, meta);
    after(() => refreshOfficePlace(place.id));
    const [post] = await toPostDtos([row], user.id);
    return NextResponse.json({ post, updated: !!existing, metaSaved });
  }),
);
