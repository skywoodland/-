import { NextResponse } from "next/server";
import type { TransitRoute } from "@/lib/itinerary";
import { mapLimit } from "@/lib/server/places";
import { findTransitRoute, transitEnabled } from "@/lib/server/transit";
import { jsonError, withUser } from "@/lib/server/session";
import { readJson } from "@/lib/server/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 20;

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 60) : "");
/** 한국 안의 좌표인지 (대략) */
const inKorea = (x: number, y: number) => x > 124 && x < 132 && y > 33 && y < 39;

/**
 * 대중교통 구간의 실제 버스·지하철 경로 찾기 (코스 화면이 필요한 구간만 불러요)
 * 요청: { legs: [{ fromId, toId, sx, sy, ex, ey }] } (최대 10개)
 * 응답: { enabled, routes: { "fromId>toId": 경로 | null } } — 찾다가 오류가 난 구간은 빼고 돌려줘요 (다음에 다시 시도)
 */
export const POST = withUser<unknown>(async (_user, _ctx, request) => {
  const b = await readJson(request, 16 * 1024);
  if (!b || !Array.isArray(b.legs)) return jsonError(400, "요청 형식이 올바르지 않아요");
  if (!transitEnabled()) return NextResponse.json({ enabled: false, routes: {} });

  const legs = (b.legs as Record<string, unknown>[]).slice(0, 10).flatMap((l) => {
    const [sx, sy, ex, ey] = [num(l?.sx), num(l?.sy), num(l?.ex), num(l?.ey)];
    const fromId = str(l?.fromId);
    const toId = str(l?.toId);
    if (!fromId || !toId || sx === undefined || sy === undefined || ex === undefined || ey === undefined) return [];
    if (!inKorea(sx, sy) || !inKorea(ex, ey)) return [];
    return [{ key: `${fromId}>${toId}`, sx, sy, ex, ey }];
  });

  const routes: Record<string, TransitRoute | null> = {};
  await mapLimit(legs, 4, async (l) => {
    try {
      routes[l.key] = await findTransitRoute(l.sx, l.sy, l.ex, l.ey);
    } catch (e) {
      console.warn("[transit]", l.key, e instanceof Error ? e.message : e);
    }
  });
  return NextResponse.json({ enabled: true, routes });
});
