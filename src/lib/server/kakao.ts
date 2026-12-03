/**
 * 카카오 로컬 API (키워드로 장소 검색)
 * https://developers.kakao.com/docs/latest/ko/local/dev-guide#search-by-keyword
 * 서버 전용 모듈입니다. 클라이언트 컴포넌트에서 import 하지 마세요.
 *
 * 여기서 모은 '실제 매장 목록'만 AI에게 넘기고, AI는 이 목록의 id 중에서만 고릅니다.
 */
import type { TasteDetail } from "@/lib/taste";
import type { MustPlace } from "@/lib/types";
import { haversineMeters, type SlotType } from "@/lib/itinerary";
import { MAX_REGION_GAP_KM } from "@/lib/regions";
import { includesEvening } from "@/lib/timeRange";
import { CourseGenError } from "./errors";
import { gateReason, radiusOf, slotOf, tasteQueries, type QueryPlan, type TasteQuery } from "./tasteRules";
import { courseSeed, rankWeight, rngFor, weightedShuffle, type Rng } from "./rng";
import { DEFAULT_MAX_SEARCH_CALLS, interleaveRanked, planSearches, type SearchCall } from "./searchPlan";

const BASE = process.env.KAKAO_LOCAL_BASE_URL || "https://dapi.kakao.com";

export type Bucket = "food" | "cafe" | "play";

export interface KakaoPlace {
  /** 카카오 장소 id (AI가 고르는 기준) */
  id: string;
  name: string; // place_name
  categoryName: string; // category_name, 예: "음식점 > 한식 > 국밥"
  groupCode: string; // category_group_code, 예: FD6 / CE7 / AT4 / CT1
  address: string; // road_address_name (없으면 address_name)
  phone: string;
  x: number; // 경도
  y: number; // 위도
  url: string; // place_url
  bucket: Bucket;
  /** 코스 흐름용 종류: MEAL 식당 · CAFE 카페 · ACTIVITY 놀거리 · BAR 술집 */
  slot: SlotType;
  /** 중심 좌표를 주고 검색했을 때 그 중심에서의 거리(m) */
  distance?: number;
  /** 직접 입력 요청에서 뽑은 검색어로 찾은 곳 (점수 가산, score.ts) */
  requested?: boolean;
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
  distance?: string;
}

function bucketOf(groupCode: string, categoryName: string): Bucket {
  if (groupCode === "CE7" || /카페|디저트|제과|베이커리/.test(categoryName)) return "cafe";
  if (groupCode === "FD6" || categoryName.startsWith("음식점")) return "food";
  return "play";
}

/** 지하철역·주차장·은행·병원·편의점처럼 코스로 '들르는 곳'이 아닌 장소 (놀거리로 섞여 들지 않게) */
const NOT_DESTINATION_GROUPS = new Set(["SW8", "PK6", "OL7", "BK9", "PO3", "HP8", "PM9", "CS2", "AG2", "AC5", "SC4", "AD5", "MT1"]);
export function isNotDestination(k: Pick<KakaoPlace, "groupCode" | "categoryName">) {
  return NOT_DESTINATION_GROUPS.has(k.groupCode) || /^(교통,수송|부동산|금융|의료,건강|공공,사회기관|교육,학원|서비스,산업 > (자동차|주차))/.test(k.categoryName);
}

function toPlace(d: KakaoDoc): KakaoPlace {
  const bucket = bucketOf(d.category_group_code, d.category_name);
  return {
    id: String(d.id),
    name: d.place_name,
    categoryName: d.category_name,
    groupCode: d.category_group_code,
    address: d.road_address_name || d.address_name,
    phone: d.phone,
    x: Number(d.x),
    y: Number(d.y),
    url: d.place_url,
    bucket,
    slot: slotOf({ name: d.place_name, categoryName: d.category_name }, bucket),
    ...(d.distance ? { distance: Number(d.distance) } : {}),
  };
}

type KeywordOpts = { size?: number; page?: number; x?: number; y?: number; radius?: number; sort?: "accuracy" | "distance" };

export async function keyword(key: string, query: string, opts: KeywordOpts = {}): Promise<KakaoPlace[]> {
  return (await keywordPage(key, query, opts)).places;
}

/** 키워드 검색 한 쪽 + 마지막 쪽인지 (카카오는 한 검색어에 최대 3쪽 · 45곳) */
export async function keywordPage(key: string, query: string, opts: KeywordOpts = {}): Promise<{ places: KakaoPlace[]; isEnd: boolean }> {
  const params = new URLSearchParams({ query, size: String(opts.size ?? 15), page: String(opts.page ?? 1) });
  if (opts.x && opts.y) {
    params.set("x", String(opts.x));
    params.set("y", String(opts.y));
    params.set("radius", String(opts.radius ?? 3000));
    if (opts.sort) params.set("sort", opts.sort);
  }
  let res: Response;
  try {
    res = await fetch(`${BASE}/v2/local/search/keyword.json?${params}`, {
      headers: { Authorization: `KakaoAK ${key}` },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
  } catch (e) {
    throw new CourseGenError("KAKAO_API", `카카오 로컬 API에 연결하지 못했어요 ('${query}' 검색)`, 502, String(e));
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    let msg = "";
    try {
      const j = JSON.parse(body);
      msg = j.message || j.msg || j.errorType || "";
    } catch {}
    if (res.status === 401 || res.status === 403) {
      throw new CourseGenError(
        "KAKAO_AUTH",
        `카카오 로컬 API 인증 실패 (${res.status}). KAKAO_REST_API_KEY가 REST API 키가 맞는지, 앱에서 '카카오맵' 사용 설정이 켜져 있는지 확인해 주세요.${msg ? ` [카카오: ${msg}]` : ""}`,
        502,
      );
    }
    throw new CourseGenError("KAKAO_API", `카카오 로컬 API 오류 (${res.status}) '${query}' 검색${msg ? `: ${msg}` : ""}`, 502);
  }
  const json = (await res.json()) as { documents?: KakaoDoc[]; meta?: { is_end?: boolean } };
  const places = (json.documents ?? []).map(toPlace);
  return { places, isEnd: json.meta?.is_end ?? places.length < (opts.size ?? 15) };
}

/**
 * 카테고리로 장소 검색 (좌표 주변의 음식점·카페·관광명소·문화시설 전부).
 * 키워드 검색은 이름·카테고리에 검색어가 들어간 곳만 나와서, 지역 이름이 건물·회사 이름이면 결과가 0이 될 수 있어요.
 * 그럴 때 좌표 주변을 통째로 훑는 데 써요. 실패해도 코스 생성을 멈추지 않게 빈 목록을 돌려줘요.
 */
export async function category(
  key: string,
  code: string,
  opts: { x: number; y: number; radius: number; page?: number; size?: number },
): Promise<KakaoPlace[]> {
  const params = new URLSearchParams({
    category_group_code: code,
    x: String(opts.x),
    y: String(opts.y),
    radius: String(Math.min(20000, Math.max(100, Math.round(opts.radius)))),
    size: String(opts.size ?? 15),
    page: String(opts.page ?? 1),
    sort: "accuracy",
  });
  try {
    const res = await fetch(`${BASE}/v2/local/search/category.json?${params}`, {
      headers: { Authorization: `KakaoAK ${key}` },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { documents?: KakaoDoc[] };
    return (json.documents ?? []).map(toPlace);
  } catch {
    return [];
  }
}

/** 좌표 주변을 훑을 카테고리 (음식점 2쪽, 나머지 1쪽) */
const AREA_SWEEP: { code: string; bucket: TasteQuery["bucket"]; label: string; pages: number }[] = [
  { code: "FD6", bucket: "food", label: "음식", pages: 2 },
  { code: "CE7", bucket: "cafe", label: "카페", pages: 1 },
  { code: "AT4", bucket: "play", label: "놀거리", pages: 1 },
  { code: "CT1", bucket: "play", label: "놀거리", pages: 1 },
];

/** 좌표만 아는 지역 중심을 장소 모양으로 (거리 계산·중심 잡기에만 써요) */
function coordPlace(name: string, x: number, y: number): KakaoPlace {
  return { id: `here-${x.toFixed(4)},${y.toFixed(4)}`, name, categoryName: "", groupCode: "", address: "", phone: "", x, y, url: "", bucket: "play", slot: "ACTIVITY" };
}

/** "IBK연금보험 파스타" → "파스타" (검색어 앞에 붙은 지역 이름 떼기) */
function stripRegion(keywordText: string, region: string) {
  return keywordText.startsWith(`${region} `) ? keywordText.slice(region.length + 1).trim() : keywordText;
}

/* --------------------- 취향 카드 → 카테고리별 검색어 --------------------- */

const FOOD_WORDS: Record<string, string> = {
  "로컬 맛집": "노포 맛집",
  "부모님과 편하게": "한정식",
  "반려견 동반": "애견동반 식당",
};
const CAFE_WORDS: Record<string, string> = {
  "감성 카페": "감성카페",
  "디저트 투어": "디저트카페",
  "조용한 곳": "북카페",
  "반려견 동반": "애견동반 카페",
};
const PLAY_WORDS: Record<string, string> = {
  "전시·문화": "전시",
  "소품·쇼핑": "소품샵",
  "느긋한 산책": "산책 공원",
  "체험·액티비티": "공방 체험",
  "사진 명소": "포토스팟",
};
const DRINK_WORDS: Record<string, string> = {
  "분위기 좋은 술집": "와인바",
};

const pick = (cards: string[], table: Record<string, string>, fallback: string) =>
  cards.map((c) => table[c]).find(Boolean) ?? fallback;

export interface CategoryQuery {
  label: string; // 음식 / 카페 / 놀거리 / 술집
  keyword: string;
}

/** 지역 + 취향 카드로 카테고리별 검색어 3~4개를 만듭니다 */
export function buildCategoryQueries(region: string, tasteCards: string[], timeSlot: string): CategoryQuery[] {
  const qs: CategoryQuery[] = [
    { label: "음식", keyword: `${region} ${pick(tasteCards, FOOD_WORDS, "맛집")}` },
    { label: "카페", keyword: `${region} ${pick(tasteCards, CAFE_WORDS, "카페")}` },
    { label: "놀거리", keyword: `${region} ${pick(tasteCards, PLAY_WORDS, "가볼만한곳")}` },
  ];
  const wantsDrink = tasteCards.some((c) => DRINK_WORDS[c]) || includesEvening(timeSlot);
  if (wantsDrink) qs.push({ label: "술집", keyword: `${region} ${pick(tasteCards, DRINK_WORDS, "술집")}` });
  return qs;
}

export interface CollectResult {
  /** 필수 방문 장소 (카카오에서 찾은 실제 매장) */
  fixed: KakaoPlace[];
  /** 고정 장소를 뺀 실제 매장 후보 (최대 30곳) */
  candidates: KakaoPlace[];
  unresolvedMustVisit: string[];
  queries: string[];
  /** 제외 규칙(음식·술집·체인·가게 형태)으로 뺀 매장 수 */
  excluded: number;
  /** 검색 중심 (필수 장소 또는 지역 중심) — 거리 계산 기준점 */
  center?: { x: number; y: number };
  /** 후보 검색에 쓴 카카오 키워드 호출 수 (필수 장소·지역 중심 찾기 제외) */
  calls: number;
}

/**
 * 검색 계획 실행: 기본·거리 순·격자는 한꺼번에, 뒷쪽(2·3쪽)은 그 검색어 1쪽이 가득 찼을 때만 이어서.
 * 결과는 검색어마다 한 목록(정확도 순 1~3쪽 + 거리 순·격자 결과를 번갈아)으로 돌려줘요.
 * 기본 검색 실패는 예전처럼 오류로, 늘려 찾는 검색 실패는 조용히 건너뛰어요.
 */
async function runSearches(key: string, calls: SearchCall[], counter: { calls: number }) {
  const run = (c: SearchCall) => {
    counter.calls++;
    const near = c.area ? { x: c.area.x, y: c.area.y, radius: c.area.radius } : {};
    return keywordPage(key, c.q.keyword, { size: 15, page: c.page, ...near, ...(c.area ? { sort: c.sort } : {}) });
  };
  const safe = (c: SearchCall) => run(c).catch(() => ({ places: [] as KakaoPlace[], isEnd: true }));
  const byGroup = new Map<number, SearchCall[]>();
  for (const c of calls) byGroup.set(c.group, [...(byGroup.get(c.group) ?? []), c]);
  return Promise.all(
    [...byGroup.values()].map(async (group) => {
      const base = group.find((c) => c.source === "base")!;
      const pages = group.filter((c) => c.source === "page").sort((a, b) => a.page - b.page);
      const others = group.filter((c) => c.source === "distance" || c.source === "grid");
      const [first, otherResults] = await Promise.all([
        run(base).then(async (r) => {
          // 1쪽이 가득 찼을 때만 2·3쪽 (3쪽은 2쪽 상한이 있을 때만 잡혀 있어요)
          const more = r.isEnd || r.places.length < 15 ? [] : await Promise.all(pages.map(safe));
          return [...r.places, ...more.flatMap((m) => m.places)];
        }),
        Promise.all(others.map(safe)),
      ]);
      return { q: base.q, places: interleaveRanked(first, otherResults.map((o) => o.places)) };
    }),
  );
}

const TARGET = 30;
const MIN_CANDIDATES = 12;

/**
 * 1) 필수 방문 장소를 먼저 검색해 고정
 * 2) 취향 기반 카테고리별 검색 (필수 장소/지역 중심, 반경은 이동 수단에 따라 1.5~8km)
 * 3) 중복 제거 후 카테고리를 고르게 섞어 25~30곳
 */
export async function collectPlaces(input: {
  region: string;
  /** 고른 지역 (최대 2곳). 2곳이면 지역마다 따로 찾아 고르게 섞어요. 없으면 region 하나 */
  regions?: string[];
  /** regions와 같은 순서의 중심 좌표 ([📍 내 위치]처럼 좌표를 아는 지역은 이름으로 다시 찾지 않아요) */
  regionCoords?: ({ x: number; y: number } | null)[];
  tasteCards: string[];
  timeSlot: string;
  mustVisit: string[];
  /** mustVisit과 같은 순서로, 목록에서 고른 장소의 id·좌표 */
  mustPlaces?: MustPlace[];
  taste?: TasteDetail;
  /** 이동 수단·연령대로 정한 검색 반경(m). 없으면 프로필 이동 수단 기준 */
  radius?: number;
  /** 코스 뼈대에서 나온 검색 계획 (분류별 후보 목표 수·시간대) */
  plan?: QueryPlan;
  /** 이보다 적으면 실패 (짧은 일정·구성 선택으로 필요한 장소가 적을 때 낮춰요) */
  minCandidates?: number;
  /** 직접 입력 요청에서 뽑은 검색어 (지역 근처에서 함께 찾아요) */
  extraKeywords?: { keyword: string; bucket: TasteQuery["bucket"] }[];
  /** 시드 (검색어 표현·검색 계획·후보 순서). 없으면 무작위 */
  seed?: string;
  /** 이 사용자의 지난 코스에 들어간 카카오 id — 후보 순서에서 뒤로 미뤄요 (모자라면 씀) */
  avoidIds?: Set<string>;
  /** 키워드 검색 호출 상한 (기본 KAKAO_SEARCH_MAX_CALLS 또는 36) */
  maxCalls?: number;
}): Promise<CollectResult> {
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key) throw new CourseGenError("MISSING_KEYS", "KAKAO_REST_API_KEY가 설정되지 않았어요", 500);
  const seed = input.seed ?? courseSeed({});
  const queryRng = rngFor(seed, "query");
  const rng = rngFor(seed, "search");
  const mergeRng = rngFor(seed, "merge");
  const counter = { calls: 0 };
  const regions = (input.regions?.length ? input.regions : [input.region]).slice(0, 2);
  const region = regions[0];

  // 1) 필수 방문 장소
  const fixed: KakaoPlace[] = [];
  const unresolvedMustVisit: string[] = [];
  // 필수 장소들과 지역 중심(지역마다)을 동시에 검색 (결과 순서는 입력 순서 그대로)
  const findMust = async (name: string, i: number) => {
    // 목록에서 고른 곳이면 그 좌표 바로 근처에서 같은 id를 찾아요 (이름만으로 다시 찾으면 '서울숲' → '서울숲역 출구'처럼 엉뚱한 곳이 걸려요)
    const mp = input.mustPlaces?.[i];
    if (mp?.x && mp?.y) {
      const near = await keyword(key, mp.name || name, { size: 15, x: mp.x, y: mp.y, radius: 300, sort: "distance" });
      const exact = near.find((p) => mp.id && p.id === mp.id.replace(/^kakao-/, "")) ?? near.find((p) => p.name === (mp.name || name));
      if (exact) return exact;
    }
    for (const r of regions) {
      const hit = (await keyword(key, `${r} ${name}`, { size: 1 }))[0];
      if (hit) return hit;
    }
    return (await keyword(key, name, { size: 1 }))[0];
  };
  const [hits, regionCenters] = await Promise.all([
    Promise.all(input.mustVisit.map((name, i) => findMust(name, i))),
    Promise.all(
      regions.map((r, i) => {
        // 좌표를 아는 지역(내 위치)은 그 자리를 중심으로 (역 이름으로 다시 찾으면 몇백 m 어긋나요)
        const at = input.regionCoords?.[i];
        if (at) return Promise.resolve<KakaoPlace | undefined>(coordPlace(r, at.x, at.y));
        return keyword(key, r, { size: 1 }).then((x) => x[0] as KakaoPlace | undefined);
      }),
    ),
  ]);
  input.mustVisit.forEach((name, i) => {
    const hit = hits[i];
    if (hit && !fixed.some((f) => f.id === hit.id)) fixed.push(hit);
    else if (!hit) unresolvedMustVisit.push(name);
  });

  // 두 지역이 너무 멀면 한 코스로 오갈 수 없어요 (화면에서도 막지만 한 번 더)
  if (regionCenters[0] && regionCenters[1]) {
    const km = haversineMeters(regionCenters[0], regionCenters[1]) / 1000;
    if (km > MAX_REGION_GAP_KM) {
      throw new CourseGenError(
        "REGIONS_TOO_FAR",
        `'${regions[0]}'와(과) '${regions[1]}'은(는) 약 ${Math.round(km)}km 떨어져 있어 하루 코스로 오가기 어려워요. 지역을 하나만 고르거나 가까운 곳으로 바꿔 주세요`,
        422,
      );
    }
  }

  // 이동 수단에 따라 반경 조절 (도보 1.5km · 자전거·킥보드 3km · 대중교통 4km · 택시 5km · 자가용 8km)
  const radius = input.radius ?? radiusOf(input.taste);
  const found = regionCenters.filter((c): c is KakaoPlace => !!c);
  // 지역이 1곳이면 필수 장소 근처, 2곳이면 각 지역 근처에서 찾아요
  const centers = regions.length > 1 && found.length > 1 ? found : [fixed[0] ?? found[0]].filter((c): c is KakaoPlace => !!c);
  // 거리 계산 기준점: 필수 장소, 없으면 지역들의 가운데
  const center =
    fixed[0] ??
    (centers.length ? { x: centers.reduce((a, c) => a + c.x, 0) / centers.length, y: centers.reduce((a, c) => a + c.y, 0) / centers.length } : undefined);

  // 2) 분류별 검색 (식사 2계열 이상·취미 전부·시간대 검색어, 검색어마다 결과 수를 나눠서) × 지역 수
  const perRegion = (regions.length > 1 && centers.length > 1 ? regions : [region]).map((r, i) => ({
    near: centers[i] ? { x: centers[i].x, y: centers[i].y, radius } : {},
    queries: [
      // 직접 입력 요청에서 뽑은 검색어를 먼저 (라운드 로빈에서 앞자리를 차지해요)
      ...(input.extraKeywords ?? []).map((e): TasteQuery => ({ label: "요청", bucket: e.bucket, keyword: `${r} ${e.keyword}`, size: 6 })),
      ...(input.taste && input.plan ? tasteQueries(r, input.taste, input.plan, queryRng) : legacyQueries(r, input.tasteCards, input.timeSlot)),
    ],
  }));
  const queries = perRegion.flatMap((p) => p.queries);
  const near = perRegion[0].near;
  // 검색 계획: 기본(정확도 1쪽) + 거리 순 + 둘레 격자 + 뒷쪽, 호출 상한 안에서 시드로 (searchPlan.ts)
  const searchCalls = planSearches(
    perRegion.map((p) => ({ queries: p.queries, area: p.near.x && p.near.y ? { x: p.near.x, y: p.near.y, radius } : undefined })),
    rng,
    input.maxCalls ?? (Number(process.env.KAKAO_SEARCH_MAX_CALLS) || DEFAULT_MAX_SEARCH_CALLS),
  );
  const results = await runSearches(key, searchCalls, counter);
  console.info(`[generate-course] 카카오 후보 검색 ${counter.calls}번 (검색어 ${queries.length}개, 시드 ${seed})`);

  // 3) 제외 규칙(한 곳에서 판정) + 분류별 목표 수만큼 고르게 섞기 (순위 가중 셔플, 지난 코스 장소는 뒤로)
  const target = input.plan ? Math.max(30, Object.values(input.plan.targets).reduce((a, b) => a + b, 0)) : TARGET;
  const mergeOpts = { taste: input.taste, plan: input.plan, target, rng: mergeRng, avoid: input.avoidIds };
  let seen = new Set(fixed.map((f) => f.id));
  let allowCafeChains = false;
  let { candidates, excluded } = mergeCandidates(results, { ...mergeOpts, seen });

  // 지역 이름이 건물·회사·가게처럼 '특정 장소'면 'IBK연금보험 맛집' 같은 검색어는 결과가 거의 없어요.
  // 후보가 모자라면 지역 이름을 떼고 그 장소 좌표 주변에서 다시 찾아요 (같은 검색어 + 카카오 카테고리로 주변 훑기)
  if (candidates.length < 25 && perRegion.some((p) => p.near.x)) {
    const regionNames = regions.length > 1 && centers.length > 1 ? regions : [region];
    const [nearResults, sweepResults] = await Promise.all([
      Promise.all(
        perRegion.flatMap((p, i) =>
          p.near.x
            ? p.queries.map(async (q) => {
                const kw = stripRegion(q.keyword, regionNames[i]);
                return { q: { ...q, keyword: kw }, places: kw ? await keyword(key, kw, { size: Math.min(15, q.size), ...p.near }) : [] };
              })
            : [],
        ),
      ),
      Promise.all(
        perRegion.flatMap((p) =>
          p.near.x && p.near.y
            ? AREA_SWEEP.flatMap((c) =>
                Array.from({ length: c.pages }, async (_, k) => ({
                  q: { label: c.label, bucket: c.bucket, keyword: c.code, size: 15 } as TasteQuery,
                  places: await category(key, c.code, { x: p.near.x!, y: p.near.y!, radius: Math.max(radius, 1000), page: k + 1 }),
                })),
              )
            : [],
        ),
      ),
    ]);
    // 취향 검색어 결과를 먼저, 주변 훑기 결과는 뒤에 (취향에 맞는 곳이 앞에 오게)
    results.push(...nearResults, ...sweepResults);
    seen = new Set(fixed.map((f) => f.id));
    ({ candidates, excluded } = mergeCandidates(results, { ...mergeOpts, seen }));
    console.info(`[generate-course] 지역 이름 검색이 적어서 좌표 주변에서 다시 찾았어요 → 후보 ${candidates.length}곳`);
  }

  // 체인 아닌 카페가 하나도 없으면(작은 동네) 카페 체인도 허용해요
  if (!candidates.some((c) => c.bucket === "cafe") && results.some((r) => r.places.some((p) => p.bucket === "cafe"))) {
    allowCafeChains = true;
    seen = new Set(fixed.map((f) => f.id));
    const again = mergeCandidates(results, { ...mergeOpts, seen, allowCafeChains });
    candidates = again.candidates;
    excluded = again.excluded;
    console.info("[generate-course] 체인 아닌 카페가 없어 체인 카페도 후보에 넣었어요");
  }

  // 25곳이 안 되면 기본 검색어로 한 번 더 채우기 (좌표가 있으면 지역 이름 없이 그 주변에서)
  if (candidates.length < 25) {
    const more = await Promise.all(
      ["맛집", "카페", "가볼만한곳"].map((q) => keyword(key, near.x ? q : `${region} ${q}`, { size: 15, page: 1, ...near })),
    );
    for (const p of avoidLast(more.flat(), input.avoidIds)) {
      if (candidates.length >= target) break;
      if (seen.has(p.id) || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      seen.add(p.id);
      if (isNotDestination(p)) continue;
      if (gateReason(p, input.taste)) {
        excluded++;
        continue;
      }
      candidates.push(p);
    }
  }

  // 1곳짜리 짧은 코스도 있으니, 아주 적을 때만 멈춰요
  const minNeeded = Math.min(MIN_CANDIDATES, input.minCandidates ?? MIN_CANDIDATES);
  if (candidates.length < minNeeded) {
    const missingCenter = regions.filter((_, i) => !regionCenters[i]);
    throw new CourseGenError(
      "KAKAO_TOO_FEW",
      missingCenter.length
        ? `'${missingCenter.join("', '")}'을(를) 카카오맵에서 찾지 못했어요. 지역을 [직접 입력]에서 검색해 목록에서 골라 주세요`
        : `'${regions.join("', '")}' 주변 ${(radius / 1000).toFixed(1)}km 안에서 조건에 맞는 매장이 ${candidates.length}곳뿐이라 코스를 만들 수 없어요. 이동 수단을 넓히거나(대중교통·자가용) 제외 조건을 줄여 주세요`,
      422,
    );
  }
  if (excluded) console.info(`[generate-course] 제외 규칙(음식·술집·체인·가게 형태)으로 ${excluded}곳을 뺐어요`);
  return {
    fixed,
    candidates,
    unresolvedMustVisit,
    queries: queries.map((q) => q.keyword),
    excluded,
    center: center ? { x: center.x, y: center.y } : undefined,
    calls: counter.calls,
  };
}

/** 지난 코스에 들어간 곳은 순서를 지킨 채 맨 뒤로 (빼지는 않아요) */
export function avoidLast<T extends { id: string }>(list: T[], avoid?: Set<string>): T[] {
  if (!avoid?.size) return list;
  return [...list.filter((p) => !avoid.has(p.id)), ...list.filter((p) => avoid.has(p.id))];
}

/** 예전 프로필(상세 취향 없음)용 검색어 → 새 검색어 모양으로 */
function legacyQueries(region: string, tasteCards: string[], timeSlot: string): TasteQuery[] {
  const bucket: Record<string, TasteQuery["bucket"]> = { 음식: "food", 카페: "cafe", 놀거리: "play", 술집: "bar" };
  return buildCategoryQueries(region, tasteCards, timeSlot).map((q) => ({ ...q, bucket: bucket[q.label] ?? "play", size: 15 }));
}

/**
 * 검색 결과 → 후보 목록 (서버 전용, 순수 함수라 테스트에서도 써요)
 * - 들르는 곳이 아닌 장소·제외 규칙(gateReason)에 걸리는 곳은 빼요
 * - 분류(식사·카페·놀거리·술집)별 목표 수까지는 검색어끼리 번갈아 가며 고르게, 남는 자리는 아무 분류로 채워요
 * - rng를 주면 검색어마다 결과 순서를 '순위 가중 셔플'해요 (앞 순위일수록 앞에 올 확률이 높지만 늘 같은 곳만 뽑히지 않게).
 *   rng가 없으면 예전처럼 검색 순위 그대로 (테스트·재현용)
 * - avoid(지난 코스에 들어간 id)는 각 목록 맨 뒤로 미뤄요. 빼지는 않아서 후보가 모자라면 써요
 */
export function mergeCandidates(
  rawResults: { q: TasteQuery; places: KakaoPlace[] }[],
  opts: {
    taste?: TasteDetail;
    plan?: QueryPlan;
    seen: Set<string>;
    target: number;
    allowCafeChains?: boolean;
    rng?: Rng;
    avoid?: Set<string>;
  },
): { candidates: KakaoPlace[]; excluded: number } {
  const { taste, plan, seen, target, rng, avoid } = opts;
  const results = rawResults.map((r) => {
    const shuffled = rng ? weightedShuffle(r.places, (_, i) => rankWeight(i), rng) : r.places;
    return { q: r.q, places: avoidLast(shuffled, avoid) };
  });
  let excluded = 0;
  const ok = (p: KakaoPlace) => {
    if (seen.has(p.id) || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
    if (isNotDestination(p)) return false;
    if (gateReason(p, taste, { allowCafeChains: opts.allowCafeChains })) {
      seen.add(p.id);
      excluded++;
      return false;
    }
    return true;
  };
  const candidates: KakaoPlace[] = [];
  const count: Record<string, number> = { food: 0, cafe: 0, play: 0, bar: 0 };
  const quota = plan?.targets ?? { food: target, cafe: target, play: target, bar: target };
  const take = (p: KakaoPlace, b: string, q: TasteQuery) => {
    seen.add(p.id);
    candidates.push(q.label === "요청" ? { ...p, requested: true } : p);
    count[b] = (count[b] ?? 0) + 1;
  };
  const maxLen = Math.max(0, ...results.map((r) => r.places.length));
  // 1차: 분류별 목표 수까지 (라운드 로빈)
  for (let i = 0; i < maxLen && candidates.length < target; i++) {
    for (const { q, places } of results) {
      const p = places[i];
      if (!p || count[q.bucket] >= quota[q.bucket] || !ok(p)) continue;
      take(p, q.bucket, q);
      if (candidates.length >= target) break;
    }
  }
  // 2차: 남는 자리 채우기 (놀거리 → 카페 → 식사 순으로, 긴 일정일수록 식사·카페가 넘치지 않게)
  const order: TasteQuery["bucket"][] = ["play", "cafe", "food", "bar"];
  for (const b of order) {
    for (let i = 0; i < maxLen && candidates.length < target; i++) {
      for (const { q, places } of results) {
        if (q.bucket !== b) continue;
        const p = places[i];
        if (!p || !ok(p)) continue;
        take(p, b, q);
        if (candidates.length >= target) break;
      }
    }
  }
  return { candidates, excluded };
}
