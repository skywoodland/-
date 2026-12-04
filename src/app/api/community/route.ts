import { after, NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { auth } from "@/auth";
import { db } from "@/lib/server/db";
import { feedInclude, toFeed } from "@/lib/server/community";
import { ensureOfficialCourses } from "@/lib/server/officialCourses";
import { dbErrorText, jsonError, missingAuthEnv } from "@/lib/server/session";
import { inKorea } from "@/lib/server/here";
import { kmBetween } from "@/lib/regions";
import { parseArea } from "@/lib/areas";
import { areaIndex, idsInArea } from "@/lib/server/areas";
import { cleanSeed, mixOrder } from "@/lib/server/feedMix";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const PAGE = 20;
/** [📍 내 위치]: 코스 장소 중 하나라도 이 거리 안에 있으면 보여 줘요 */
const NEAR_KM = 5;
/** 내 위치로 볼 때 거리를 계산해 볼 최대 코스 수 */
const NEAR_SCAN = 600;
/** 둘러보기: 최근 코스 중 이만큼을 섞어서 보여 줘요 */
const MIX_SCAN = 400;

/** 코스 장소 중 기준점에서 가장 가까운 거리(km). 좌표가 없으면 Infinity */
function nearestKm(spots: unknown, at: { x: number; y: number }) {
  let best = Infinity;
  for (const s of (Array.isArray(spots) ? spots : []) as { options?: { x?: number; y?: number }[]; selected?: number }[]) {
    const p = s?.options?.[s.selected ?? 0];
    if (typeof p?.x === "number" && typeof p?.y === "number") best = Math.min(best, kmBetween(at, { x: p.x, y: p.y }));
  }
  return best;
}

async function viewerId() {
  if (missingAuthEnv().length) return null;
  try {
    return (await auth())?.user?.id ?? null;
  } catch {
    return null;
  }
}

/** 커뮤니티 피드 (로그인 없이 볼 수 있어요): ?area=경기/파주시/헤이리&near=x,y&sort=mix|popular|latest&seed=&verified=1&cursor=
 *  sort=mix(둘러보기, 기본): 시드마다 다른 가중 무작위 순서 (`src/lib/server/feedMix.ts`). 같은 시드면 [더 보기]로 이어져요
 *  area: 시·도 / 시·군·구 / 동네 (코스 장소 주소 기준, `src/lib/server/areas.ts`)
 *  near가 있으면 지역 대신 그 좌표 5km 안에 장소가 있는 코스만 (좌표는 거르는 데만 쓰고 남기지 않아요) */
export async function GET(req: Request) {
  if (!process.env.DATABASE_URL) return jsonError(500, "서버에 DATABASE_URL이 설정되지 않았어요", "MISSING_KEYS");
  const q = new URL(req.url).searchParams;
  const area = parseArea(q.get("area"));
  const sortQ = q.get("sort");
  const sort = sortQ === "latest" ? "latest" : sortQ === "popular" ? "popular" : "mix";
  const seed = cleanSeed(q.get("seed"));
  const skip = Math.max(0, Number(q.get("cursor")) || 0);
  const [nx, ny] = (q.get("near") ?? "").split(",").map(Number);
  const near = q.has("near") && inKorea(nx, ny) ? { x: nx, y: ny } : null;
  if (q.has("near") && !near) return jsonError(422, "한국 안에서만 위치로 찾을 수 있어요", "OUT_OF_KOREA");
  // 운영팀 코스(맘대로 에디터)를 정의와 맞춰 둬요 (응답 뒤, 서버마다 6시간에 한 번)
  after(() => ensureOfficialCourses());
  try {
    const prisma = db();
    const ix = await areaIndex();
    const ids = near ? null : idsInArea(ix, area);
    const where: Prisma.CourseWhereInput = {
      isPublic: true,
      ...(ids ? { id: { in: ids } } : {}),
      ...(q.get("verified") === "1" ? { isVerified: true } : {}),
    };
    const orderBy: Prisma.CourseOrderByWithRelationInput[] =
      sort !== "popular" ? [{ publishedAt: "desc" }] : [{ likesCount: "desc" }, { savesCount: "desc" }, { publishedAt: "desc" }];
    const [found, me] = await Promise.all([
      near || sort === "mix"
        ? prisma.course.findMany({ where, include: feedInclude, orderBy, take: near ? NEAR_SCAN : MIX_SCAN })
        : prisma.course.findMany({ where, include: feedInclude, orderBy, skip, take: PAGE + 1 }),
      viewerId(),
    ]);
    // 내 위치: 정한 순서(인기·최신)는 그대로, 5km 안에 장소가 있는 코스만
    const inRange = near ? found.filter((c) => nearestKm(c.spots, near) <= NEAR_KM) : found;
    // 둘러보기: 시드로 섞은 뒤 자르기
    const ordered =
      sort === "mix"
        ? mixOrder(inRange, seed, (c) => ({ id: c.id, popularity: c.likesCount * 2 + c.savesCount * 2 + c.commentsCount, at: c.publishedAt ?? c.createdAt }))
        : inRange;
    const rows = near || sort === "mix" ? ordered.slice(skip, skip + PAGE + 1) : found;
    const page = rows.slice(0, PAGE);
    const liked = me
      ? new Set((await prisma.like.findMany({ where: { userId: me, courseId: { in: page.map((r) => r.id) } }, select: { courseId: true } })).map((l) => l.courseId))
      : new Set<string>();
    return NextResponse.json({
      courses: page.map((r) => toFeed(r, liked.has(r.id))),
      nextCursor: rows.length > PAGE ? skip + PAGE : null,
      areas: ix.tree,
    });
  } catch (e) {
    console.error("[community]", e);
    return jsonError(500, dbErrorText(e), "DB_ERROR");
  }
}
