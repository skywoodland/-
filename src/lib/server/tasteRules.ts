/**
 * 상세 취향(TasteDetail) → 카카오 검색어·동선 반경·제외 규칙·AI 지시문. 서버 전용.
 */
import { includesEvening } from "@/lib/timeRange";
import type { SlotType } from "@/lib/itinerary";
import {
  AGE_GROUPS,
  AVOID_FOODS,
  BUDGETS,
  COMPANIONS,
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

/* ------------------------------ 카카오 검색어 ------------------------------ */

const FOOD_WORD: Record<string, string> = {
  korean: "한식",
  snack: "분식",
  chinese: "중식",
  japanese: "일식",
  western: "양식",
  asian: "베트남 음식",
  fusion: "퓨전 요리",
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

export interface TasteQuery {
  label: string;
  keyword: string;
}

/** 상세 취향으로 카테고리별 검색어 4~6개 */
export function tasteQueries(region: string, t: TasteDetail, timeSlot: string): TasteQuery[] {
  const pet = t.pet === "required" ? "애견동반 " : "";
  const qs: TasteQuery[] = [];

  // 식사: 1·2등 음식 우선 (식사 스와이프 B면 레스토랑, 아니면 맛집)
  const suffix = t.swipes.meal === "B" ? "레스토랑" : "맛집";
  const foods = t.likeFoods.slice(0, 2).map((f) => FOOD_WORD[f]).filter(Boolean);
  if (foods.length) foods.forEach((w) => qs.push({ label: "음식", keyword: `${region} ${pet}${w} ${w === "분식" ? "맛집" : suffix}` }));
  else if (t.avoidFoods.includes("meat")) qs.push({ label: "음식", keyword: `${region} ${pet}비건 채식` });
  else if (hasElders(t)) qs.push({ label: "음식", keyword: `${region} ${pet}한정식` });
  else qs.push({ label: "음식", keyword: `${region} ${pet}${t.swipes.meal === "A" ? "노포 맛집" : t.swipes.meal === "B" ? "분위기 좋은 레스토랑" : "맛집"}` });

  // 카페
  const cafe = t.swipes.cafe === "A" ? "감성카페" : t.swipes.cafe === "B" || t.swipes.mood === "B" ? "조용한 카페" : "카페";
  qs.push({ label: "카페", keyword: `${region} ${pet}${cafe}` });

  // 놀거리: 고른 취미 중 최대 2개 (여러 개면 매번 조금씩 다르게)
  const hobbies = [...t.hobbies].sort(() => Math.random() - 0.5).slice(0, 2);
  if (hobbies.length) hobbies.forEach((h) => qs.push({ label: "놀거리", keyword: `${region} ${HOBBY_WORD[h]}` }));
  else if (pet) qs.push({ label: "놀거리", keyword: `${region} 반려동물 동반 가볼만한곳` });
  else {
    const play = t.swipes.play === "A" ? "소품샵" : t.swipes.play === "B" ? "체험 공방" : t.swipes.mood === "A" ? "핫플" : "가볼만한곳";
    qs.push({ label: "놀거리", keyword: `${region} ${play}` });
  }

  // 마무리 술: '술 없이'면 검색 안 함
  const wantsDrink = !noDrinks(t) && (t.swipes.finish === "A" || (t.swipes.finish !== "B" && includesEvening(timeSlot)));
  if (wantsDrink) qs.push({ label: "술집", keyword: `${region} ${t.swipes.mood === "A" ? "칵테일바" : "와인바"}` });
  return qs;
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
  return { must, prefer };
}
