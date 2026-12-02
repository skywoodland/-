/**
 * 고른 지역 근처의 다른 지역 추천 (새 코스 만들기 → 지역을 하나 고르면 추천 칩 3개를 이걸로 바꿔요)
 * GET /api/regions/nearby?name=성수역&x=127.05&y=37.54
 * - 추천 지역 목록(REGION_POOL) 중 12km 안 → 가까운 지하철역(동네 이름) → 관광명소 순으로 3곳
 * - 응답의 center는 두 지역 거리 확인에 써요
 */
import { category, keyword, type KakaoPlace } from "@/lib/server/kakao";
import { jsonError, withUser } from "@/lib/server/session";
import { REGION_COORDS, cleanRegionName, kmBetween, regionCoord } from "@/lib/regions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COUNT = 3;
const POOL_KM = 12;
const cache = new Map<string, { center: { x: number; y: number } | null; suggestions: string[] }>();

export const GET = withUser<unknown>(async (_user, _ctx, request) => {
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key) return jsonError(500, "KAKAO_REST_API_KEY가 설정되지 않았어요", "MISSING_KEYS");
  const url = new URL(request.url);
  const name = cleanRegionName((url.searchParams.get("name") ?? "").slice(0, 30));
  if (!name) return Response.json({ center: null, suggestions: [] });
  const exclude = new Set((url.searchParams.get("exclude") ?? "").split(",").map((s) => s.trim()).filter(Boolean));
  const qx = Number(url.searchParams.get("x"));
  const qy = Number(url.searchParams.get("y"));

  const cacheKey = `${name}|${[...exclude].sort().join(",")}`;
  if (cache.has(cacheKey)) return Response.json(cache.get(cacheKey));

  let center = qx > 124 && qx < 132 && qy > 33 && qy < 39 ? { x: qx, y: qy } : regionCoord(name) ?? null;
  try {
    if (!center) {
      const hit = (await keyword(key, name, { size: 1 }))[0];
      if (hit) center = { x: hit.x, y: hit.y };
    }
    const out: string[] = [];
    const taken = new Set([name, ...exclude]);
    const add = (n: string) => {
      const v = cleanRegionName(n);
      if (!v || taken.has(v) || out.length >= COUNT) return;
      // '성수역'을 고르면 '성수동'처럼 사실상 같은 곳은 빼요
      const stem = (s: string) => s.replace(/(역|동|입구)$/, "");
      if ([...taken].some((t) => stem(t) === stem(v))) return;
      taken.add(v);
      out.push(v);
    };
    if (center) {
      // 1) 추천 지역 목록에서 가까운 곳 (너무 붙어 있는 곳 0.5km 안은 같은 동네라 빼요)
      Object.entries(REGION_COORDS)
        .map(([n, [x, y]]) => ({ n, km: kmBetween(center!, { x, y }) }))
        .filter((r) => r.km >= 0.5 && r.km <= POOL_KM)
        .sort((a, b) => a.km - b.km)
        .forEach((r) => add(r.n));
      // 2) 근처 지하철역 (1~5km, 동네 이름 대신)
      if (out.length < COUNT) {
        const stations = await category(key, "SW8", { ...center, radius: 5000, size: 15 });
        stations
          .map((s: KakaoPlace) => ({ s, km: kmBetween(center!, s) }))
          .filter((r) => r.km >= 1)
          .sort((a, b) => a.km - b.km)
          .forEach((r) => add(r.s.name));
      }
      // 3) 그래도 모자라면 관광명소
      if (out.length < COUNT) {
        const spots = await category(key, "AT4", { ...center, radius: 15000, size: 15 });
        spots.forEach((s) => add(s.name));
      }
    }
    const body = { center, suggestions: out };
    if (cache.size > 300) cache.clear();
    cache.set(cacheKey, body);
    return Response.json(body);
  } catch (e) {
    console.error("[regions/nearby]", e);
    return Response.json({ center, suggestions: [] });
  }
});
