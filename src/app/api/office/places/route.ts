/**
 * 모아보기: 기준 위치 근처에서 직장인 추천이 모인 식당·카페 (분류별, AI 요약 포함)
 * GET /api/office/places?x=&y=&r=1000 → { places: OfficePlaceDto[], pending: number }
 *     기준 좌표가 없으면 [전체 보기]: 지역 상관없이 추천 많은 순
 * - 추천 2개 이상인 곳만 (한 사람 의견에 휘둘리지 않게). pending은 1개뿐인 곳 수 (빈 화면 안내용)
 * - 요약이 필요한 곳은 응답 뒤에 몇 곳씩 AI로 다시 써요
 * 로그인 없이 볼 수 있어요.
 */
import { after, NextResponse } from "next/server";
import { haversineMeters } from "@/lib/itinerary";
import { MIN_PLACE_POSTS } from "@/lib/office";
import { db } from "@/lib/server/db";
import { boxWhere, officeGuard, parseCenter, parseRadius, refreshSummaries, toPlaceDto } from "@/lib/server/office";
import { dbErrorText, jsonError } from "@/lib/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PLACES = 200;

export async function GET(req: Request) {
  if (!process.env.DATABASE_URL) return jsonError(500, "서버에 DATABASE_URL이 설정되지 않았어요", "MISSING_KEYS");
  const q = new URL(req.url).searchParams;
  const center = parseCenter(q);
  const radius = parseRadius(q);
  try {
    return await officeGuard(async () => {
      const rows = await db().officePlace.findMany({
        where: { ...(center ? boxWhere(center.x, center.y, radius) : {}), postCount: { gte: center ? 1 : MIN_PLACE_POSTS } },
        orderBy: [{ postCount: "desc" }, { likeCount: "desc" }],
        take: MAX_PLACES * 2,
      });
      const inRange = center ? rows.filter((r) => haversineMeters(center, { x: r.lng, y: r.lat }) <= radius) : rows;
      const shown = inRange.filter((r) => r.postCount >= MIN_PLACE_POSTS).slice(0, MAX_PLACES);
      after(() => refreshSummaries(shown));
      return NextResponse.json({
        places: shown.map((r) => toPlaceDto(r, center)),
        pending: inRange.length - shown.length,
      });
    });
  } catch (e) {
    console.error("[office/places]", e);
    return jsonError(500, dbErrorText(e), "DB_ERROR");
  }
}
