/**
 * 코스 구성 (2026-12-02): 식사·카페 횟수, 산책·취미 활동 넣을지, 직접 입력 요청.
 * 화면(기본값·최대값)과 서버(값 검사)가 함께 써요. 실제 칸 배치는 서버의 blueprint.ts.
 */
import type { CourseMix } from "./types";

export const MAX_CAFES = 3;
export const MIX_NOTE_MAX = 100;

/** 식사 시간대 (blueprint.ts의 MEAL_WINDOWS와 같아요) */
const WINDOWS = { breakfast: [7 * 60, 10 * 60], lunch: [11 * 60 + 30, 14 * 60 + 30], dinner: [17 * 60 + 30, 21 * 60] } as const;
const overlap = (s: number, e: number, [a, b]: readonly [number, number]) => Math.max(0, Math.min(e, b) - Math.max(s, a));

/** 이 시간대에 넣을 수 있는 최대 식사 수 (두 식사 시작 간격 3시간 30분 기준, 최대 3끼) */
export function maxMeals(start: number, end: number) {
  const span = Math.max(0, end - start);
  return Math.max(1, Math.min(3, 1 + Math.floor((span - 60) / 210)));
}

/** 이 시간대에 넣을 수 있는 최대 카페 수 (1시간당 대략 1곳, 최대 3곳) */
export function maxCafes(start: number, end: number) {
  return Math.max(1, Math.min(MAX_CAFES, Math.floor((end - start) / 120) + 1));
}

/** 시간대에 맞춘 기본 구성 (식사 시간대와 75분 이상 겹치면 1끼, 카페는 1곳·8시간 이상이면 2곳) */
export function defaultMix(start: number, end: number): CourseMix {
  const span = end - start;
  let meals = 0;
  if (overlap(start, end, WINDOWS.breakfast) >= 75 && start <= 8 * 60 + 30) meals++;
  if (overlap(start, end, WINDOWS.lunch) >= 75) meals++;
  if (overlap(start, end, WINDOWS.dinner) >= 75) meals++;
  meals = Math.min(meals, maxMeals(start, end));
  // 아주 짧은 일정은 식사가 있으면 카페는 빼요
  const cafes = span <= 90 && meals ? 0 : span >= 480 ? 2 : 1;
  return { meals, cafes: Math.min(cafes, maxCafes(start, end)), walk: true, hobby: true };
}

/** 시간대가 바뀌면 고른 횟수를 최대값 안으로 */
export function clampMix(mix: CourseMix, start: number, end: number): CourseMix {
  return { ...mix, meals: Math.min(mix.meals, maxMeals(start, end)), cafes: Math.min(mix.cafes, maxCafes(start, end)) };
}

/** 서버: 아무 값이나 받아서 올바른 구성으로 (없으면 undefined = 자동) */
export function cleanMix(v: unknown): CourseMix | undefined {
  if (!v || typeof v !== "object") return undefined;
  const b = v as Record<string, unknown>;
  const int = (x: unknown, max: number) => Math.max(0, Math.min(max, Math.round(Number(x) || 0)));
  const note = typeof b.note === "string" ? b.note.replace(/\s+/g, " ").trim().slice(0, MIX_NOTE_MAX) : "";
  return {
    meals: int(b.meals, 3),
    cafes: int(b.cafes, MAX_CAFES),
    walk: b.walk !== false,
    hobby: b.hobby !== false,
    ...(note ? { note } : {}),
  };
}

/** 화면 요약 한 줄: "식사 2 · 카페 1 · 산책 · 취미" */
export function mixSummary(m: CourseMix) {
  const parts = [m.meals ? `식사 ${m.meals}` : "", m.cafes ? `카페 ${m.cafes}` : "", m.walk ? "산책" : "", m.hobby ? "취미 활동" : ""].filter(Boolean);
  return parts.join(" · ") || "여유 시간 위주";
}
