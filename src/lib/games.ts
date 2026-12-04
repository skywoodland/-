/**
 * 결정장애 해결 미니 게임 (직장인 점심 [🎲 오늘 뭐 먹지?])
 *  - 점심 뽑기 기계(capsule) · 메뉴 돌림판(wheel) · 싫은 것부터 빼기(swipe) · 사다리 타기(ladder)
 * 화면·서버가 같이 쓰는 정의와 계산만 둬요 (서버 전용 코드는 없음).
 */
import type { OfficeCategory } from "@/lib/office";

export type GameId = "capsule" | "wheel" | "swipe" | "ladder";

export const GAMES: { id: GameId; emoji: string; title: string; desc: string }[] = [
  { id: "capsule", emoji: "🎰", title: "점심 뽑기 기계", desc: "근처 실제 식당이 든 공 중 하나가 굴러 나와요" },
  { id: "wheel", emoji: "🎡", title: "메뉴 돌림판", desc: "음식 종류나 직접 넣은 메뉴로 돌려요" },
  { id: "swipe", emoji: "🃏", title: "싫은 것부터 빼기", desc: "32장 중 16장만 남기고 월드컵으로 결승까지" },
  { id: "ladder", emoji: "🔀", title: "사다리 타기", desc: "누가 고르고 누가 커피 살지 사다리로" },
];

export const gameOf = (id: string) => GAMES.find((g) => g.id === id);

/* ---------- 근처 식당 (GET /api/games/lunch) ---------- */

export interface GamePlace {
  /** 카카오 장소 id */
  id: string;
  name: string;
  /** 짧은 분류 (예: 국밥) */
  category: string;
  officeCategory: OfficeCategory;
  x: number;
  y: number;
  /** 기준 위치에서 거리(m) */
  distance: number;
  /** 카카오맵 장소 페이지 */
  url: string;
  /** 직장인 점심 추천 글 수 (OfficePlace.postCount) */
  recs: number;
}

/** 다시 뽑기는 3번까지 (처음 뽑기 + 3번) */
export const CAPSULE_REDRAWS = 3;

/** 공 무게: 기본 1 + 직장인 추천 1개당 1.5 (최대 4개까지 반영) */
export const ballWeight = (p: Pick<GamePlace, "recs">) => 1 + Math.min(4, p.recs) * 1.5;

/** 무게대로 하나 고르기 */
export function pickWeighted<T>(list: T[], weight: (t: T) => number, rnd = Math.random): T | undefined {
  const total = list.reduce((s, t) => s + Math.max(0, weight(t)), 0);
  if (!list.length || total <= 0) return list[0];
  let r = rnd() * total;
  for (const t of list) {
    r -= Math.max(0, weight(t));
    if (r <= 0) return t;
  }
  return list[list.length - 1];
}

export function shuffle<T>(list: T[], rnd = Math.random): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 한국 시간 기준 오늘 (YYYY-MM-DD) */
export function todayKst(now = Date.now()) {
  return new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
}

/** 카카오맵 길찾기 (도보) */
export const kakaoWalkLink = (p: Pick<GamePlace, "name" | "x" | "y">) =>
  `https://map.kakao.com/link/to/${encodeURIComponent(p.name)},${p.y},${p.x}`;

/* ---------- 메뉴 카드 (싫은 것부터 빼기) ---------- */

/** 제외 음식(취향 프로필 avoidFoods)과 같은 id */
type Avoid = "seafood" | "raw" | "spicy" | "herb" | "offal" | "meat" | "dairy" | "greasy";

export interface MenuCard {
  id: string;
  label: string;
  emoji: string;
  group: "한식" | "일식" | "중식" | "양식" | "아시안" | "분식" | "간편";
  /** 근처 가게를 찾을 카카오 검색어 */
  query: string;
  avoid?: Avoid[];
}

export const MENU_CARDS: MenuCard[] = [
  { id: "kimchi-jjigae", label: "김치찌개", emoji: "🍲", group: "한식", query: "김치찌개", avoid: ["spicy", "meat"] },
  { id: "doenjang", label: "된장찌개", emoji: "🥘", group: "한식", query: "된장찌개" },
  { id: "jeyuk", label: "제육볶음", emoji: "🌶️", group: "한식", query: "제육볶음", avoid: ["spicy", "meat"] },
  { id: "gukbap", label: "국밥", emoji: "🍜", group: "한식", query: "국밥", avoid: ["meat", "offal"] },
  { id: "bibimbap", label: "비빔밥", emoji: "🥗", group: "한식", query: "비빔밥" },
  { id: "naengmyeon", label: "냉면", emoji: "🍜", group: "한식", query: "냉면" },
  { id: "kalguksu", label: "칼국수", emoji: "🍜", group: "한식", query: "칼국수" },
  { id: "samgyetang", label: "삼계탕", emoji: "🐔", group: "한식", query: "삼계탕", avoid: ["meat"] },
  { id: "galbitang", label: "갈비탕", emoji: "🍖", group: "한식", query: "갈비탕", avoid: ["meat"] },
  { id: "sundubu", label: "순두부찌개", emoji: "🍲", group: "한식", query: "순두부찌개", avoid: ["spicy"] },
  { id: "bossam", label: "보쌈", emoji: "🥬", group: "한식", query: "보쌈", avoid: ["meat"] },
  { id: "dakgalbi", label: "닭갈비", emoji: "🍗", group: "한식", query: "닭갈비", avoid: ["spicy", "meat"] },
  { id: "budae", label: "부대찌개", emoji: "🥘", group: "한식", query: "부대찌개", avoid: ["spicy", "meat"] },
  { id: "bulgogi", label: "불고기", emoji: "🥩", group: "한식", query: "불고기", avoid: ["meat"] },
  { id: "ssambap", label: "쌈밥", emoji: "🥬", group: "한식", query: "쌈밥" },
  { id: "gamjatang", label: "감자탕", emoji: "🍖", group: "한식", query: "감자탕", avoid: ["spicy", "meat"] },
  { id: "sujebi", label: "수제비", emoji: "🥣", group: "한식", query: "수제비" },
  { id: "jjukkumi", label: "쭈꾸미볶음", emoji: "🐙", group: "한식", query: "쭈꾸미", avoid: ["spicy", "seafood"] },
  { id: "sushi", label: "초밥", emoji: "🍣", group: "일식", query: "초밥", avoid: ["seafood", "raw"] },
  { id: "ramen", label: "라멘", emoji: "🍜", group: "일식", query: "라멘", avoid: ["meat", "greasy"] },
  { id: "donkatsu", label: "돈까스", emoji: "🍛", group: "일식", query: "돈까스", avoid: ["meat", "greasy"] },
  { id: "udon", label: "우동", emoji: "🍥", group: "일식", query: "우동" },
  { id: "gyudon", label: "규동·덮밥", emoji: "🍚", group: "일식", query: "덮밥", avoid: ["meat"] },
  { id: "soba", label: "소바", emoji: "🥢", group: "일식", query: "소바" },
  { id: "shabu", label: "샤브샤브", emoji: "🫕", group: "일식", query: "샤브샤브", avoid: ["meat"] },
  { id: "jjajang", label: "짜장면", emoji: "🍝", group: "중식", query: "짜장면", avoid: ["greasy"] },
  { id: "jjamppong", label: "짬뽕", emoji: "🌶️", group: "중식", query: "짬뽕", avoid: ["spicy", "seafood"] },
  { id: "tangsuyuk", label: "탕수육", emoji: "🍖", group: "중식", query: "탕수육", avoid: ["meat", "greasy"] },
  { id: "malatang", label: "마라탕", emoji: "🌶️", group: "중식", query: "마라탕", avoid: ["spicy", "herb"] },
  { id: "fried-rice", label: "볶음밥", emoji: "🍛", group: "중식", query: "볶음밥" },
  { id: "pasta", label: "파스타", emoji: "🍝", group: "양식", query: "파스타", avoid: ["dairy"] },
  { id: "pizza", label: "피자", emoji: "🍕", group: "양식", query: "피자", avoid: ["dairy", "greasy"] },
  { id: "burger", label: "수제버거", emoji: "🍔", group: "양식", query: "수제버거", avoid: ["meat", "greasy"] },
  { id: "risotto", label: "리조또", emoji: "🥘", group: "양식", query: "리조또", avoid: ["dairy"] },
  { id: "steak", label: "스테이크", emoji: "🥩", group: "양식", query: "스테이크", avoid: ["meat"] },
  { id: "hamburg", label: "함박스테이크", emoji: "🍳", group: "양식", query: "함박스테이크", avoid: ["meat"] },
  { id: "omurice", label: "오므라이스", emoji: "🍳", group: "양식", query: "오므라이스" },
  { id: "pho", label: "쌀국수", emoji: "🍜", group: "아시안", query: "쌀국수", avoid: ["herb"] },
  { id: "padthai", label: "팟타이", emoji: "🍤", group: "아시안", query: "팟타이", avoid: ["herb", "seafood"] },
  { id: "curry", label: "카레", emoji: "🍛", group: "아시안", query: "카레", avoid: ["herb"] },
  { id: "bunja", label: "분짜", emoji: "🥢", group: "아시안", query: "분짜", avoid: ["herb", "meat"] },
  { id: "tteokbokki", label: "떡볶이", emoji: "🌶️", group: "분식", query: "떡볶이", avoid: ["spicy"] },
  { id: "gimbap", label: "김밥", emoji: "🍙", group: "분식", query: "김밥" },
  { id: "ramyeon", label: "라면", emoji: "🍜", group: "분식", query: "라면 분식", avoid: ["spicy"] },
  { id: "poke", label: "포케", emoji: "🥗", group: "간편", query: "포케", avoid: ["raw", "seafood"] },
  { id: "salad", label: "샐러드", emoji: "🥗", group: "간편", query: "샐러드" },
  { id: "sandwich", label: "샌드위치", emoji: "🥪", group: "간편", query: "샌드위치" },
];

/** 한 판에 32장, 그중 16장만 남겨 16강부터 월드컵 */
export const SWIPE_DECK = 32;
export const SWIPE_KEEP = 16;

/** 32장 뽑기: 제외 음식에 걸리는 메뉴를 먼저 빼고, 모자라면 걸리는 것도 채워요. 같은 갈래가 몰리지 않게 섞어요 */
export function buildDeck(avoid: string[] = [], rnd = Math.random): MenuCard[] {
  const hit = (m: MenuCard) => (m.avoid ?? []).some((a) => avoid.includes(a));
  const ok = shuffle(MENU_CARDS.filter((m) => !hit(m)), rnd);
  const rest = shuffle(MENU_CARDS.filter(hit), rnd);
  return shuffle([...ok, ...rest].slice(0, SWIPE_DECK), rnd);
}

/** 월드컵 라운드 이름 (남은 카드 수 기준) */
export const roundName = (n: number) => (n <= 2 ? "결승" : `${n}강`);

/** 갈래별 카드 배경 (종이 톤) */
export const GROUP_HUE: Record<MenuCard["group"], number> = { 한식: 18, 일식: 200, 중식: 8, 양식: 38, 아시안: 140, 분식: 340, 간편: 95 };

/* ---------- 메뉴 돌림판 ---------- */

export interface WheelItem {
  label: string;
  emoji?: string;
}

export const WHEEL_DEFAULTS: WheelItem[] = [
  { label: "한식", emoji: "🍚" },
  { label: "일식", emoji: "🍣" },
  { label: "중식", emoji: "🥟" },
  { label: "양식", emoji: "🍝" },
  { label: "아시안", emoji: "🍜" },
  { label: "분식", emoji: "🍙" },
  { label: "샐러드", emoji: "🥗" },
  { label: "국밥", emoji: "🍲" },
];
export const WHEEL_MIN = 2;
export const WHEEL_MAX = 12;
export const WHEEL_LABEL_MAX = 12;

/** 돌림판 칸 이름 → 근처 가게 검색어 (음식 종류면 '○○ 음식점'처럼 넓게) */
export function wheelQuery(label: string) {
  const map: Record<string, string> = { 한식: "한식", 일식: "일식", 중식: "중식", 양식: "양식", 아시안: "아시아음식", 분식: "분식" };
  return map[label] ?? label;
}

/* ---------- 사다리 타기 ---------- */

export const LADDER_MIN = 2;
export const LADDER_MAX = 6;
export const LADDER_LEVELS = 9;
export const LADDER_NAME_MAX = 8;
export const LADDER_RESULT_MAX = 12;

export const LADDER_RESULT_DEFAULTS = ["메뉴 고르기", "커피 사기", "자리 맡기", "통과", "통과", "통과"];

/**
 * 가로줄 만들기: rungs[level][col] = col과 col+1 사이에 가로줄이 있는지.
 * 같은 높이에서 이웃한 가로줄은 붙지 않게, 이웃한 세로줄 사이마다 적어도 1개는 있게 해요.
 */
export function buildLadder(cols: number, levels = LADDER_LEVELS, rnd = Math.random): boolean[][] {
  const rungs = Array.from({ length: levels }, () => Array<boolean>(Math.max(0, cols - 1)).fill(false));
  for (let l = 0; l < levels; l++) {
    for (let c = 0; c < cols - 1; c++) {
      if (c > 0 && rungs[l][c - 1]) continue;
      rungs[l][c] = rnd() < 0.42;
    }
  }
  for (let c = 0; c < cols - 1; c++) {
    if (rungs.some((row) => row[c])) continue;
    // 비어 있는 사이: 양옆과 안 겹치는 높이에 하나 넣어요
    const free = rungs.map((row, l) => (!row[c - 1] && !row[c + 1] ? l : -1)).filter((l) => l >= 0);
    const l = free.length ? free[Math.floor(rnd() * free.length)] : Math.floor(rnd() * levels);
    rungs[l][c] = true;
    if (rungs[l][c - 1]) rungs[l][c - 1] = false;
    if (rungs[l][c + 1]) rungs[l][c + 1] = false;
  }
  return rungs;
}

/** start 세로줄에서 내려가면 도착하는 세로줄 + 지나는 길 (level -1 = 맨 위, levels = 맨 아래) */
export function traceLadder(rungs: boolean[][], start: number): { end: number; steps: { level: number; from: number; to: number }[] } {
  let col = start;
  const steps: { level: number; from: number; to: number }[] = [];
  rungs.forEach((row, level) => {
    if (row[col]) {
      steps.push({ level, from: col, to: col + 1 });
      col += 1;
    } else if (col > 0 && row[col - 1]) {
      steps.push({ level, from: col, to: col - 1 });
      col -= 1;
    }
  });
  return { end: col, steps };
}
