/**
 * 필수 방문 장소 자동완성 (카카오 로컬 키워드 검색)
 * GET /api/places/search?q=스타벅스&region=성수동
 * - region이 있으면 그 지역 중심 반경 20km 안에서 정확도 순서로 보여 줘요 (검색어와 가장 잘 맞는 곳이 위로)
 * - 근처에 없거나 region이 없으면 정확도 순 전국 검색
 */
import { isNotDestination, keyword, type KakaoPlace } from "@/lib/server/kakao";
import { CourseGenError } from "@/lib/server/errors";
import { shortCategory } from "@/lib/server/toPlace";
import { jsonError, withUser } from "@/lib/server/session";
import type { PlaceSuggestion } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 지역 이름 → 중심 좌표 (같은 지역을 매번 다시 찾지 않도록 서버 메모리에 잠깐 보관) */
const centers = new Map<string, { x: number; y: number } | null>();

async function regionCenter(key: string, region: string) {
  if (centers.has(region)) return centers.get(region)!;
  const hit = (await keyword(key, region, { size: 1 }))[0];
  const c = hit && Number.isFinite(hit.x) && Number.isFinite(hit.y) ? { x: hit.x, y: hit.y } : null;
  if (centers.size > 500) centers.clear();
  centers.set(region, c);
  return c;
}

const toSuggestion = (p: KakaoPlace): PlaceSuggestion => ({
  id: p.id,
  name: p.name,
  category: shortCategory(p.categoryName, p.name),
  address: p.address,
  distance: p.distance,
  x: p.x,
  y: p.y,
});

export const GET = withUser<unknown>(async (_user, _ctx, request) => {
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key) return jsonError(500, "KAKAO_REST_API_KEY가 설정되지 않았어요", "MISSING_KEYS");
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 40);
  const region = (url.searchParams.get("region") ?? "").trim().slice(0, 30);
  // dest=1: 코스로 들르는 곳만 (지하철역·주차장·은행 같은 곳은 빼요). 지역 검색은 역도 보여 줘요
  const destOnly = url.searchParams.get("dest") === "1";
  const keep = (list: KakaoPlace[]) => (destOnly ? list.filter((p) => !isNotDestination(p)) : list);
  if (!q) return Response.json({ places: [], nearby: false });

  try {
    const center = region ? await regionCenter(key, region) : null;
    if (center) {
      const near = keep(await keyword(key, q, { size: 15, ...center, radius: 20000, sort: "accuracy" }));
      if (near.length) return Response.json({ places: near.map(toSuggestion), nearby: true });
    }
    const all = keep(await keyword(key, q, { size: 15 }));
    return Response.json({ places: all.map(toSuggestion), nearby: false });
  } catch (e) {
    if (e instanceof CourseGenError) return jsonError(e.status, e.message, e.code);
    throw e;
  }
});
