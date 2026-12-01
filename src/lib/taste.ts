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

export type Companion = "solo" | "couple" | "friends" | "parents" | "pet" | "etc";

export const COMPANIONS: (Option<Companion> & { desc: string })[] = [
  { id: "solo", emoji: "🎧", label: "나 혼자", desc: "온전한 나만의 시간" },
  { id: "couple", emoji: "💘", label: "연인과", desc: "설레는 데이트" },
  { id: "friends", emoji: "🍻", label: "친구와", desc: "신나는 수다와 놀거리" },
  { id: "parents", emoji: "👨‍👩‍👧", label: "부모님과", desc: "편안하고 만족스러운 효도" },
  { id: "pet", emoji: "🐶", label: "반려견과", desc: "댕댕이와 함께하는 나들이" },
  { id: "etc", emoji: "✨", label: "기타 / 직접 설정", desc: "누구와 가는지 직접 적어요" },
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
  { id: "required", emoji: "🐶", label: "반려동물 동반 필수" },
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

/* ------------------------------ 저장 구조 ------------------------------ */

export interface TasteDetail {
  companion?: Companion;
  /** '기타 / 직접 설정'일 때 직접 적은 말 (예: 회사 동료) */
  companionNote?: string;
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
}

export type AvatarKind = "emoji" | "photo" | "ai";

/** Profile.tasteCards 에 실제로 들어가는 JSON */
export interface StoredTaste extends TasteDetail {
  v: 2;
  avatar?: { kind: AvatarKind; url?: string };
  /** AI 아바타 생성 횟수를 세는 키 (프로필마다 하나) */
  avatarKey?: string;
}

export const emptyTaste = (): TasteDetail => ({ swipes: {}, likeFoods: [], avoidFoods: [], hobbies: [] });

const ids = <T extends string>(list: Option<T>[]) => new Set<string>(list.map((o) => o.id));
const COMPANION_IDS = ids(COMPANIONS);
const LIKE_IDS = ids(LIKE_FOODS);
const AVOID_IDS = ids(AVOID_FOODS);
const HOBBY_IDS = ids(HOBBIES);
const PET_IDS = ids(PET_OPTIONS);
const TRANSPORT_IDS = ids(TRANSPORTS);
const WAITING_IDS = ids(WAITING_OPTIONS);
const BUDGET_IDS = ids(BUDGETS);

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
  const companion = one<Companion>(r.companion, COMPANION_IDS);
  const note = companion === "etc" && typeof r.companionNote === "string" ? r.companionNote.trim().slice(0, 20) : "";
  return {
    companion,
    companionNote: note || undefined,
    swipes,
    likeFoods: many(r.likeFoods, LIKE_IDS, MAX_LIKE_FOODS),
    avoidFoods: many(r.avoidFoods, AVOID_IDS),
    hobbies: many(r.hobbies, HOBBY_IDS),
    pet: one<PetOption>(r.pet, PET_IDS),
    transport: one<Transport>(r.transport, TRANSPORT_IDS),
    waiting: one<Waiting>(r.waiting, WAITING_IDS),
    budget: one<Budget>(r.budget, BUDGET_IDS),
  };
}

/** 예전 취향 카드(id 배열) → 새 구조로 최대한 옮기기 */
export function fromLegacyCards(cards: string[]): TasteDetail {
  const t = emptyTaste();
  const has = (id: string) => cards.includes(id);
  if (has("pet")) {
    t.companion = "pet";
    t.pet = "required";
  } else if (has("parents")) t.companion = "parents";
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
  const avatar =
    av && (av.kind === "photo" || av.kind === "ai") && typeof av.url === "string" ? { kind: av.kind, url: av.url } : undefined;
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
  if (t.companion) out.push(`with:${t.companion}`);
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
      return c && { emoji: c.emoji, label: c.id === "etc" ? "직접 설정" : c.label };
    }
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
