/**
 * 상세 취향(TasteDetail) → 카카오 검색어·동선 반경·제외 규칙·AI 지시문. 서버 전용.
 */
import type { SlotType } from "@/lib/itinerary";
import { isCafeChain, isFoodChain } from "./chains";
import { pickOne as pickWith, shuffle, type Rng } from "./rng";
import {
  AGE_GROUPS,
  AVOID_FOODS,
  BUDGETS,
  COMPANIONS,
  EXCLUDE_KINDS,
  RATING_MODES,
  HOBBIES,
  LIKE_FOODS,
  SWIPE_CARDS,
  TRANSPORTS,
  WAITING_OPTIONS,
  companionSummary,
  groupSize,
  labelOf,
  type TasteDetail,
  type Transport,
} from "@/lib/taste";

/* ------------------------------ 이동 수단 → 동선 ------------------------------ */

/** 카카오 검색 반경(m) — 이 안의 매장만 후보가 돼요 */
export const RADIUS: Record<Transport, number> = { walk: 1500, bike: 3000, transit: 4000, car: 8000 };
/** 장소 사이 이동에 비워 둘 시간(분) */
export const TRAVEL_MIN: Record<Transport, number> = { walk: 15, bike: 15, transit: 25, car: 20 };
/** 연달아 가는 두 장소 사이 최대 거리 (AI 지시용) */
const HOP: Record<Transport, string> = {
  walk: "도보 15분(약 1km) 이내",
  bike: "자전거 15분(약 3km) 이내",
  transit: "대중교통 25분 이내",
  car: "차로 20분 이내 (주차 가능한 곳 우선)",
};

/** 어르신(할머니·할아버지, 예전 '부모님과')과 함께인지 */
export function hasElders(t: TasteDetail) {
  const m = t.companionDetails?.members ?? [];
  return m.includes("할머니") || m.includes("할아버지");
}

/** 어린아이와 함께인지 */
export function hasKids(t?: TasteDetail) {
  return !!t?.companionDetails?.members?.includes("아이");
}

/** 50대 이상·다양한 연령대 → 걷는 양을 줄이고 템포를 느긋하게 */
export const isSeniorAge = (t?: TasteDetail) => t?.ageGroup === "50plus" || t?.ageGroup === "mixed";

/** 술집을 후보에서 뺄지: '술 없이 마무리', 10대, 아이 동반 */
export const noDrinks = (t?: TasteDetail) => t?.swipes.finish === "B" || t?.ageGroup === "10s" || hasKids(t);

export const radiusOf = (t?: TasteDetail) => RADIUS[t?.transport ?? "transit"];
export const travelMinOf = (t?: TasteDetail) => TRAVEL_MIN[t?.transport ?? "transit"];

/** 동선 스와이프: 꽉 찬 투어면 한 곳 더, 느긋한 산책이면 한 곳 덜 */
export function stopDelta(t?: TasteDetail) {
  const pace = t?.swipes.pace === "A" ? 1 : t?.swipes.pace === "B" ? -1 : 0;
  // 50대 이상·다양한 연령대는 한 곳 덜 (느긋한 템포), 10·20대는 그대로
  return Math.max(-1, pace - (isSeniorAge(t) ? 1 : 0));
}

/* ------------------------------ 제외 음식 (원천 배제) ------------------------------ */

/** 매장 이름 + 카카오 카테고리에 이 말이 있으면 후보에서 빼요 */
const AVOID_RULES: Record<string, RegExp> = {
  seafood: /해산물|해물|생선|수산|횟집|회센터|활어|물회|조개|대게|킹크랩|랍스터|새우|꽃게|게장|전복|장어|아구|아귀|복어|굴국|굴밥|낙지|문어|오징어|쭈꾸미|주꾸미|초밥|스시|오마카세|해산|매운탕|씨푸드|seafood/i,
  raw: /횟집|회센터|활어|물회|사시미|육회|생선회|초밥|스시|오마카세|사케동|육사시미|뭉티기/,
  spicy: /매운|마라|떡볶이|불닭|짬뽕|닭발|낙곱새|쭈꾸미|주꾸미|찜닭|훠궈|불족발|아구찜|아귀찜|해물찜|닭갈비|김치찌개|부대찌개|감자탕|엽떡|쏘야/,
  herb: /베트남|태국|쌀국수|인도|커리|카레|마라|훠궈|양꼬치|동남아|멕시칸|멕시코|타코|케밥|중동|분짜|팟타이|아시아음식/,
  offal: /곱창|막창|대창|양곱|순대|내장|선지|소머리|염통|닭똥집|오소리감투|돼지국밥/,
  meat: /육류|고기|삼겹|목살|갈비|한우|소고기|돼지|스테이크|정육|바베큐|BBQ|치킨|닭|곱창|막창|족발|보쌈|불고기|육회|버거|샤브|양꼬치|돈까스|돈가스|수육|국밥|감자탕|설렁탕|곰탕|순대|닭갈비|햄버거|함박|양갈비|오리/i,
  dairy: /치즈|피자|크림|그라탕|퐁듀|요거트|요거|젤라또|아이스크림|밀크/,
  greasy: /튀김|돈까스|돈가스|치킨|후라이드|전집|부침|중식|중국요리|탕수육|버거|햄버거|피자|곱창|막창|삼겹|족발|꼬치|기름/,
};

/** 이 매장이 제외 음식에 걸리면 그 이름(예: "매운 음식"), 아니면 undefined */
export function avoidHit(p: { name: string; categoryName: string }, avoidFoods: string[]): string | undefined {
  const text = `${p.name} ${p.categoryName}`;
  for (const id of avoidFoods) {
    if (AVOID_RULES[id]?.test(text)) return labelOf(AVOID_FOODS, id) ?? id;
  }
  return undefined;
}

const DRINK_RE = /술집|주점|호프|요리주점|와인|칵테일|> 바|바$|이자카야|포차|포장마차|맥주|펍|막걸리|전통주|위스키/;
/** 장소 종류 태깅: BAR 술집 · CAFE 카페/디저트 · MEAL 식당 · ACTIVITY 놀거리/산책/전시/소품샵 */
export function slotOf(p: { name: string; categoryName: string }, bucket: "food" | "cafe" | "play"): SlotType {
  if (DRINK_RE.test(p.categoryName) || /LP바|와인바|칵테일바/.test(p.name)) return "BAR";
  if (bucket === "cafe") return "CAFE";
  if (bucket === "food") return "MEAL";
  return "ACTIVITY";
}

/** '술 없이 마무리'면 술집은 후보에서 빼요 (LP바처럼 취미로 고른 곳은 남김) */
export function isDrinkPlace(p: { name: string; categoryName: string }) {
  return DRINK_RE.test(p.categoryName) && !/LP|엘피|만화/i.test(p.name);
}

/* ------------------------------ 가게 형태·체인 제외 (한 곳에서 판정) ------------------------------ */

/** 빼고 싶은 가게 형태 → 매장 이름 + 카카오 카테고리 규칙 (식당·술집에만 적용) */
export const KIND_RULES: Record<string, RegExp> = {
  buffet: /뷔페|부페|무한리필|샐러드바|애슐리|빕스|쿠우쿠우/,
  sashimi: /횟집|회센터|활어|물회|수산|해산물|해물|조개구이|대게|킹크랩|씨푸드|seafood/i,
  bbq: /고기|구이|삼겹|목살|갈비|한우|정육|숯불|화로|양꼬치|곱창|막창|대창|돼지|소고기|바베큐/,
  fastfood: /패스트푸드|햄버거|버거|핫도그|맥도날드|롯데리아|버거킹|KFC|맘스터치/i,
  bunsik: /분식|떡볶이|김밥|라볶이|순대(?!국)|어묵/,
  chicken: /치킨|통닭|닭강정|호프|생맥주/,
  pub: /포차|포장마차|선술집|요리주점/,
};

type GatePlace = { name: string; categoryName: string; bucket?: "food" | "cafe" | "play"; slot?: SlotType };

export interface GateOptions {
  /** 체인 아닌 카페가 하나도 없는 지역이면 카페 체인도 허용 */
  allowCafeChains?: boolean;
  /** 술집 카테고리를 직접 고른 경우처럼 술 제외 규칙을 건너뛸 때 */
  allowDrinks?: boolean;
}

/**
 * 이 매장을 후보에서 빼야 하면 그 이유(예: "카페 체인"), 괜찮으면 undefined.
 * 카카오 후보 수집·서버 교체·예비안·장소 넣기가 모두 이 함수 하나로 걸러요 (규칙이 새지 않게).
 * 사용자가 이름으로 직접 검색했거나 필수 장소로 넣은 곳에는 쓰지 않아요.
 */
export function gateReason(p: GatePlace, t?: TasteDetail, opts: GateOptions = {}): string | undefined {
  if (t?.avoidFoods.length) {
    const hit = avoidHit(p, t.avoidFoods);
    if (hit) return `제외 음식(${hit})`;
  }
  if (!opts.allowDrinks && noDrinks(t) && isDrinkPlace(p)) return "술집 제외";
  const cafe = p.bucket === "cafe" || p.slot === "CAFE";
  if (cafe && !opts.allowCafeChains && isCafeChain(p)) return "카페 체인";
  const eatery = p.slot === "BAR" || (p.bucket === "food" && p.slot !== "CAFE");
  if (eatery && t?.excludeFoodChains && isFoodChain(p)) return "음식점 체인";
  if (eatery && t?.excludeKinds?.length) {
    const text = `${p.name} ${p.categoryName}`;
    for (const k of t.excludeKinds) if (KIND_RULES[k]?.test(text)) return `${labelOf(EXCLUDE_KINDS, k) ?? k} 제외`;
  }
  return undefined;
}

/* ------------------------------ 장소 성격 ------------------------------ */

/** 놀거리 성격: anchor 오래 머무는 메인 활동 · walk 산책·공원·야경 · light 가볍게 둘러보는 곳 */
export type ActivityKind = "anchor" | "walk" | "light";

const ANCHOR_RE =
  /미술관|박물관|전시|갤러리|기념관|과학관|공방|체험|클래스|공예|도자기|영화|극장|시네마|CGV|메가박스|롯데시네마|공연|뮤지컬|연극|스파|찜질|사우나|마사지|온천|방탈출|보드게임|클라이밍|볼링|당구|수목원|식물원|테마파크|놀이공원|아쿠아리움|동물원|만화카페|VR|레저|키즈카페|오락실|노래방/i;
const WALK_RE = /공원|산책|둘레길|숲|정원|호수|저수지|하천|강변|한강|해변|해수욕장|전망대|야경|광장|등산|계곡|명소/;

export function activityKind(p: { name: string; categoryName: string }): ActivityKind {
  const text = `${p.categoryName} ${p.name}`;
  if (ANCHOR_RE.test(text)) return "anchor";
  if (WALK_RE.test(text)) return "walk";
  return "light";
}

/** 미술관·박물관처럼 저녁 일찍 닫는 실내 관람 시설 */
export const isMuseum = (p: { name: string; categoryName: string }) => /미술관|박물관|기념관|과학관|전시관/.test(`${p.categoryName} ${p.name}`);
/** 밤늦게 여는 카페 */
export const isLateCafe = (p: { name: string; categoryName: string }) => /24시|심야|새벽/.test(`${p.categoryName} ${p.name}`);

/** 식사 계열 (점심·저녁이 같은 계열이면 바꿔요). 모르면 "기타" (중복으로 치지 않아요) */
const FAMILY_RULES: [string, RegExp][] = [
  ["분식", /분식|떡볶이|김밥|라볶이/],
  ["패스트푸드", /패스트푸드|햄버거|버거|핫도그/],
  ["치킨", /치킨|통닭|닭강정/],
  ["해산물", /횟집|회센터|해산물|해물|수산|조개|대게|장어|생선|물회/],
  ["고기", /육류|고기|구이|삼겹|갈비|한우|정육|숯불|곱창|막창|양꼬치|돼지|소고기|바베큐|족발|보쌈/],
  ["일식", /일식|일본|초밥|스시|라멘|돈까스|돈가스|돈카츠|우동|소바|덮밥|오마카세/],
  ["중식", /중식|중국|짜장|짬뽕|딤섬|마라|훠궈/],
  ["아시안", /베트남|쌀국수|태국|인도|아시아|동남아|커리|카레/],
  ["양식", /양식|파스타|이탈리|피자|스테이크|비스트로|프랑스|프렌치|레스토랑|브런치|샐러드|멕시|스페인/],
  ["한식", /한식|한정식|백반|국밥|찌개|탕|국수|냉면|칼국수|솥밥|비빔밥|죽|쌈밥|두부|보리밥|해장국/],
];

/** 좋아하는 음식(취향 카드 id) → 식사 계열 이름 (foodFamily와 같은 이름) */
export const LIKE_FAMILY: Record<string, string> = {
  korean: "한식", snack: "분식", chinese: "중식", japanese: "일식", western: "양식", asian: "아시안", fusion: "퓨전",
};

export function foodFamily(p: { name: string; categoryName: string }): string {
  for (const text of [p.categoryName, p.name]) {
    for (const [fam, re] of FAMILY_RULES) if (re.test(text)) return fam;
  }
  return "기타";
}

/* ------------------------------ 카카오 검색어 ------------------------------ */

/** 좋아하는 음식 → 예산대별 구체적인 메뉴 이름 (넓은 'OO 맛집' 대신) */
const DISHES: Record<string, Record<"low" | "mid" | "high", string[]>> = {
  korean: { low: ["국밥", "칼국수", "백반"], mid: ["솥밥", "한식 맛집"], high: ["한정식", "한우"] },
  snack: { low: ["떡볶이", "분식"], mid: ["떡볶이", "분식"], high: ["분식"] },
  chinese: { low: ["짜장면", "중국집"], mid: ["딤섬", "중식"], high: ["중식당", "중식 코스"] },
  japanese: { low: ["라멘", "돈카츠"], mid: ["덮밥", "우동"], high: ["오마카세", "스시"] },
  western: { low: ["파스타", "수제버거"], mid: ["파스타", "브런치"], high: ["비스트로", "파인다이닝"] },
  asian: { low: ["쌀국수"], mid: ["태국음식", "쌀국수"], high: ["아시안 다이닝"] },
  fusion: { low: ["퓨전 요리"], mid: ["퓨전 요리"], high: ["퓨전 다이닝"] },
};
/** 좋아하는 음식이 하나뿐일 때 함께 찾을 다른 계열 (점심·저녁 메뉴가 겹치지 않게) */
const COMPLEMENT: Record<string, string> = {
  korean: "western", western: "korean", japanese: "korean", chinese: "japanese", snack: "korean", asian: "korean", fusion: "korean",
};
const HOBBY_WORD: Record<string, string> = {
  exhibit: "전시",
  shop: "소품샵",
  bookstore: "독립서점",
  craft: "공방 원데이클래스",
  game: "방탈출",
  park: "공원",
  show: "영화관",
  sports: "클라이밍",
  spa: "스파",
  lp: "LP바",
};
const ANCHOR_HOBBIES = new Set(["exhibit", "craft", "game", "show", "sports", "spa"]);

export interface TasteQuery {
  label: string;
  bucket: "food" | "cafe" | "play" | "bar";
  keyword: string;
  /** 이 검색어로 받을 결과 수 (카카오 최대 15) */
  size: number;
}

/** 검색어를 정할 때 필요한 코스 뼈대 정보 */
export interface QueryPlan {
  start: number;
  end: number;
  meals: number;
  breakfast: boolean;
  bar: boolean;
  /** 분류별 후보 목표 수 */
  targets: { food: number; cafe: number; play: number; bar: number };
  /** 오래 머무는 메인 활동이 필요한 긴 일정인지 */
  anchorNeeded: boolean;
  /** 코스 구성에서 고른 놀거리 (없으면 둘 다 허용). 둘 다 false면 놀거리를 찾지 않아요 */
  walk?: boolean;
  hobby?: boolean;
}

const sizeFor = (target: number, n: number) => Math.min(15, Math.max(4, Math.ceil(target / Math.max(1, n)) + 2));

/** 메뉴 이름 자체가 제외 음식·제외 가게 형태에 걸리면 검색하지 않아요 */
function dishAllowed(dish: string, t: TasteDetail) {
  return !gateReason({ name: dish, categoryName: dish, bucket: "food", slot: "MEAL" }, t);
}

function tierOf(t: TasteDetail): "low" | "mid" | "high" {
  if (t.budget === "low") return "low";
  if (t.budget === "high") return "high";
  return t.swipes.meal === "B" ? "high" : "mid";
}

/** 식사 검색어: 서로 다른 계열 2가지 이상 + (있으면) 예산·웨이팅·분위기 수식어 한 개 */
function foodQueries(region: string, t: TasteDetail, plan: QueryPlan, rng: Rng): TasteQuery[] {
  const pet = t.pet === "required" ? "애견동반 " : "";
  if (plan.meals === 0) {
    return [{ label: "음식", bucket: "food", keyword: `${region} ${pet}맛집`, size: Math.max(4, plan.targets.food) }];
  }
  const tier = tierOf(t);
  const keywords: string[] = [];
  // 계열 고르기: 1·2등 음식 → 하나뿐이면 어울리는 다른 계열 → 없으면 함께하는 사람·분위기 기준
  let families = t.likeFoods.slice(0, 2);
  if (families.length === 1) families.push(COMPLEMENT[families[0]] ?? "korean");
  if (!families.length) {
    if (t.avoidFoods.includes("meat")) families = ["korean", "western"];
    else if (hasElders(t) || t.ageGroup === "50plus") families = ["korean", "chinese"];
    else if (t.companionType === "couple" || t.swipes.meal === "B") families = ["western", "japanese"];
    else families = ["korean", "japanese"];
  }
  for (const f of families) {
    const options = (DISHES[f]?.[tier] ?? []).filter((d) => dishAllowed(d, t));
    const fallback = (DISHES[f]?.mid ?? []).filter((d) => dishAllowed(d, t));
    const dish = pickWith(options.length ? options : fallback.length ? fallback : ["맛집"], rng);
    keywords.push(`${region} ${keywords.length === 0 ? pet : ""}${dish}`);
  }
  if (t.avoidFoods.includes("meat")) keywords.push(`${region} 비건 채식`);
  if (plan.breakfast) keywords.push(`${region} 브런치`);
  // 수식어 검색어 하나 (예산 > 웨이팅 > 분위기 순). 카카오는 수식어가 많으면 결과가 줄어서 두 단어까지만
  const mod =
    t.budget === "low" ? "가성비 맛집"
    : t.budget === "high" ? "분위기 좋은 레스토랑"
    : t.waiting === "none" ? "예약 맛집"
    : t.waiting === "ok" ? "웨이팅 맛집"
    : t.swipes.mood === "A" ? "핫플 맛집"
    : t.swipes.mood === "B" ? "한적한 맛집"
    : hasElders(t) ? "한정식" : "맛집";
  if (dishAllowed(mod, t)) keywords.push(`${region} ${mod}`);
  const uniq = [...new Set(keywords)];
  const size = sizeFor(plan.targets.food, uniq.length);
  return uniq.map((keyword) => ({ label: "음식", bucket: "food", keyword, size }));
}

function cafeQueries(region: string, t: TasteDetail, plan: QueryPlan): TasteQuery[] {
  const pet = t.pet === "required" ? "애견동반 " : "";
  const words: string[] = [];
  words.push(
    t.swipes.cafe === "A" ? "감성카페"
    : t.swipes.cafe === "B" || t.swipes.mood === "B" || t.waiting === "none" ? "조용한 카페"
    : t.swipes.mood === "A" ? "핫플 카페" : "카페",
  );
  if (t.swipes.cafe === "A") words.push("디저트카페");
  if (plan.start < 600) words.push("베이커리");
  if (plan.end >= 1260) words.push("24시 카페");
  const size = sizeFor(plan.targets.cafe, words.length);
  return words.map((w, i) => ({ label: "카페", bucket: "cafe", keyword: `${region} ${i === 0 ? pet : ""}${w}`, size }));
}

function playQueries(region: string, t: TasteDetail, plan: QueryPlan, rng: Rng): TasteQuery[] {
  const words: string[] = [];
  // 고른 취미는 모두 (최대 6개, 넘으면 무작위 6개)
  const hobbies = t.hobbies.length > 6 ? shuffle(t.hobbies, rng).slice(0, 6) : t.hobbies;
  hobbies.forEach((h) => HOBBY_WORD[h] && words.push(HOBBY_WORD[h]));
  if (!hobbies.length) {
    words.push(t.swipes.play === "A" ? "소품샵" : t.swipes.play === "B" ? "체험 공방" : t.swipes.mood === "A" ? "핫플" : "가볼만한곳");
  }
  // 긴 일정인데 오래 머물 활동이 없으면 하나 더 (구경 위주면 전시, 아니면 체험)
  if (plan.anchorNeeded && !hobbies.some((h) => ANCHOR_HOBBIES.has(h))) words.push(t.swipes.play === "B" ? "원데이클래스" : "전시");
  if (t.pet === "required") words.push("반려동물 동반 가볼만한곳");
  // 시간대: 이른 아침은 공원 산책, 밤늦게까지면 야경
  if (plan.start < 600 && !words.includes("공원")) words.push("공원 산책");
  if (plan.end >= 1230) words.push("야경 명소");
  const uniq = [...new Set(words)];
  const size = sizeFor(plan.targets.play, uniq.length);
  return uniq.map((w) => ({ label: "놀거리", bucket: "play", keyword: `${region} ${w}`, size }));
}

function barQueries(region: string, t: TasteDetail, plan: QueryPlan): TasteQuery[] {
  if (!plan.bar || noDrinks(t)) return [];
  const w = t.swipes.mood === "A" ? "칵테일바" : t.budget === "low" ? "이자카야" : "와인바";
  const qs: TasteQuery[] = [{ label: "술집", bucket: "bar", keyword: `${region} ${w}`, size: Math.max(5, plan.targets.bar + 2) }];
  if (t.hobbies.includes("lp")) qs.push({ label: "술집", bucket: "bar", keyword: `${region} LP바`, size: 4 });
  return qs;
}

/**
 * 검색어 끝 단어의 같은 뜻 표현 (2026-12-03). 시드로 하나를 골라, 같은 취향·지역이어도 사람마다 다른 검색 결과가 나오게 해요.
 * 첫 번째가 기본 표현이에요 (시드가 없으면 기본 표현 그대로).
 * 산책·공원·야경 표현은 그 말이 남게 둬요 (취미만 고른 코스에서 산책 검색어를 걸러내는 기준)
 */
export const SYNONYMS: Record<string, string[]> = {
  // 식사
  파스타: ["파스타", "이탈리안", "와인 비스트로", "트라토리아"],
  수제버거: ["수제버거", "버거 맛집", "햄버거"],
  브런치: ["브런치", "브런치 카페", "올데이 브런치"],
  비스트로: ["비스트로", "프렌치 레스토랑", "다이닝 바"],
  파인다이닝: ["파인다이닝", "코스요리", "레스토랑"],
  국밥: ["국밥", "곰탕", "설렁탕"],
  칼국수: ["칼국수", "수제비", "국수 맛집"],
  백반: ["백반", "가정식"],
  솥밥: ["솥밥", "한식 밥집", "정식"],
  "한식 맛집": ["한식 맛집", "한식당"],
  한정식: ["한정식", "한식 코스"],
  한우: ["한우", "소고기"],
  짜장면: ["짜장면", "중국집", "짬뽕"],
  중식: ["중식", "중식당", "마라"],
  중식당: ["중식당", "차이니즈 레스토랑"],
  라멘: ["라멘", "일본 라멘", "츠케멘"],
  돈카츠: ["돈카츠", "돈까스", "카츠"],
  덮밥: ["덮밥", "일식 덮밥", "규동"],
  우동: ["우동", "소바"],
  오마카세: ["오마카세", "스시 오마카세"],
  스시: ["스시", "초밥", "스시야"],
  쌀국수: ["쌀국수", "베트남음식", "분짜"],
  태국음식: ["태국음식", "팟타이", "타이 레스토랑"],
  떡볶이: ["떡볶이", "즉석떡볶이"],
  // 카페
  감성카페: ["감성카페", "분위기 좋은 카페", "예쁜 카페"],
  디저트카페: ["디저트카페", "케이크 맛집", "디저트"],
  "조용한 카페": ["조용한 카페", "아늑한 카페", "작업하기 좋은 카페"],
  "핫플 카페": ["핫플 카페", "신상 카페", "인기 카페"],
  카페: ["카페", "개인 카페", "로스터리 카페"],
  "24시 카페": ["24시 카페", "심야 카페"],
  베이커리: ["베이커리", "빵집", "베이커리 카페"],
  // 놀거리
  전시: ["전시", "갤러리", "미술관"],
  소품샵: ["소품샵", "편집샵", "잡화점"],
  독립서점: ["독립서점", "동네서점", "책방"],
  "공방 원데이클래스": ["공방 원데이클래스", "원데이클래스", "공방 체험"],
  방탈출: ["방탈출", "보드게임카페"],
  "공원 산책": ["공원 산책", "산책로", "산책하기 좋은 공원"],
  "야경 명소": ["야경 명소", "야경 스팟", "야경 전망"],
  가볼만한곳: ["가볼만한곳", "명소", "데이트 코스"],
  // 술집
  와인바: ["와인바", "내추럴 와인바"],
  칵테일바: ["칵테일바", "바"],
  이자카야: ["이자카야", "일본식 주점"],
};

/** 동의어 열쇠 (긴 표현부터 맞춰 봐요: '조용한 카페'가 '카페'보다 먼저) */
const SYN_KEYS = Object.keys(SYNONYMS).sort((a, b) => b.length - a.length);

/** 검색어 끝이 동의어 목록에 있으면 시드로 한 표현을 골라 바꿔요. allowed에 걸리는 표현(제외 음식 등)은 고르지 않아요 */
export function varyKeyword(keyword: string, rng: Rng, allowed: (word: string) => boolean = () => true): string {
  const key = SYN_KEYS.find((k) => keyword === k || keyword.endsWith(` ${k}`));
  if (!key) return keyword;
  const options = SYNONYMS[key].filter((w) => w === key || allowed(w));
  return keyword.slice(0, keyword.length - key.length) + pickWith(options, rng);
}

/**
 * 상세 취향 + 코스 뼈대로 분류별 검색어 (식사 2계열 이상, 취미 전부, 시간대 검색어 포함)
 * rng를 주면 메뉴·취미 고르기와 검색어 표현(동의어)이 시드를 따라요. 없으면 메뉴는 무작위, 표현은 기본 그대로
 */
export function tasteQueries(region: string, t: TasteDetail, plan: QueryPlan, rng?: Rng): TasteQuery[] {
  const queries = baseTasteQueries(region, t, plan, rng ?? Math.random);
  if (!rng) return queries;
  const seen = new Set<string>();
  return queries
    .map((q) => ({ ...q, keyword: varyKeyword(q.keyword, rng, (w) => q.bucket !== "food" || dishAllowed(w, t)) }))
    .filter((q) => {
      if (seen.has(q.keyword)) return false;
      seen.add(q.keyword);
      return true;
    });
}

function baseTasteQueries(region: string, t: TasteDetail, plan: QueryPlan, rng: Rng): TasteQuery[] {
  // 코스 구성에서 빼기로 한 분류는 찾지 않아요 (목표 수 0)
  const walkOnly = plan.walk === true && plan.hobby === false;
  const hobbyOnly = plan.hobby === true && plan.walk === false;
  let play = plan.targets.play > 0 ? playQueries(region, t, plan, rng) : [];
  if (walkOnly) {
    const size = sizeFor(plan.targets.play, 3);
    play = ["산책 공원", "산책로", plan.end >= 1230 ? "야경 명소" : "공원"].map((w) => ({ label: "놀거리", bucket: "play" as const, keyword: `${region} ${w}`, size }));
  } else if (hobbyOnly) {
    play = play.filter((q) => !/산책|공원|야경/.test(q.keyword));
    if (!play.length) play = [{ label: "놀거리", bucket: "play", keyword: `${region} 가볼만한곳`, size: sizeFor(plan.targets.play, 1) }];
  }
  return [
    ...(plan.targets.food > 0 ? foodQueries(region, t, plan, rng) : []),
    ...(plan.targets.cafe > 0 ? cafeQueries(region, t, plan) : []),
    ...play,
    ...barQueries(region, t, plan),
  ];
}

/* ------------------------------ AI 지시문 ------------------------------ */

/** 프롬프트에 넣을 상세 조건 (반드시 지킬 것 / 우선할 것) */
/** 연령대별 분위기·체력(걷는 양)·이동 템포 지시 */
const AGE_RULES: Record<NonNullable<TasteDetail["ageGroup"]>, { must?: string; prefer: string }> = {
  "10s": {
    must: "10대: 술집·바·주점은 절대 넣지 마",
    prefer: "가성비 좋고 트렌디한 곳, 사진 찍기 좋은 곳 위주 · 걷는 양이 많아도 괜찮고 템포는 빠르게",
  },
  "20s": { prefer: "트렌디한 핫플·감성 공간 위주 · 걷는 양이 많아도 괜찮고 템포는 빠르게" },
  "30s": { prefer: "분위기와 퀄리티를 챙긴 곳 위주 · 적당한 템포 (한 곳에서 너무 서두르지 않게)" },
  "40s": { prefer: "편하게 앉을 수 있고 붐비지 않는 곳, 주차·좌석이 넉넉한 곳 위주 · 여유 있는 템포" },
  "50plus": {
    must: "50대 이상: 오래 걷는 동선(구간당 도보 15분 넘게)·계단 많은 곳·시끄러운 곳은 피하고, 앉아서 쉴 수 있는 편한 곳 위주로 느긋한 템포",
    prefer: "조용하고 격식 있는 분위기, 한식·한정식처럼 편한 식사 선호 · 한 곳에 여유 있게 머물기",
  },
  mixed: {
    must: "여러 연령대가 함께: 아이부터 어르신까지 모두 편한 무난한 곳 위주로, 오래 걷거나 계단 많은 곳은 피하고 쉬어 갈 수 있게",
    prefer: "메뉴 폭이 넓은 식당, 넓고 쾌적한 공간 · 여유 있는 템포",
  },
};

export function tastePromptLines(t: TasteDetail, opts: { transportGiven?: boolean } = {}): { must: string[]; prefer: string[] } {
  const must: string[] = [];
  const prefer: string[] = [];
  if (t.ageGroup) {
    const r = AGE_RULES[t.ageGroup];
    prefer.push(`주 연령대: ${labelOf(AGE_GROUPS, t.ageGroup)} → ${r.prefer}`);
    if (r.must) must.push(r.must);
  }
  const comp = COMPANIONS.find((c) => c.id === t.companionType);
  if (comp) {
    const size = groupSize(t);
    prefer.push(`함께 가는 사람: ${companionSummary(t)} (${comp.desc}) · 총 ${size}명${t.companionType === "pet" ? " + 반려동물" : ""}`);
    const members = t.companionDetails?.members ?? [];
    if (hasElders(t)) {
      must.push(
        `어르신(${members.filter((m) => m === "할머니" || m === "할아버지").join("·") || "부모님"}) 동반: 계단이 적고 엘리베이터·평지로 다닐 수 있으며 앉아서 쉴 수 있는 편한 곳 위주로, 오래 걷는 동선은 피해`,
      );
    }
    if (members.includes("아이")) must.push("아이 동반: 넓고 안전한 공간, 유아 의자·키즈 메뉴가 있을 법한 곳 위주로, 시끄러운 술집이나 좁은 바 좌석은 피해");
    if (size >= 4) must.push(`${size >= 5 ? "5" : "4"}명 이상 단체: 단체석·넓은 테이블이 있거나 예약 가능한 매장 위주로, 좌석이 몇 개 없는 작은 가게는 피해`);
    if (t.companionType === "pet" && t.companionDetails?.petMode === "group_pet") prefer.push("여럿이 반려동물과 함께: 야외 테라스·넓은 공간 위주");
  }
  for (const c of SWIPE_CARDS) {
    const a = t.swipes[c.key];
    if (a === "A" || a === "B") prefer.push(`${c.title}: ${(a === "A" ? c.a : c.b).label}`);
  }
  if (t.likeFoods.length) {
    prefer.push(
      `좋아하는 음식: ${t.likeFoods.map((f, i) => `${i + 1}등 ${labelOf(LIKE_FOODS, f)}`).join(", ")} → 식사 장소는 1등 음식을 가장 먼저, 다음으로 2등 음식을 고를 것`,
    );
  }
  if (t.hobbies.length) prefer.push(`좋아하는 활동: ${t.hobbies.map((h) => labelOf(HOBBIES, h)).join(", ")} → 놀거리는 이 중에서`);
  if (t.avoidFoods.length) {
    must.push(`못 먹는 음식: ${t.avoidFoods.map((f) => labelOf(AVOID_FOODS, f)).join(", ")} → 이 음식이 주메뉴인 곳은 A안·예비안 어디에도 절대 넣지 마`);
  }
  if (t.swipes.finish === "B") must.push("술 없이 마무리: 술집·바·주점은 넣지 마");
  if (t.pet === "required") {
    must.push("반려동물 동반 필수: 반려동물과 함께 들어갈 수 있는 곳(애견·반려동물 동반 표시, 야외 테라스, 공원) 위주로 고르고, tip에 '반려동물 동반 가능 여부를 방문 전 확인하세요'를 넣어");
  }
  const tr = opts.transportGiven ? undefined : TRANSPORTS.find((x) => x.id === t.transport);
  if (tr) must.push(`이동 수단: ${tr.label} → 연달아 가는 두 장소는 ${HOP[tr.id]}로, 주소가 가까운 순서로 이어`);
  if (t.waiting) prefer.push(`웨이팅: ${labelOf(WAITING_OPTIONS, t.waiting)}${t.waiting === "none" ? " → 웨이팅 긴 유명 맛집은 피하고, 예약 가능한 곳 우선" : ""}`);
  if (t.budget) prefer.push(`1인 예산: ${labelOf(BUDGETS, t.budget)} → 이 가격대에 맞는 곳`);
  // 카드 B: 체인·가게 형태 제외 (목록에서 이미 뺐지만 AI에게도 분명히)
  must.push("카페는 스타벅스·투썸·이디야·메가커피·컴포즈·빽다방 같은 대형·저가 체인 카페를 넣지 마");
  if (t.excludeFoodChains) must.push("음식점 프랜차이즈·체인점(버거·치킨·피자·분식·고깃집 체인 등)은 넣지 마. 개인이 운영하는 가게만");
  if (t.excludeKinds?.length) {
    must.push(`가고 싶지 않은 가게 형태: ${t.excludeKinds.map((k) => labelOf(EXCLUDE_KINDS, k) ?? k).join(", ")} → 이런 가게는 절대 넣지 마`);
  }
  // 카드 A: 평점 기준 (실제 검증은 서버가 구글 평점으로 해요)
  if (t.ratingMode && t.ratingMode !== "any") {
    const r = RATING_MODES.find((x) => x.id === t.ratingMode)!;
    prefer.push(
      `가게 고르는 기준: ${r.label}(${r.desc}) → ${t.ratingMode === "hidden" ? "유명 체인·관광객용 대형 매장보다 동네에서 평이 좋은 작은 가게" : "평이 좋고 이름난 가게"} 위주로`,
    );
  }
  return { must, prefer };
}
