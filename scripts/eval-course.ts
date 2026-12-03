/**
 * 코스 다양성 측정 (2026-12-03)
 *
 * 같은 입력(프로필 취향·지역·시간대 고정)으로 코스를 N번 만들어 아래를 출력해요.
 *  ① 장소 겹침: 코스 쌍별 Jaccard 평균 · 장소별 등장 빈도 상위
 *  ② 체인 비율 (음식점·카페 체인)
 *  ③ 영업 안 하는 곳 비율 (구글 영업시간이 있을 때만)
 *  ④ 평균 생성 시간 · 카카오 호출 수
 *  ⑤ 장소 품질 (2026-12-03, 2단계): 평균 구글 평점 · 평점 4.2 이상 비율 · 구글 호출 수 · PlaceStat 캐시 적중률
 *  ⑥ 노출 쏠림 (2026-12-03, 3단계): 노출 상위 10곳 비중 = 가장 자주 나온 10곳이 전체 코스 장소 자리에서 차지하는 비율
 *
 * 실행 (프로젝트 폴더에서):
 *   npx vite-node --config vitest.config.ts scripts/eval-course.ts -- --n 20 --no-ai
 *
 * 옵션
 *   --n 20               만들 코스 수
 *   --no-ai              AI 대신 '프롬프트에 보인 후보 순서대로 뼈대 칸 채우기' (AI 비용 없음, 위치 편향이 가장 큰 AI라고 보면 돼요)
 *   --mock-kakao         카카오 대신 가짜 동네(결정적)로 검색 (키 없이 알고리즘만 비교). --latency 120 = 호출마다 지연(ms)
 *   --mock-google        구글 장소 조회도 가짜 동네의 결정적 평점·리뷰·영업시간으로 (--mock-kakao와 함께). --google-latency 250
 *   --rating any         취향의 '가게 고르는 기준' (any | high | proven | hidden)
 *   --warm 40            측정 전에 다른 사용자 코스 40개로 PlaceStat 캐시를 데워요 (한동안 운영한 동네 흉내, 측정에는 안 넣음)
 *   --feedback           행동 보정(3단계)을 켜요: 만든 코스마다 shown을 메모리 집계에 기록해 다음 코스의 노출 패널티에 반영 (DB는 안 건드려요).
 *                        빼면 PLACE_FEEDBACK=off로 행동 보정 없이 (= 보정 전 숫자)
 *   --region 성수동 --time 11:00~20:00 --day 토
 *   --json out.json      코스별 결과 저장
 *   --verbose            서버 로그 보기
 *
 * 개편 전 커밋과 비교할 때는 그 커밋을 worktree로 꺼내 이 파일을 복사해 똑같이 돌려요.
 * (엔진에 새 옵션이 없어도 돌아가게 AI·카카오는 fetch를 가로채서 흉내 내요)
 */
import { writeFileSync } from "node:fs";
import { generateRealCourse } from "@/lib/server/engine";
import { isCafeChain, isFoodChain } from "@/lib/server/chains";
import { openStatus } from "@/lib/hours";
import { stopStartTimes } from "@/lib/utils";
import { emptyTaste, type TasteDetail } from "@/lib/taste";
import type { EditorStop, GenerateCourseRequest, MyCourse, Place } from "@/lib/types";

/* ------------------------------ 옵션 ------------------------------ */

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const opt = (name: string, dflt: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : dflt;
};
const N = Number(opt("n", "20"));
const NO_AI = flag("no-ai");
const MOCK_KAKAO = flag("mock-kakao");
const LATENCY = Number(opt("latency", "120"));
const REGION = opt("region", "성수동");
const TIME = opt("time", "11:00~20:00");
const DAY = opt("day", "토");
const JSON_OUT = opt("json", "");
const VERBOSE = flag("verbose");
const MOCK_GOOGLE = flag("mock-google");
const GOOGLE_LATENCY = Number(opt("google-latency", "250"));
const RATING = opt("rating", "any") as NonNullable<TasteDetail["ratingMode"]>;
const WARM = Number(opt("warm", "0"));
const FEEDBACK = flag("feedback");
if (FEEDBACK) {
  // 행동 집계는 메모리만 (측정용으로 DB를 건드리지 않게)
  delete process.env.DATABASE_URL;
} else {
  process.env.PLACE_FEEDBACK = "off";
}

/* ------------------------------ 고정 입력 ------------------------------ */

const TASTE: TasteDetail = {
  ...emptyTaste(),
  companionType: "couple",
  ageGroup: "20s",
  likeFoods: ["western", "japanese"],
  hobbies: ["exhibit", "shop"],
  transport: "walk",
  swipes: { mood: "A", cafe: "A" },
  ratingMode: RATING,
} as TasteDetail;

const REQ: GenerateCourseRequest = {
  profileName: "측정용",
  tasteCards: [],
  title: "측정 코스",
  region: REGION,
  regions: [REGION],
  day: DAY,
  timeSlot: TIME,
  mustVisit: [],
  transportModes: ["walk", "transit"],
  taste: TASTE,
};

/* ------------------------------ 작은 해시 (스크립트 전용) ------------------------------ */

function h32(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------ 가짜 카카오 (--mock-kakao) ------------------------------ */

const CENTER = { x: 127.056, y: 37.544 };
type Bk = "food" | "cafe" | "play" | "bar";
interface MockPlace {
  id: string;
  name: string;
  cat: string;
  group: string;
  x: number;
  y: number;
  pop: number;
  bucket: Bk;
}
const CATS: Record<Bk, { cat: string; group: string; label: string }[]> = {
  food: [
    { cat: "음식점 > 양식 > 이탈리안", group: "FD6", label: "파스타" },
    { cat: "음식점 > 양식 > 햄버거", group: "FD6", label: "버거" },
    { cat: "음식점 > 일식 > 일본식라면", group: "FD6", label: "라멘" },
    { cat: "음식점 > 일식 > 초밥,롤", group: "FD6", label: "스시" },
    { cat: "음식점 > 일식 > 돈까스,우동", group: "FD6", label: "돈카츠" },
    { cat: "음식점 > 한식 > 국밥", group: "FD6", label: "국밥" },
    { cat: "음식점 > 한식", group: "FD6", label: "한식" },
    { cat: "음식점 > 중식", group: "FD6", label: "중식" },
    { cat: "음식점 > 아시아음식 > 베트남음식", group: "FD6", label: "쌀국수" },
    { cat: "음식점 > 양식", group: "FD6", label: "브런치" },
  ],
  cafe: [
    { cat: "음식점 > 카페", group: "CE7", label: "카페" },
    { cat: "음식점 > 카페 > 디저트카페", group: "CE7", label: "디저트" },
    { cat: "음식점 > 카페 > 커피전문점", group: "CE7", label: "로스터리" },
    { cat: "음식점 > 제과,베이커리", group: "CE7", label: "베이커리" },
  ],
  play: [
    { cat: "문화,예술 > 문화시설 > 전시관", group: "CT1", label: "전시" },
    { cat: "문화,예술 > 문화시설 > 미술관", group: "CT1", label: "갤러리" },
    { cat: "가정,생활 > 생활용품점 > 소품샵", group: "", label: "소품샵" },
    { cat: "가정,생활 > 문구,팬시", group: "", label: "편집샵" },
    { cat: "문화,예술 > 서점", group: "", label: "서점" },
    { cat: "여행 > 공원", group: "AT4", label: "공원" },
    { cat: "여행 > 관광,명소", group: "AT4", label: "명소" },
  ],
  bar: [
    { cat: "음식점 > 술집 > 와인바", group: "FD6", label: "와인바" },
    { cat: "음식점 > 술집 > 칵테일바", group: "FD6", label: "칵테일바" },
  ],
};
const SIZE: Record<Bk, number> = { food: 420, cafe: 220, play: 260, bar: 90 };
const CHAINS: Partial<Record<Bk, { name: string; cat: string }[]>> = {
  food: [
    { name: "김밥천국", cat: "음식점 > 분식 > 김밥천국" },
    { name: "맘스터치", cat: "음식점 > 패스트푸드 > 맘스터치" },
  ],
  cafe: [
    { name: "스타벅스", cat: "음식점 > 카페 > 커피전문점 > 스타벅스" },
    { name: "메가MGC커피", cat: "음식점 > 카페 > 커피전문점 > 메가MGC커피" },
  ],
};
const WORLD: MockPlace[] = (Object.keys(SIZE) as Bk[]).flatMap((b) =>
  Array.from({ length: SIZE[b] }, (_, i) => {
    const r = Math.sqrt(h32(`${b}${i}r`)) * 4000;
    const a = h32(`${b}${i}a`) * Math.PI * 2;
    const c = CATS[b][Math.floor(h32(`${b}${i}c`) * CATS[b].length)];
    const chain = CHAINS[b] && h32(`${b}${i}ch`) < 0.1 ? CHAINS[b]![Math.floor(h32(`${b}${i}cn`) * CHAINS[b]!.length)] : undefined;
    return {
      id: String(9_000_000 + (b === "food" ? 0 : b === "cafe" ? 10_000 : b === "play" ? 20_000 : 30_000) + i),
      name: chain ? `${chain.name} 성수${i}호점` : `${REGION} ${c.label} ${i}`,
      cat: chain?.cat ?? c.cat,
      group: c.group,
      x: CENTER.x + (r * Math.cos(a)) / (111320 * Math.cos((CENTER.y * Math.PI) / 180)),
      y: CENTER.y + (r * Math.sin(a)) / 111320,
      // 인기도: 소수의 유명한 곳이 여러 검색어 상위에 겹쳐 나오게 (멱 분포)
      pop: Math.pow(h32(`${b}${i}p`), 3),
      bucket: b,
    };
  }),
);
const distM = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  const dy = (a.y - b.y) * 111320;
  const dx = (a.x - b.x) * 111320 * Math.cos((a.y * Math.PI) / 180);
  return Math.hypot(dx, dy);
};
function bucketOfTerm(term: string): Bk {
  if (/카페|디저트|베이커리|빵|케이크/.test(term)) return "cafe";
  if (/와인|칵테일|이자카야|주점|LP|(^|\s)바$/.test(term)) return "bar";
  if (/전시|갤러리|미술관|소품|편집|잡화|서점|책방|공방|클래스|방탈출|보드|영화|공원|산책|야경|명소|가볼|데이트|스파|클라이밍|체험|포토|핫플/.test(term)) return "play";
  return "food";
}
function docOf(p: MockPlace, from?: { x: number; y: number }) {
  return {
    id: p.id,
    place_name: p.name,
    category_name: p.cat,
    category_group_code: p.group,
    address_name: `서울 성동구 성수동 ${p.id.slice(-3)}`,
    road_address_name: "",
    phone: "",
    x: String(p.x),
    y: String(p.y),
    place_url: `http://place.map.kakao.com/${p.id}`,
    ...(from ? { distance: String(Math.round(distM(from, p))) } : {}),
  };
}
function mockKakao(url: URL) {
  const sp = url.searchParams;
  const size = Number(sp.get("size") ?? 15);
  const page = Number(sp.get("page") ?? 1);
  const x = Number(sp.get("x")), y = Number(sp.get("y"));
  const from = x && y ? { x, y } : undefined;
  const radius = Number(sp.get("radius") ?? 20000);
  let pool: MockPlace[];
  let term = "";
  if (url.pathname.includes("category")) {
    const code = sp.get("category_group_code");
    pool = WORLD.filter((p) => (code === "FD6" ? p.bucket === "food" || p.bucket === "bar" : code === "CE7" ? p.bucket === "cafe" : p.bucket === "play"));
  } else {
    const query = (sp.get("query") ?? "").trim();
    // 지역 중심 찾기 ("성수동" 하나)
    if (query === REGION) {
      return { documents: [{ ...docOf({ ...WORLD[0], id: "1", name: REGION, cat: "지역", group: "", ...CENTER }), category_name: "지역" }], meta: { is_end: true } };
    }
    term = query.startsWith(`${REGION} `) ? query.slice(REGION.length + 1) : query;
    const b = bucketOfTerm(term);
    // 검색어마다 그 분류 매장의 30%가 걸려요 (표현이 다르면 걸리는 집합도 달라요)
    pool = WORLD.filter((p) => p.bucket === b && h32(`${term}|${p.id}`) < 0.3);
  }
  if (from) pool = pool.filter((p) => distM(from, p) <= radius);
  const sorted =
    sp.get("sort") === "distance" && from
      ? [...pool].sort((a, b) => distM(from, a) - distM(from, b))
      : [...pool].sort((a, b) => b.pop * 0.7 + h32(`${term}~${b.id}`) * 0.3 - (a.pop * 0.7 + h32(`${term}~${a.id}`) * 0.3));
  const capped = sorted.slice(0, 45);
  const docs = capped.slice((page - 1) * size, page * size);
  return { documents: docs.map((p) => docOf(p, from)), meta: { is_end: page * size >= capped.length, total_count: pool.length } };
}

/* ------------------------------ 가짜 구글 (--mock-google) ------------------------------ */

/**
 * 가짜 동네 매장마다 정해진 구글 정보. 평점은 카카오 인기도와 약하게만 이어져 있어요
 * (카카오 정확도 순위 = 품질이 아니라는 실제 상황을 흉내). 20%는 구글에 없는 동네 가게, 3%는 폐업, 8%는 그 요일 휴무
 */
interface MockGoogle {
  status: "ok" | "closedPermanently" | "notFound";
  rating?: number;
  reviews?: number;
  offDay?: boolean;
}
function googleTruth(p: MockPlace): MockGoogle {
  if (h32(`${p.id}|nf`) < 0.2) return { status: "notFound" };
  const latent = 0.75 * h32(`${p.id}|q`) + 0.25 * Math.cbrt(p.pop);
  const rating = Math.min(4.9, Math.round((3.2 + 1.75 * latent) * 10) / 10);
  const reviews = Math.round(2 + 1800 * p.pop * (0.3 + 0.7 * h32(`${p.id}|v`)));
  if (h32(`${p.id}|cl`) < 0.03) return { status: "closedPermanently", rating, reviews };
  return { status: "ok", rating, reviews, offDay: h32(`${p.id}|off`) < 0.08 };
}
const DAY_NUM: Record<string, number> = { 일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6 };
function mockGoogle(body: { textQuery?: string }) {
  const q = String(body.textQuery ?? "");
  const p = WORLD.find((w) => q.startsWith(`${w.name} `));
  if (!p) return { places: [] };
  const t = googleTruth(p);
  if (t.status === "notFound") return { places: [] };
  const [o, c] = p.bucket === "bar" ? [17, 26] : p.bucket === "cafe" ? [9, 22] : [10, 22];
  const periods = Array.from({ length: 7 }, (_, d) => d)
    .filter((d) => !(t.offDay && d === DAY_NUM[DAY]))
    .map((d) => ({ open: { day: d, hour: o, minute: 0 }, close: { day: (d + Math.floor(c / 24)) % 7, hour: c % 24, minute: 0 } }));
  return {
    places: [
      {
        id: `g-${p.id}`,
        displayName: { text: p.name },
        location: { latitude: p.y, longitude: p.x },
        businessStatus: t.status === "closedPermanently" ? "CLOSED_PERMANENTLY" : "OPERATIONAL",
        rating: t.rating,
        userRatingCount: t.reviews,
        regularOpeningHours: { periods, weekdayDescriptions: [] },
      },
    ],
  };
}

/* ------------------------------ 가짜 AI (--no-ai) ------------------------------ */

/** AI에 보인 후보 id (코스마다) — 후보 목록 자체의 품질·겹침을 보려고 */
const promptCandidateIds: string[][] = [];

/** 프롬프트의 [코스 뼈대] 칸마다, [실제 매장 목록]에 보인 순서대로 처음 맞는 종류를 골라요 */
function fakeAi(prompt: string) {
  const section = (title: string) => {
    const start = prompt.indexOf(title);
    if (start < 0) return [] as string[];
    const rest = prompt.slice(start).split("\n").slice(1);
    const end = rest.findIndex((l) => l.startsWith("["));
    return rest.slice(0, end < 0 ? undefined : end).filter((l) => /^\d+ \| /.test(l));
  };
  const parse = (l: string) => {
    const [id, kind] = l.split(" | ");
    return { id: id.trim(), slot: kind.trim().split(":")[0] };
  };
  const fixed = section("[필수 방문 장소]").map(parse);
  // 2단계부터는 "[실제 매장 목록 — 칸별 후보]" 아래 "칸 N." 묶음마다 후보가 있어요 (예전 형식도 읽어요)
  const listStart = prompt.indexOf("[실제 매장 목록");
  const listLines = listStart < 0 ? [] : prompt.slice(listStart).split("\n").slice(1);
  const listEnd = listLines.findIndex((l) => l.startsWith("["));
  const blocks: { id: string; slot: string }[][] = [[]];
  for (const l of listLines.slice(0, listEnd < 0 ? undefined : listEnd)) {
    if (/^칸 \d+\./.test(l)) blocks.push([]);
    else if (/^\d+ \| /.test(l)) blocks[blocks.length - 1].push(parse(l));
  }
  const cands = blocks.flat();
  promptCandidateIds.push(cands.map((c) => c.id));
  const bpStart = prompt.indexOf("[코스 뼈대");
  const slots = bpStart < 0 ? [] : [...prompt.slice(bpStart).matchAll(/^\d+\. \d{2}:\d{2} 무렵 · (MEAL|CAFE|ACTIVITY|BAR)/gm)].map((m) => m[1]);
  const used = new Set(fixed.map((f) => f.id));
  const stops = fixed.map((f) => ({ id: f.id, fixed: true }));
  for (const [i, s] of slots.entries()) {
    // 그 칸의 후보에서 먼저 (보인 순서대로), 없으면 전체에서 같은 종류
    const own = blocks.length > 1 ? blocks[i + 1] ?? [] : [];
    const hit = own.find((c) => !used.has(c.id) && c.slot === s) ?? cands.find((c) => !used.has(c.id) && c.slot === s);
    if (!hit) continue;
    used.add(hit.id);
    stops.push({ id: hit.id, fixed: false });
  }
  return {
    courseSummary: "",
    stops: stops.map((s) => ({ ...s, timeRange: "", stayMinutes: 60, waitMinutes: 0, timeBreakdown: "" })),
    summaries: stops.map((s) => ({ id: s.id, reason: "", menu: "", strength: "", tip: "" })),
  };
}

/* ------------------------------ fetch 가로채기 ------------------------------ */

let kakaoCalls = 0;
let aiCalls = 0;
let googleCalls = 0;
const realFetch = globalThis.fetch;
const KAKAO_HOST = "dapi.kakao.com";
if (NO_AI) {
  process.env.OPENAI_API_KEY = "eval-fake";
  process.env.OPENAI_BASE_URL = "http://fake-ai.invalid";
  process.env.AI_PROVIDER = "openai";
  delete process.env.GEMINI_API_KEY;
  delete process.env.GROQ_API_KEY;
}
if (MOCK_GOOGLE) {
  process.env.GOOGLE_PLACES_API_KEY = "eval-fake";
  process.env.GOOGLE_PLACES_BASE_URL = "https://places.googleapis.com";
  // 캐시는 메모리만 (측정용으로 DB를 건드리지 않게)
  delete process.env.DATABASE_URL;
}
if (MOCK_KAKAO) {
  process.env.KAKAO_REST_API_KEY = "eval-fake";
  process.env.KAKAO_LOCAL_BASE_URL = `https://${KAKAO_HOST}`;
}
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (url.host === KAKAO_HOST || url.host.includes("kakao")) {
    kakaoCalls++;
    if (MOCK_KAKAO) {
      await sleep(LATENCY * (0.7 + 0.6 * Math.random()));
      return new Response(JSON.stringify(mockKakao(url)), { status: 200, headers: { "Content-Type": "application/json" } });
    }
  }
  if (url.host.includes("googleapis") && url.pathname.includes("places")) {
    googleCalls++;
    if (MOCK_GOOGLE) {
      await sleep(GOOGLE_LATENCY * (0.7 + 0.6 * Math.random()));
      const body = JSON.parse(String(init?.body ?? "{}"));
      return new Response(JSON.stringify(mockGoogle(body)), { status: 200, headers: { "Content-Type": "application/json" } });
    }
  }
  if (NO_AI && url.host === "fake-ai.invalid") {
    aiCalls++;
    const body = JSON.parse(String(init?.body ?? "{}"));
    const prompt = String(body.messages?.at(-1)?.content ?? "");
    const content = JSON.stringify(fakeAi(prompt));
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  return realFetch(input as RequestInfo, init);
}) as typeof fetch;

/* ------------------------------ 실행 ------------------------------ */

const selected = (s: EditorStop): Place => s.options[s.selected ?? 0] ?? s.options[0];

/** PlaceStat 적중 수 (2단계 전 엔진이면 undefined) */
async function statCounters(): Promise<{ hits: number; misses: number } | undefined> {
  try {
    const mod = (await import("@/lib/server/placeStats")) as { placeStatCounters?: () => { hits: number; misses: number } };
    return mod.placeStatCounters?.();
  } catch {
    return undefined;
  }
}

/** --feedback: 만든 코스를 행동 집계에 shown으로 기록 (3단계 전 엔진이면 아무것도 안 해요) */
async function recordShown(courseId: string, course: MyCourse) {
  if (!FEEDBACK) return;
  try {
    const mod = (await import("@/lib/server/placeEvents")) as {
      recordPlaceEvents?: (e: unknown[], c: { courseId: string }) => Promise<number>;
      shownEvents?: (s: EditorStop[]) => unknown[];
    };
    if (mod.recordPlaceEvents && mod.shownEvents) await mod.recordPlaceEvents(mod.shownEvents(course.stops), { courseId });
  } catch {
    /* 3단계 전 엔진 */
  }
}

async function main() {
  if (!process.env.KAKAO_REST_API_KEY) {
    console.error("KAKAO_REST_API_KEY가 없어요. --mock-kakao로 가짜 동네에서 돌리거나 .env를 불러와 주세요");
    process.exit(1);
  }
  const quiet = { info: console.info, warn: console.warn };
  if (!VERBOSE) {
    console.info = () => {};
    console.warn = () => {};
  }
  const date = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  // --warm N: 다른 사용자 코스 N개를 먼저 만들어 캐시를 데워 둬요 (서비스를 한동안 운영한 동네 흉내). 측정에는 안 넣어요
  const gen = generateRealCourse as unknown as (r: GenerateCourseRequest, o?: unknown) => Promise<{ course: MyCourse; notices?: string[] }>;
  for (let i = 0; i < WARM; i++) {
    const w = await gen(structuredClone(REQ), { seed: `warm-user-${i}|${date}|0` }).catch(() => undefined);
    if (w) await recordShown(`warm-${i}`, w.course);
    process.stdout.write(`\r캐시 데우기 ${i + 1}/${WARM}`);
  }
  if (WARM) process.stdout.write("\n");
  const counters0 = await statCounters();
  const runs: { seed: string; ms: number; kakao: number; google: number; course?: MyCourse; notices?: string[]; error?: string }[] = [];
  for (let i = 0; i < N; i++) {
    const seed = `eval-user-${i}|${date}|0`;
    const k0 = kakaoCalls;
    const g0 = googleCalls;
    const t0 = Date.now();
    try {
      // 개편 전 엔진은 두 번째 인자를 무시해요 (그때는 늘 무작위)
      const { course, notices } = await gen(structuredClone(REQ), { seed });
      runs.push({ seed, ms: Date.now() - t0, kakao: kakaoCalls - k0, google: googleCalls - g0, course, notices });
      await recordShown(`eval-${i}`, course);
    } catch (e) {
      runs.push({ seed, ms: Date.now() - t0, kakao: kakaoCalls - k0, google: googleCalls - g0, error: e instanceof Error ? e.message : String(e) });
    }
    process.stdout.write(`\r코스 ${i + 1}/${N}`);
  }
  console.info = quiet.info;
  console.warn = quiet.warn;
  process.stdout.write("\n");

  const ok = runs.filter((r) => r.course);
  const sets = ok.map((r) => new Set(r.course!.stops.filter((s) => !s.fixed).map((s) => selected(s).id)));
  // ① 쌍별 Jaccard 평균
  let jSum = 0, pairs = 0;
  for (let a = 0; a < sets.length; a++)
    for (let b = a + 1; b < sets.length; b++) {
      const inter = [...sets[a]].filter((x) => sets[b].has(x)).length;
      const union = new Set([...sets[a], ...sets[b]]).size;
      jSum += union ? inter / union : 0;
      pairs++;
    }
  const freq = new Map<string, { name: string; n: number }>();
  for (const r of ok)
    for (const s of r.course!.stops) {
      const p = selected(s);
      const f = freq.get(p.id) ?? { name: p.name, n: 0 };
      f.n++;
      freq.set(p.id, f);
    }
  const top = [...freq.values()].sort((a, b) => b.n - a.n).slice(0, 10);
  const slotsTotal = [...freq.values()].reduce((a, f) => a + f.n, 0);
  const top10Share = slotsTotal ? top.reduce((a, f) => a + f.n, 0) / slotsTotal : 0;
  // ② 체인 비율 · ③ 영업 안 하는 곳
  let total = 0, chains = 0, withHours = 0, closed = 0;
  for (const r of ok) {
    const times = stopStartTimes(r.course!.startMin ?? 600, r.course!.stops);
    r.course!.stops.forEach((s, i) => {
      const p = selected(s);
      total++;
      const kp = { name: p.name, categoryName: p.category ?? "" };
      if (isFoodChain(kp) || isCafeChain(kp)) chains++;
      if (p.openingHours) {
        withHours++;
        if (openStatus(p, DAY, times[i], times[i] + s.duration) !== "open") closed++;
      }
    });
  }
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "n/a");

  console.log(`\n=== 코스 다양성 측정 (${REGION} · ${DAY} ${TIME} · 기준 ${RATING} · ${NO_AI ? "가짜 AI(--no-ai)" : "실제 AI"} · ${MOCK_KAKAO ? `가짜 카카오(지연 ${LATENCY}ms)` : "실제 카카오"}) ===`);
  console.log(`성공 ${ok.length}/${runs.length}${runs.length - ok.length ? ` (실패 예: ${runs.find((r) => r.error)?.error})` : ""}`);
  console.log(`① 쌍별 Jaccard 평균: ${(pairs ? jSum / pairs : 0).toFixed(3)}  (낮을수록 다양, 코스당 장소 ${avg(sets.map((s) => s.size)).toFixed(1)}곳, 서로 다른 장소 ${freq.size}곳)`);
  console.log("   자주 나온 장소:");
  for (const t of top) console.log(`   - ${t.name} ${t.n}/${ok.length}`);
  if (MOCK_KAKAO) {
    // 가짜 동네에서만: 고른 곳의 인기도 백분위 평균 (다양해지면서 너무 덜 알려진 곳만 고르지 않는지)
    const byId = new Map(WORLD.map((p) => [p.id, p]));
    const pctl = (p: MockPlace) => WORLD.filter((q) => q.bucket === p.bucket && q.pop < p.pop).length / SIZE[p.bucket];
    const ps = ok.flatMap((r) => r.course!.stops.map((s) => byId.get(selected(s).id.replace(/^kakao-/, "")))).filter((p): p is MockPlace => !!p);
    console.log(`   (가짜 동네) 고른 곳 인기도 백분위 평균: ${(avg(ps.map(pctl)) * 100).toFixed(0)} (상위일수록 100)`);
    const cs = promptCandidateIds.flat().map((id) => byId.get(id)).filter((p): p is MockPlace => !!p);
    if (cs.length) console.log(`   (가짜 동네) AI에 보인 후보 목록 인기도 백분위 평균: ${(avg(cs.map(pctl)) * 100).toFixed(0)}`);
  }
  if (promptCandidateIds.length > 1) {
    // 후보 목록끼리 겹침 (AI가 어떤 곳을 고르든 후보 자체가 같으면 결과도 비슷해요)
    const cset = promptCandidateIds.map((l) => new Set(l));
    let s = 0, n = 0;
    for (let a = 0; a < cset.length; a++)
      for (let b = a + 1; b < cset.length; b++) {
        const inter = [...cset[a]].filter((x) => cset[b].has(x)).length;
        s += inter / new Set([...cset[a], ...cset[b]]).size;
        n++;
      }
    console.log(`   후보 목록 쌍별 Jaccard 평균: ${(s / n).toFixed(3)} (코스당 후보 ${avg(promptCandidateIds.map((l) => l.length)).toFixed(0)}곳)`);
  }
  console.log(`⑥ 노출 상위 10곳 비중: ${(top10Share * 100).toFixed(1)}% (전체 장소 자리 ${slotsTotal}개 중, 낮을수록 고르게 · 행동 보정 ${FEEDBACK ? "켬" : "끔"})`);
  console.log(`② 체인 비율: ${pct(chains, total)} (${chains}/${total})`);
  console.log(`③ 영업 안 하는 곳 비율: ${pct(closed, withHours)}${withHours ? ` (영업시간 확인된 ${withHours}곳 중)` : " (구글 영업시간 없음 — GOOGLE_PLACES_API_KEY가 있어야 측정돼요)"}`);
  console.log(`④ 평균 생성 시간: ${Math.round(avg(runs.map((r) => r.ms)))}ms · 코스당 카카오 호출 ${avg(runs.map((r) => r.kakao)).toFixed(1)}번${NO_AI ? "" : ` · AI 호출 ${aiCalls}`}${googleCalls ? ` · 코스당 구글 ${avg(runs.map((r) => r.google)).toFixed(1)}번` : ""}`);
  // ⑤ 장소 품질: 코스에 들어간 곳의 구글 평점 (리뷰 5개 이상만 '평점 있음'으로)
  const rated = ok.flatMap((r) => r.course!.stops.map(selected)).filter((p) => typeof p.googleRating === "number" && (p.googleReviews ?? 0) >= 5);
  const allStops = ok.reduce((a, r) => a + r.course!.stops.length, 0);
  if (rated.length) {
    console.log(
      `⑤ 평균 구글 평점: ${avg(rated.map((p) => p.googleRating!)).toFixed(2)} · 평점 4.2 이상 ${pct(rated.filter((p) => p.googleRating! >= 4.2).length, rated.length)} (평점 확인 ${rated.length}/${allStops}곳)`,
    );
    if (MOCK_GOOGLE && MOCK_KAKAO) {
      // 가짜 동네: 엔진이 조회하지 않은 곳까지 '실제' 평점으로
      const byId = new Map(WORLD.map((p) => [p.id, p]));
      const truths = ok
        .flatMap((r) => r.course!.stops.map((s) => byId.get(selected(s).id.replace(/^kakao-/, ""))))
        .filter((p): p is MockPlace => !!p)
        .map(googleTruth);
      const known = truths.filter((t) => typeof t.rating === "number" && (t.reviews ?? 0) >= 5);
      console.log(
        `   (가짜 동네 실제값) 평균 ${avg(known.map((t) => t.rating!)).toFixed(2)} · 4.2 이상 ${pct(known.filter((t) => t.rating! >= 4.2).length, known.length)}` +
          ` · 동네 가게(구글에 없음·리뷰 5개 미만) ${pct(truths.length - known.length, truths.length)} · 폐업 ${truths.filter((t) => t.status === "closedPermanently").length}곳`,
      );
      // 폐업한 곳이 남았으면 그 코스의 안내 문구 (대신할 곳을 못 찾았는지 확인용)
      for (const r of ok) {
        const shut = r.course!.stops.map(selected).filter((p) => {
          const w = byId.get(p.id.replace(/^kakao-/, ""));
          return w && googleTruth(w).status === "closedPermanently";
        });
        if (shut.length) console.log(`   · 폐업 남음 ${shut.map((p) => p.name).join(", ")} (시드 ${r.seed}) — 안내: ${(r.notices ?? []).join(" / ") || "없음"}`);
      }
    }
  } else {
    console.log("⑤ 평균 구글 평점: n/a (GOOGLE_PLACES_API_KEY 또는 --mock-google 필요)");
  }
  const c1 = await statCounters();
  if (c1 && counters0) {
    const hits = c1.hits - counters0.hits;
    const misses = c1.misses - counters0.misses;
    console.log(`   PlaceStat 캐시 적중률: ${pct(hits, hits + misses)} (적중 ${hits} · 새로 조회 ${misses}${WARM ? ` · 미리 코스 ${WARM}개로 데움` : ""})`);
  } else {
    console.log("   PlaceStat 캐시: 없음 (2단계 전 엔진)");
  }
  if (JSON_OUT) {
    writeFileSync(
      JSON_OUT,
      JSON.stringify(runs.map((r) => ({ seed: r.seed, ms: r.ms, kakao: r.kakao, error: r.error, places: r.course?.stops.map((s) => selected(s).name) })), null, 2),
    );
    console.log(`저장: ${JSON_OUT}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
