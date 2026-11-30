/**
 * 카카오 로컬 API (키워드로 장소 검색)
 * https://developers.kakao.com/docs/latest/ko/local/dev-guide#search-by-keyword
 * 서버 전용 모듈입니다. 클라이언트 컴포넌트에서 import 하지 마세요.
 */

const BASE = process.env.KAKAO_LOCAL_BASE_URL || "https://dapi.kakao.com";

export type Bucket = "food" | "cafe" | "play";

export interface KakaoPlace {
  id: string;
  name: string;
  /** 예: "음식점 > 한식 > 국밥" */
  categoryName: string;
  /** 예: FD6(음식점), CE7(카페), AT4(관광명소), CT1(문화시설) */
  groupCode: string;
  address: string;
  phone: string;
  x: number;
  y: number;
  url: string;
  bucket: Bucket;
}

interface KakaoDoc {
  id: string;
  place_name: string;
  category_name: string;
  category_group_code: string;
  address_name: string;
  road_address_name: string;
  phone: string;
  x: string;
  y: string;
  place_url: string;
}

export class KakaoError extends Error {}

function bucketOf(groupCode: string, categoryName: string): Bucket {
  if (groupCode === "CE7" || /카페|디저트|제과|베이커리/.test(categoryName)) return "cafe";
  if (groupCode === "FD6" || categoryName.startsWith("음식점")) return "food";
  return "play";
}

function toPlace(d: KakaoDoc): KakaoPlace {
  return {
    id: d.id,
    name: d.place_name,
    categoryName: d.category_name,
    groupCode: d.category_group_code,
    address: d.road_address_name || d.address_name,
    phone: d.phone,
    x: Number(d.x),
    y: Number(d.y),
    url: d.place_url,
    bucket: bucketOf(d.category_group_code, d.category_name),
  };
}

async function keyword(
  key: string,
  query: string,
  opts: { size?: number; x?: number; y?: number; radius?: number } = {},
): Promise<KakaoPlace[]> {
  const params = new URLSearchParams({ query, size: String(opts.size ?? 15) });
  if (opts.x && opts.y) {
    params.set("x", String(opts.x));
    params.set("y", String(opts.y));
    params.set("radius", String(opts.radius ?? 3000));
  }
  const res = await fetch(`${BASE}/v2/local/search/keyword.json?${params}`, {
    headers: { Authorization: `KakaoAK ${key}` },
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (res.status === 401 || res.status === 403) throw new KakaoError("카카오 REST API 키가 올바르지 않거나 로컬 API 권한이 없어요");
  if (!res.ok) throw new KakaoError(`카카오 로컬 API 오류 (${res.status})`);
  const json = (await res.json()) as { documents?: KakaoDoc[] };
  return (json.documents ?? []).map(toPlace);
}

/** 취향 카드 → 추가 검색 키워드 */
const TASTE_QUERIES: Record<string, string[]> = {
  "감성 카페": ["감성카페"],
  "디저트 투어": ["디저트"],
  "로컬 맛집": ["노포 맛집"],
  "느긋한 산책": ["공원", "산책로"],
  "전시·문화": ["전시", "미술관"],
  "사진 명소": ["포토스팟"],
  "분위기 좋은 술집": ["와인바", "이자카야"],
  "소품·쇼핑": ["소품샵"],
  "조용한 곳": ["북카페"],
  "체험·액티비티": ["공방 체험"],
  "반려견 동반": ["애견동반"],
  "부모님과 편하게": ["한정식"],
};

export interface CollectResult {
  fixed: KakaoPlace[];
  /** 고정 장소를 뺀 후보 (최대 30곳) */
  candidates: KakaoPlace[];
  unresolvedMustVisit: string[];
}

/**
 * 지역의 실제 식당·카페·놀거리를 25~30곳 모읍니다.
 * 필수 방문 장소는 먼저 검색해 고정합니다.
 */
export async function collectPlaces(input: {
  region: string;
  tasteCards: string[];
  timeSlot: string;
  mustVisit: string[];
}): Promise<CollectResult> {
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key) throw new KakaoError("KAKAO_REST_API_KEY 가 없어요");
  const { region } = input;

  // 1) 필수 방문 장소 우선 검색
  const fixed: KakaoPlace[] = [];
  const unresolvedMustVisit: string[] = [];
  for (const name of input.mustVisit) {
    const hit = (await keyword(key, `${region} ${name}`, { size: 1 }))[0] ?? (await keyword(key, name, { size: 1 }))[0];
    if (hit && !fixed.some((f) => f.id === hit.id)) fixed.push(hit);
    else if (!hit) unresolvedMustVisit.push(name);
  }

  // 2) 지역 중심 좌표 (필수 장소가 있으면 그 근처를 중심으로)
  const center = fixed[0] ?? (await keyword(key, region, { size: 1 }))[0];
  const near = center ? { x: center.x, y: center.y, radius: 4000 } : {};

  // 3) 기본 + 취향 기반 키워드
  const queries: [string, number][] = [
    ["맛집", 15],
    ["카페", 15],
    ["가볼만한곳", 15],
    ["놀거리", 10],
  ];
  if (input.timeSlot === "저녁" || input.timeSlot === "하루 종일") queries.push(["술집", 10]);
  for (const card of input.tasteCards) for (const q of TASTE_QUERIES[card] ?? []) queries.push([q, 10]);

  const results = await Promise.allSettled(
    queries.map(([q, size]) => keyword(key, `${region} ${q}`, { size, ...near })),
  );
  const firstError = results.find((r) => r.status === "rejected");
  const lists = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  if (!lists.length && firstError?.status === "rejected") throw firstError.reason;

  // 4) 중복 제거 후 카테고리별로 고르게 (맛집·카페·놀거리 각 최대 10곳)
  const seen = new Set(fixed.map((f) => f.id));
  const byBucket: Record<Bucket, KakaoPlace[]> = { food: [], cafe: [], play: [] };
  const maxLen = Math.max(...lists.map((l) => l.length), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const list of lists) {
      const p = list[i];
      if (!p || seen.has(p.id)) continue;
      seen.add(p.id);
      byBucket[p.bucket].push(p);
    }
  }
  const take = (b: Bucket, n: number) => byBucket[b].splice(0, n);
  const candidates = [...take("food", 10), ...take("cafe", 10), ...take("play", 10)];
  // 한쪽이 부족하면 남은 것으로 30곳까지 채움
  const rest = [...byBucket.food, ...byBucket.cafe, ...byBucket.play];
  while (candidates.length < 30 && rest.length) candidates.push(rest.shift()!);

  if (candidates.length < 8) {
    throw new KakaoError(`'${region}' 주변에서 찾은 장소가 너무 적어요 (${candidates.length}곳). 지역 이름을 더 구체적으로 입력해 주세요`);
  }
  return { fixed, candidates, unresolvedMustVisit };
}
