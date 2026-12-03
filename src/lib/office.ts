/**
 * 직장인 점심 커뮤니티 공용 정의 (화면·서버 같이 써요)
 * - 등록할 수 있는 곳: 식당·카페만 (술집은 점심 목적이라 빼요)
 * - 칩은 글자가 아니라 키로 저장해요 (문구를 바꿔도 집계가 깨지지 않게)
 */

export type OfficeKind = "restaurant" | "cafe";

export interface OfficeChip {
  key: string;
  emoji: string;
  label: string;
}
export interface OfficeChipGroup {
  title: string;
  chips: OfficeChip[];
}

/** 칩은 글 하나에 최대 5개 */
export const MAX_OFFICE_TAGS = 5;
/** 소개글 (예전 '한줄 꿀팁' 칸을 넓혀 써요) */
export const OFFICE_TIP_MAX = 300;
export const OFFICE_PHOTO_MAX = 5;

export const OFFICE_CHIPS: Record<OfficeKind, OfficeChipGroup[]> = {
  restaurant: [
    {
      title: "맛·메뉴",
      chips: [
        { key: "tasty", emoji: "😋", label: "음식이 맛있어요" },
        { key: "generous", emoji: "🍚", label: "양이 많아요" },
        { key: "variety", emoji: "🥗", label: "메뉴가 다양해요" },
        { key: "hangover", emoji: "🍲", label: "해장하기 좋아요" },
      ],
    },
    {
      title: "속도·대기",
      chips: [
        { key: "fast", emoji: "⚡", label: "빨리 나와요" },
        { key: "nowait", emoji: "⏱️", label: "웨이팅 없어요" },
        { key: "early", emoji: "🕐", label: "12시 전에 가야 해요" },
      ],
    },
    {
      title: "가격",
      chips: [
        { key: "under10k", emoji: "💰", label: "만원 이하" },
        { key: "value", emoji: "👍", label: "가성비 좋아요" },
        { key: "mealcard", emoji: "💳", label: "식권·법인카드 돼요" },
      ],
    },
    {
      title: "자리·상황",
      chips: [
        { key: "solo", emoji: "🙋", label: "혼밥하기 좋아요" },
        { key: "group", emoji: "👥", label: "단체·회식 가능" },
        { key: "quiet", emoji: "🤫", label: "조용해요" },
        { key: "reserve", emoji: "📞", label: "예약 돼요" },
      ],
    },
  ],
  cafe: [
    {
      title: "맛",
      chips: [
        { key: "coffee", emoji: "☕", label: "커피가 맛있어요" },
        { key: "dessert", emoji: "🍰", label: "디저트가 맛있어요" },
      ],
    },
    {
      title: "속도·가격",
      chips: [
        { key: "fast", emoji: "⚡", label: "빨리 나와요" },
        { key: "cheap", emoji: "💰", label: "저렴해요" },
        { key: "takeout", emoji: "🧾", label: "테이크아웃 할인" },
      ],
    },
    {
      title: "자리·용도",
      chips: [
        { key: "work", emoji: "💻", label: "일하기 좋아요" },
        { key: "meeting", emoji: "🗣️", label: "미팅하기 좋아요" },
        { key: "spacious", emoji: "🪑", label: "자리가 넓어요" },
        { key: "outlet", emoji: "🔌", label: "콘센트 많아요" },
        { key: "quiet", emoji: "🤫", label: "조용해요" },
      ],
    },
  ],
};

const CHIP_INDEX: Record<OfficeKind, Map<string, OfficeChip>> = {
  restaurant: new Map(OFFICE_CHIPS.restaurant.flatMap((g) => g.chips).map((c) => [c.key, c])),
  cafe: new Map(OFFICE_CHIPS.cafe.flatMap((g) => g.chips).map((c) => [c.key, c])),
};

export function chipOfOffice(kind: OfficeKind, key: string): OfficeChip | undefined {
  return CHIP_INDEX[kind].get(key);
}

/** 알 수 없는 키·중복을 빼고 최대 5개 */
export function cleanOfficeTags(kind: OfficeKind, tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const out: string[] = [];
  for (const t of tags) {
    if (typeof t === "string" && CHIP_INDEX[kind].has(t) && !out.includes(t)) out.push(t);
    if (out.length >= MAX_OFFICE_TAGS) break;
  }
  return out;
}

/** 피드 위 빠른 필터로 보여 줄 칩 */
export const QUICK_FILTERS: Record<OfficeKind | "all", string[]> = {
  all: ["fast", "under10k", "solo", "nowait", "work"],
  restaurant: ["fast", "under10k", "solo", "nowait", "value", "group"],
  cafe: ["work", "cheap", "takeout", "meeting", "quiet"],
};

/** 아무 종류에서나 칩 찾기 (빠른 필터 '전체'용) */
export function anyChip(key: string): OfficeChip | undefined {
  return CHIP_INDEX.restaurant.get(key) ?? CHIP_INDEX.cafe.get(key);
}

/* ---------- 분류 ---------- */

export const OFFICE_CATEGORIES = ["한식", "일식", "중식", "양식", "아시안", "분식·간편", "카페", "기타"] as const;
export type OfficeCategory = (typeof OFFICE_CATEGORIES)[number];

export const CATEGORY_EMOJI: Record<OfficeCategory, string> = {
  한식: "🍚",
  일식: "🍣",
  중식: "🥟",
  양식: "🍝",
  아시안: "🍜",
  "분식·간편": "🍙",
  카페: "☕",
  기타: "🍴",
};

/** 카카오 분류로 식당인지 카페인지 (술집·그 밖의 장소는 null) */
export function officeKindOf(groupCode: string, categoryName: string): OfficeKind | null {
  if (/술집|호프|요리주점|포장마차|와인바|칵테일바|이자카야/.test(categoryName)) return null;
  if (groupCode === "CE7" || /^음식점 > (카페|간식 > (제과|디저트|아이스크림|떡))/.test(categoryName)) return "cafe";
  if (groupCode === "FD6" || categoryName.startsWith("음식점")) return "restaurant";
  return null;
}

/** "음식점 > 한식 > 국밥" → 한식 */
export function officeCategoryOf(kind: OfficeKind, categoryName: string): OfficeCategory {
  if (kind === "cafe") return "카페";
  const second = categoryName.split(">")[1]?.trim() ?? "";
  if (second === "한식") return "한식";
  if (second === "일식") return "일식";
  if (second === "중식") return "중식";
  if (second === "양식") return "양식";
  if (second === "아시아음식") return "아시안";
  if (/분식|패스트푸드|도시락|간식|샌드위치|햄버거/.test(second)) return "분식·간편";
  return "기타";
}

/* ---------- 거리 ---------- */

export const OFFICE_RADII = [500, 1000, 2000] as const;
export type OfficeRadius = (typeof OFFICE_RADII)[number];
export const DEFAULT_OFFICE_RADIUS: OfficeRadius = 1000;

export function radiusLabel(m: number) {
  return m < 1000 ? `${m}m` : `${m / 1000}km`;
}

/** 걸어서 몇 분 (분당 70m, 직선거리라 1.3배) */
export function walkMinutes(m: number) {
  return Math.max(1, Math.round((m * 1.3) / 70));
}

export const OFFICE_REPORT_REASONS = ["광고·홍보", "가게와 상관없는 글", "욕설·비방", "개인정보 노출", "기타"] as const;

/** 모아보기에 보여 줄 최소 추천 수 (한 사람 의견에 휘둘리지 않게) */
export const MIN_PLACE_POSTS = 2;

/* ---------- 화면에 주고받는 모양 ---------- */

export interface OfficeCenter {
  /** "workplace" 내 직장 · "here" 내 위치 · "area" 고른 동네 */
  source: "workplace" | "here" | "area";
  name: string;
  x: number;
  y: number;
}

export interface WorkplaceDto {
  placeName: string;
  companyName: string;
  showCompany: boolean;
  areaName: string;
  x: number;
  y: number;
}

/* ---------- 글 꾸미기 (OfficePost.meta) ---------- */

export const OFFICE_TITLE_MAX = 40;
export const MAX_OFFICE_HASHTAGS = 5;
export const MAX_OFFICE_MENUS = 3;
export const OFFICE_MENU_NAME_MAX = 20;
export const OFFICE_COMMENT_MAX = 300;

/** 이럴 때 추천 (여러 개) */
export const OFFICE_SITUATIONS = [
  { id: "solo", emoji: "🙋", label: "혼밥" },
  { id: "team", emoji: "👥", label: "팀 점심" },
  { id: "guest", emoji: "🤝", label: "손님 접대" },
  { id: "quick", emoji: "⚡", label: "빠른 점심" },
  { id: "treat", emoji: "🎉", label: "기분 내는 날" },
  { id: "after", emoji: "☕", label: "점심 후 카페" },
] as const;
export type OfficeSituation = (typeof OFFICE_SITUATIONS)[number]["id"];

export interface OfficeMenu {
  name: string;
  /** 원 (없으면 가격 모름) */
  price?: number;
}

export interface OfficeMeta {
  title?: string;
  /** 1~5 */
  rating?: number;
  menus?: OfficeMenu[];
  hashtags?: string[];
  situations?: OfficeSituation[];
}

const oneLine = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** "#점심 맛집!" → "점심맛집" (한글·영어·숫자·_ 만, 15자) */
export function cleanOfficeHashtag(v: string) {
  return v.replace(/^#+/, "").replace(/[^0-9A-Za-z가-힣ㄱ-ㅎㅏ-ㅣ_]/g, "").slice(0, 15);
}

/** 화면·서버 공용: 알 수 없는 값·범위 밖은 빼요. 비어 있으면 {} */
export function cleanOfficeMeta(raw: unknown): OfficeMeta {
  const b = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: OfficeMeta = {};
  const title = oneLine(b.title, OFFICE_TITLE_MAX);
  if (title) out.title = title;
  const rating = Math.round(Number(b.rating));
  if (rating >= 1 && rating <= 5) out.rating = rating;
  if (Array.isArray(b.menus)) {
    const menus: OfficeMenu[] = [];
    for (const m of b.menus) {
      const o = m && typeof m === "object" ? (m as Record<string, unknown>) : {};
      const name = oneLine(o.name, OFFICE_MENU_NAME_MAX);
      if (!name) continue;
      const price = Math.round(Number(o.price));
      menus.push(price > 0 && price <= 1_000_000 ? { name, price } : { name });
      if (menus.length >= MAX_OFFICE_MENUS) break;
    }
    if (menus.length) out.menus = menus;
  }
  if (Array.isArray(b.hashtags)) {
    const tags = [...new Set(b.hashtags.filter((t): t is string => typeof t === "string").map(cleanOfficeHashtag).filter(Boolean))].slice(0, MAX_OFFICE_HASHTAGS);
    if (tags.length) out.hashtags = tags;
  }
  if (Array.isArray(b.situations)) {
    const ids = OFFICE_SITUATIONS.map((s) => s.id as string);
    const sits = [...new Set(b.situations.filter((s): s is OfficeSituation => typeof s === "string" && ids.includes(s)))];
    if (sits.length) out.situations = sits;
  }
  return out;
}

/** 제목을 비워 두면 칩으로 만들어요: "빨리 나와요 · 진국밥" */
export function autoOfficeTitle(kind: OfficeKind, tags: string[], placeName: string) {
  const c = tags.map((t) => chipOfOffice(kind, t)).find(Boolean);
  return c ? `${c.label} · ${placeName}` : placeName;
}

export function priceText(won: number) {
  return `${won.toLocaleString("ko-KR")}원`;
}

export interface OfficeCommentDto {
  id: string;
  nickname: string;
  label: string;
  text: string;
  createdAt: string;
  mine: boolean;
}

export interface OfficePostDto {
  id: string;
  /** 보여 줄 제목 (직접 쓴 제목, 없으면 칩으로 만든 제목) */
  title: string;
  /** 꾸미기 원본 (글쓰기 고치기에서 씀) */
  meta: OfficeMeta;
  comments: number;
  saves: number;
  savedByMe: boolean;
  place: { id: string; name: string; kind: OfficeKind; category: OfficeCategory; address: string; x: number; y: number };
  tags: string[];
  tip: string | null;
  photos: string[];
  likes: number;
  likedByMe: boolean;
  mine: boolean;
  author: { nickname: string; label: string };
  /** 운영팀이 고른 글 ('맘대로 에디터', src/lib/officialOffice.ts) */
  official?: boolean;
  createdAt: string;
  /** 기준 위치에서 거리(m) */
  distance?: number;
}

export interface OfficePlaceDto {
  id: string;
  name: string;
  kind: OfficeKind;
  category: OfficeCategory;
  address: string;
  x: number;
  y: number;
  postCount: number;
  likeCount: number;
  /** 많이 받은 칩 순 [키, 수] */
  topTags: [string, number][];
  summary: string | null;
  distance?: number;
}

/** 글쓴이 표시: 회사 이름 공개면 "○○전자 · 판교역 근처", 아니면 "판교역 근처 직장인" */
export function authorLabel(w: { showCompany: boolean; companyName: string; areaName: string } | null | undefined) {
  if (!w) return "직장인";
  return w.showCompany && w.companyName ? `${w.companyName} · ${w.areaName} 근처` : `${w.areaName} 근처 직장인`;
}

export function timeAgo(iso: string, now = Date.now()) {
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 60) return "방금";
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}일 전`;
  const d = new Date(iso);
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
}
