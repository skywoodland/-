/**
 * 취향 프로필 상세 데이터 (4단계 만들기 흐름)
 * 화면과 서버가 함께 씁니다. Profile.tasteCards(JSON)에 { v: 2, ... } 형태로 저장돼요.
 * 예전 프로필(취향 카드 id 배열)도 읽을 수 있게 변환해 줍니다.
 */
import { TASTE_CARDS } from "./mock";

export interface Option<T extends string = string> {
  id: T;
  emoji: string;
  label: string;
}

/* ------------------------------ Step 1. 동반자 ------------------------------ */

export type Companion = "solo" | "couple" | "friends" | "family" | "pet" | "etc";

export const COMPANIONS: (Option<Companion> & { desc: string })[] = [
  { id: "solo", emoji: "🎧", label: "나 혼자", desc: "온전한 나만의 시간" },
  { id: "couple", emoji: "💘", label: "연인과", desc: "설레는 데이트" },
  { id: "friends", emoji: "🍻", label: "친구와", desc: "신나는 수다와 놀거리" },
  { id: "family", emoji: "🏡", label: "가족과", desc: "편안하고 만족스러운 가족 나들이" },
  { id: "pet", emoji: "🐾", label: "반려동물과", desc: "반려동물과 함께하는 나들이" },
  { id: "etc", emoji: "✨", label: "기타 / 직접 설정", desc: "누구와 가는지 직접 적어요" },
];

/** 친구와: 인원수 (4 = 4명 이상) */
export const FRIEND_COUNTS: { count: 2 | 3 | 4; label: string }[] = [
  { count: 2, label: "2명" },
  { count: 3, label: "3명" },
  { count: 4, label: "4명 이상" },
];

/** 가족과: 함께 가는 가족 (본인 제외, 여러 명) */
export const FAMILY_MEMBERS = ["엄마", "아빠", "할머니", "할아버지", "형제·자매", "아이", "기타"] as const;
export type FamilyMember = (typeof FAMILY_MEMBERS)[number];

/** 반려동물과: 나 + 반려동물 / 여럿이 + 반려동물 */
export type PetMode = "solo_pet" | "group_pet";
export const PET_MODES: { id: PetMode; label: string }[] = [
  { id: "solo_pet", label: "나 + 반려동물" },
  { id: "group_pet", label: "여럿이 + 반려동물" },
];

export interface CompanionDetails {
  count?: 2 | 3 | 4;
  members?: FamilyMember[];
  petMode?: PetMode;
}

/** 이 동반 형태로 넘어가려면 서브 선택이 필요한지 */
export function companionReady(type?: Companion, d?: CompanionDetails) {
  if (!type) return false;
  if (type === "friends") return !!d?.count;
  if (type === "family") return !!d?.members?.length;
  if (type === "pet") return !!d?.petMode;
  return true;
}

/** 함께 가는 인원 (나 포함, 반려동물 제외). 여럿이+반려동물은 3명으로 봐요 */
export function groupSize(t: Pick<TasteDetail, "companionType" | "companionDetails">) {
  switch (t.companionType) {
    case "couple":
      return 2;
    case "friends":
      return t.companionDetails?.count ?? 2;
    case "family":
      return 1 + (t.companionDetails?.members?.length ?? 1);
    case "pet":
      return t.companionDetails?.petMode === "group_pet" ? 3 : 1;
    default:
      return 1;
  }
}

/** 동반 형태를 짧은 말로 (예: "친구 4명 이상", "가족(할머니·아이)") */
export function companionSummary(t: Pick<TasteDetail, "companionType" | "companionDetails" | "companionNote">) {
  const d = t.companionDetails;
  switch (t.companionType) {
    case "solo":
      return "나 혼자";
    case "couple":
      return "연인과";
    case "friends":
      return d?.count ? `친구 ${d.count >= 4 ? "4명 이상" : `${d.count}명`}` : "친구와";
    case "family":
      return d?.members?.length ? `가족(${d.members.join("·")})` : "가족과";
    case "pet":
      return d?.petMode === "group_pet" ? "여럿이 + 반려동물" : "나 + 반려동물";
    case "etc":
      return t.companionNote ? `직접 설정: ${t.companionNote}` : "기타";
  }
  return undefined;
}

/** 주 연령대 (단일 선택) → 장소 분위기·걷는 양·이동 템포 기준 */
export type AgeGroup = "10s" | "20s" | "30s" | "40s" | "50plus" | "mixed";
export const AGE_GROUPS: Option<AgeGroup>[] = [
  { id: "10s", emoji: "🎒", label: "10대" },
  { id: "20s", emoji: "🙋", label: "20대" },
  { id: "30s", emoji: "💼", label: "30대" },
  { id: "40s", emoji: "👔", label: "40대" },
  { id: "50plus", emoji: "🧓", label: "50대 이상" },
  { id: "mixed", emoji: "👨‍👩‍👧", label: "다양한 연령대(가족 등)" },
];

/* ------------------------------ Step 2. 밸런스 게임 ------------------------------ */

export type SwipeKey = "mood" | "pace" | "meal" | "cafe" | "play" | "finish";
/** A = 왼쪽 선택지, B = 오른쪽 선택지, any = 상관없음 */
export type SwipeAnswer = "A" | "B" | "any";

export interface SwipeSide {
  emoji: string;
  label: string;
  /** 칩·요약에 쓰는 짧은 이름 */
  short: string;
}

export const SWIPE_CARDS: { key: SwipeKey; title: string; a: SwipeSide; b: SwipeSide }[] = [
  {
    key: "mood",
    title: "분위기",
    a: { emoji: "🔥", label: "힙하고 활기찬 핫플", short: "힙한 핫플" },
    b: { emoji: "🌿", label: "조용하고 한적한 곳", short: "조용한 곳" },
  },
  {
    key: "pace",
    title: "동선",
    a: { emoji: "🏃", label: "알차게 꽉 채운 투어", short: "꽉 찬 투어" },
    b: { emoji: "🚶", label: "느긋하게 여유로운 산책", short: "느긋한 산책" },
  },
  {
    key: "meal",
    title: "식사",
    a: { emoji: "🍜", label: "맛으로 승부하는 로컬 맛집", short: "로컬 맛집" },
    b: { emoji: "🍽️", label: "분위기 좋은 레스토랑", short: "분위기 레스토랑" },
  },
  {
    key: "cafe",
    title: "카페",
    a: { emoji: "📸", label: "사진·디저트 감성 카페", short: "감성 카페" },
    b: { emoji: "☕", label: "대화하기 편한 조용한 카페", short: "조용한 카페" },
  },
  {
    key: "play",
    title: "놀거리",
    a: { emoji: "🖼️", label: "소품샵·전시·구경 위주", short: "구경 위주" },
    b: { emoji: "🎨", label: "직접 즐기는 체험·액티비티", short: "체험·액티비티" },
  },
  {
    key: "finish",
    title: "마무리",
    a: { emoji: "🍷", label: "분위기 좋게 술 한잔", short: "술 한잔" },
    b: { emoji: "🌙", label: "술 없이 깔끔하게 마무리", short: "술 없이 마무리" },
  },
];

/* ------------------------------ Step 3. 상세 취향 ------------------------------ */

export const LIKE_FOODS: Option[] = [
  { id: "korean", emoji: "🍚", label: "한식" },
  { id: "snack", emoji: "🍢", label: "분식" },
  { id: "chinese", emoji: "🥟", label: "중식" },
  { id: "japanese", emoji: "🍣", label: "일식" },
  { id: "western", emoji: "🍝", label: "양식" },
  { id: "asian", emoji: "🍜", label: "동남아" },
  { id: "fusion", emoji: "🥢", label: "퓨전" },
];
export const MAX_LIKE_FOODS = 2;

export const AVOID_FOODS: Option[] = [
  { id: "seafood", emoji: "🦐", label: "해산물·갑각류" },
  { id: "raw", emoji: "🐟", label: "날것(회·육회)" },
  { id: "spicy", emoji: "🌶️", label: "매운 음식" },
  { id: "herb", emoji: "🌿", label: "고수·향신료" },
  { id: "offal", emoji: "🫕", label: "내장류(곱창·순대)" },
  { id: "meat", emoji: "🥩", label: "육류(채식 선호)" },
  { id: "dairy", emoji: "🧀", label: "유제품·치즈" },
  { id: "greasy", emoji: "🍟", label: "기름진 음식" },
];

export const HOBBIES: Option[] = [
  { id: "exhibit", emoji: "🖼️", label: "전시·미술관" },
  { id: "shop", emoji: "🛍️", label: "소품샵·편집샵" },
  { id: "bookstore", emoji: "📚", label: "독립서점" },
  { id: "craft", emoji: "🧶", label: "공방·원데이클래스" },
  { id: "game", emoji: "🎲", label: "보드게임·방탈출" },
  { id: "park", emoji: "🌳", label: "공원·수목원 산책" },
  { id: "show", emoji: "🎬", label: "영화·공연" },
  { id: "sports", emoji: "🎳", label: "볼링·클라이밍·액티비티" },
  { id: "spa", emoji: "♨️", label: "찜질방·스파·마사지" },
  { id: "lp", emoji: "🎵", label: "LP바·만화카페" },
];

export type PetOption = "required" | "none";
export const PET_OPTIONS: Option<PetOption>[] = [
  { id: "required", emoji: "🐾", label: "반려동물 동반 필수" },
  { id: "none", emoji: "🚫", label: "동반 불가(상관없음)" },
];

export type Transport = "walk" | "transit" | "bike" | "car";
export const TRANSPORTS: Option<Transport>[] = [
  { id: "walk", emoji: "🚶", label: "도보" },
  { id: "transit", emoji: "🚌", label: "대중교통" },
  { id: "bike", emoji: "🚲", label: "자전거" },
  { id: "car", emoji: "🚗", label: "자가용" },
];

export type Waiting = "ok" | "none";
export const WAITING_OPTIONS: Option<Waiting>[] = [
  { id: "ok", emoji: "⏳", label: "줄 서서라도 맛집" },
  { id: "none", emoji: "🍃", label: "웨이팅 없는 쾌적한 곳" },
];

export type Budget = "low" | "mid" | "high";
export const BUDGETS: Option<Budget>[] = [
  { id: "low", emoji: "💸", label: "가성비(3만 이하)" },
  { id: "mid", emoji: "💳", label: "적당히(3~6만)" },
  { id: "high", emoji: "💎", label: "플렉스(7만 이상)" },
];

/** 가게 고르는 기준 (구글 평점·리뷰 수로 검증, 식사·카페·술집에만 적용) */
export type RatingMode = "any" | "high" | "proven" | "hidden";
export const RATING_MODES: (Option<RatingMode> & { desc: string })[] = [
  { id: "any", emoji: "🙆", label: "상관없어요", desc: "평점은 보지 않고 영업시간만 확인해요" },
  { id: "high", emoji: "⭐", label: "평점 높은 곳 우선", desc: "구글 평점 4.2 이상" },
  { id: "proven", emoji: "🏆", label: "검증된 인기 맛집·명소", desc: "평점 4.2 이상 + 리뷰 100개 이상" },
  { id: "hidden", emoji: "💎", label: "숨은 고평점 로컬", desc: "평점 4.4 이상 + 리뷰가 너무 많지 않은 곳" },
];

/** 빼고 싶은 가게 형태 ('못 먹는 음식'은 재료, 이건 가게 형태) */
export const EXCLUDE_KINDS: Option[] = [
  { id: "buffet", emoji: "🍱", label: "뷔페·무한리필" },
  { id: "sashimi", emoji: "🐟", label: "횟집·해산물 전문" },
  { id: "bbq", emoji: "🥓", label: "고깃집·구이" },
  { id: "fastfood", emoji: "🍔", label: "패스트푸드·버거" },
  { id: "bunsik", emoji: "🍢", label: "분식·김밥" },
  { id: "chicken", emoji: "🍗", label: "치킨·호프" },
  { id: "pub", emoji: "🏮", label: "포차·실내포차" },
];

/**
 * 다른 선택 때문에 이미 빠지거나 고를 수 없는 가게 형태 → 화면에 보여 줄 이유 (없으면 고를 수 있음)
 * 예: '날것' 제외면 횟집은 이미 빠져요, 좋아하는 음식에 분식이 있으면 분식 제외는 못 골라요
 */
export function excludeKindLock(t: TasteDetail, id: string): string | undefined {
  const avoid = t.avoidFoods;
  if (id === "sashimi" && (avoid.includes("raw") || avoid.includes("seafood"))) return "못 먹는 음식으로 이미 빠져요";
  if ((id === "bbq" || id === "chicken") && avoid.includes("meat")) return "못 먹는 음식으로 이미 빠져요";
  if (id === "pub" && t.swipes.finish === "B") return "'술 없이 마무리'로 이미 빠져요";
  if (id === "bunsik" && t.likeFoods.includes("snack")) return "좋아하는 음식에 분식이 있어요";
  return undefined;
}

/* ------------------------------ 저장 구조 ------------------------------ */

export interface TasteDetail {
  companionType?: Companion;
  /** 친구 인원수 / 함께 가는 가족 / 반려동물 동반 방식 */
  companionDetails?: CompanionDetails;
  /** '기타 / 직접 설정'일 때 직접 적은 말 (예: 회사 동료) */
  companionNote?: string;
  /** 주 연령대 */
  ageGroup?: AgeGroup;
  swipes: Partial<Record<SwipeKey, SwipeAnswer>>;
  /** 좋아하는 음식 [1등, 2등] */
  likeFoods: string[];
  /** 못 먹거나 안 좋아하는 음식 → AI 코스에서 완전히 제외 */
  avoidFoods: string[];
  hobbies: string[];
  pet?: PetOption;
  transport?: Transport;
  waiting?: Waiting;
  budget?: Budget;
  /** 가게 고르는 기준 (없으면 상관없음) */
  ratingMode?: RatingMode;
  /** 음식점 프랜차이즈·체인점 제외 (카페 체인은 늘 빼요) */
  excludeFoodChains?: boolean;
  /** 빼고 싶은 가게 형태 (EXCLUDE_KINDS id) */
  excludeKinds?: string[];
}

export type AvatarKind = "emoji" | "photo" | "ai";

/** Profile.tasteCards 에 실제로 들어가는 JSON */
export interface StoredTaste extends TasteDetail {
  v: 2;
  avatar?: { kind: AvatarKind; url?: string; title?: string; animal?: string };
  /** AI 아바타 생성 횟수를 세는 키 (프로필마다 하나) */
  avatarKey?: string;
}

export const emptyTaste = (): TasteDetail => ({ swipes: {}, likeFoods: [], avoidFoods: [], hobbies: [] });

const ids = <T extends string>(list: Option<T>[]) => new Set<string>(list.map((o) => o.id));
const COMPANION_IDS = ids(COMPANIONS);
const AGE_IDS = ids(AGE_GROUPS);
const LIKE_IDS = ids(LIKE_FOODS);
const AVOID_IDS = ids(AVOID_FOODS);
const HOBBY_IDS = ids(HOBBIES);
const PET_IDS = ids(PET_OPTIONS);
const TRANSPORT_IDS = ids(TRANSPORTS);
const WAITING_IDS = ids(WAITING_OPTIONS);
const BUDGET_IDS = ids(BUDGETS);
const RATING_IDS = ids(RATING_MODES);
const EXCLUDE_KIND_IDS = ids(EXCLUDE_KINDS);

const one = <T extends string>(v: unknown, allowed: Set<string>) => (typeof v === "string" && allowed.has(v) ? (v as T) : undefined);
const many = (v: unknown, allowed: Set<string>, max = 20) =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && allowed.has(x)))].slice(0, max) : [];

/** 아무 값이나 받아서 알려진 값만 남깁니다 (서버 검증·DB 읽기 공용) */
export function cleanTaste(raw: unknown): TasteDetail {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const sw = (r.swipes && typeof r.swipes === "object" ? r.swipes : {}) as Record<string, unknown>;
  const swipes: TasteDetail["swipes"] = {};
  for (const c of SWIPE_CARDS) {
    const a = sw[c.key];
    if (a === "A" || a === "B" || a === "any") swipes[c.key] = a;
  }
  // 예전 저장값: companion = "parents" → 가족(엄마·아빠)
  let companionType = one<Companion>(r.companionType ?? r.companion, COMPANION_IDS);
  const rd = (r.companionDetails && typeof r.companionDetails === "object" ? r.companionDetails : {}) as Record<string, unknown>;
  let companionDetails: CompanionDetails | undefined;
  if (!companionType && (r.companionType ?? r.companion) === "parents") {
    companionType = "family";
    companionDetails = { members: ["엄마", "아빠"] };
  } else if (companionType === "friends") {
    const c = Number(rd.count);
    companionDetails = c === 2 || c === 3 || c === 4 ? { count: c } : undefined;
  } else if (companionType === "family") {
    const m = many(rd.members, new Set<string>(FAMILY_MEMBERS)) as FamilyMember[];
    companionDetails = m.length ? { members: m } : undefined;
  } else if (companionType === "pet") {
    companionDetails = { petMode: rd.petMode === "group_pet" ? "group_pet" : "solo_pet" };
  }
  const note = companionType === "etc" && typeof r.companionNote === "string" ? r.companionNote.trim().slice(0, 20) : "";
  return {
    companionType,
    companionDetails,
    companionNote: note || undefined,
    ageGroup: one<AgeGroup>(r.ageGroup, AGE_IDS),
    swipes,
    likeFoods: many(r.likeFoods, LIKE_IDS, MAX_LIKE_FOODS),
    avoidFoods: many(r.avoidFoods, AVOID_IDS),
    hobbies: many(r.hobbies, HOBBY_IDS),
    pet: one<PetOption>(r.pet, PET_IDS),
    transport: one<Transport>(r.transport, TRANSPORT_IDS),
    waiting: one<Waiting>(r.waiting, WAITING_IDS),
    budget: one<Budget>(r.budget, BUDGET_IDS),
    ratingMode: one<RatingMode>(r.ratingMode, RATING_IDS),
    excludeFoodChains: r.excludeFoodChains === true ? true : undefined,
    excludeKinds: many(r.excludeKinds, EXCLUDE_KIND_IDS),
  };
}

/** 예전 취향 카드(id 배열) → 새 구조로 최대한 옮기기 */
export function fromLegacyCards(cards: string[]): TasteDetail {
  const t = emptyTaste();
  const has = (id: string) => cards.includes(id);
  if (has("pet")) {
    t.companionType = "pet";
    t.companionDetails = { petMode: "solo_pet" };
    t.pet = "required";
  } else if (has("parents")) {
    t.companionType = "family";
    t.companionDetails = { members: ["엄마", "아빠"] };
  }
  if (has("quiet")) t.swipes.mood = "B";
  if (has("walk")) t.swipes.pace = "B";
  if (has("food")) t.swipes.meal = "A";
  if (has("cafe") || has("dessert") || has("photo")) t.swipes.cafe = "A";
  if (has("active")) t.swipes.play = "B";
  else if (has("art") || has("shop")) t.swipes.play = "A";
  if (has("drink")) t.swipes.finish = "A";
  if (has("art")) t.hobbies.push("exhibit");
  if (has("shop")) t.hobbies.push("shop");
  if (has("walk")) t.hobbies.push("park");
  return t;
}

/** DB의 tasteCards JSON 읽기 (예전 배열·새 객체 모두) */
export function readStoredTaste(json: unknown): {
  taste: TasteDetail;
  avatar?: StoredTaste["avatar"];
  avatarKey?: string;
  legacyCards?: string[];
} {
  if (Array.isArray(json)) {
    const cards = json.filter((x): x is string => typeof x === "string");
    return { taste: fromLegacyCards(cards), legacyCards: cards };
  }
  const r = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
  const av = r.avatar as StoredTaste["avatar"] | undefined;
  const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
  const avatar =
    av && (av.kind === "photo" || av.kind === "ai") && typeof av.url === "string"
      ? { kind: av.kind, url: av.url, title: av.kind === "ai" ? text(av.title, 40) : undefined, animal: av.kind === "ai" ? text(av.animal, 20) : undefined }
      : undefined;
  return {
    taste: cleanTaste(r),
    avatar,
    avatarKey: typeof r.avatarKey === "string" ? r.avatarKey.slice(0, 40) : undefined,
  };
}

/* ------------------------------ 칩(태그) 표시 ------------------------------ */

const find = (list: Option[], id: string) => list.find((o) => o.id === id);

/**
 * 프로필을 짧은 칩 id 목록으로 (화면에서 chipOf로 이모지·이름을 얻어요)
 * 예: ["with:couple", "sw:mood:A", "like:korean", "avoid:spicy", "hobby:exhibit", "pet:required", "move:walk"]
 */
export function tasteChipIds(t: TasteDetail): string[] {
  const out: string[] = [];
  if (t.companionType) out.push(`with:${t.companionType}`);
  if (t.ageGroup) out.push(`age:${t.ageGroup}`);
  for (const c of SWIPE_CARDS) {
    const a = t.swipes[c.key];
    if (a === "A" || a === "B") out.push(`sw:${c.key}:${a}`);
  }
  t.likeFoods.forEach((f) => out.push(`like:${f}`));
  t.hobbies.forEach((h) => out.push(`hobby:${h}`));
  t.avoidFoods.forEach((f) => out.push(`avoid:${f}`));
  if (t.pet === "required") out.push("pet:required");
  if (t.transport) out.push(`move:${t.transport}`);
  if (t.waiting) out.push(`wait:${t.waiting}`);
  if (t.budget) out.push(`budget:${t.budget}`);
  if (t.ratingMode && t.ratingMode !== "any") out.push(`rating:${t.ratingMode}`);
  if (t.excludeFoodChains) out.push("nochain:food");
  (t.excludeKinds ?? []).forEach((k) => out.push(`exkind:${k}`));
  return out;
}

/** 칩 id → { emoji, label } (예전 취향 카드 id도 지원) */
export function chipOf(id: string): { emoji: string; label: string } | undefined {
  const legacy = TASTE_CARDS.find((t) => t.id === id);
  if (legacy) return legacy;
  const [kind, a, b] = id.split(":");
  switch (kind) {
    case "with": {
      const c = COMPANIONS.find((x) => x.id === a);
      if (a === "parents") return { emoji: "🏡", label: "가족과" };
      return c && { emoji: c.emoji, label: c.id === "etc" ? "직접 설정" : c.label };
    }
    case "age":
      return find(AGE_GROUPS, a);
    case "sw": {
      const c = SWIPE_CARDS.find((x) => x.key === a);
      const side = b === "A" ? c?.a : b === "B" ? c?.b : undefined;
      return side && { emoji: side.emoji, label: side.short };
    }
    case "like": {
      const f = find(LIKE_FOODS, a);
      return f && { emoji: f.emoji, label: f.label };
    }
    case "avoid": {
      const f = find(AVOID_FOODS, a);
      return f && { emoji: "🚫", label: `${f.label} 제외` };
    }
    case "hobby":
      return find(HOBBIES, a);
    case "pet":
      return a === "required" ? PET_OPTIONS[0] : undefined;
    case "move":
      return find(TRANSPORTS, a);
    case "wait":
      return find(WAITING_OPTIONS, a);
    case "budget":
      return find(BUDGETS, a);
    case "rating":
      return find(RATING_MODES, a);
    case "nochain":
      return a === "food" ? { emoji: "🏷️", label: "음식점 체인 제외" } : undefined;
    case "exkind": {
      const k = find(EXCLUDE_KINDS, a);
      return k && { emoji: "🚫", label: `${k.label} 제외` };
    }
  }
  return undefined;
}

export function chipLabels(chipIds: string[]): string[] {
  return chipIds.map((id) => chipOf(id)?.label).filter((x): x is string => !!x);
}

/** 동반자 이모지 (프로필 기본 이모지로 씀) */
export function companionEmoji(c?: Companion) {
  return COMPANIONS.find((x) => x.id === c)?.emoji;
}

export const labelOf = (list: Option[], id?: string) => (id ? list.find((o) => o.id === id)?.label : undefined);
