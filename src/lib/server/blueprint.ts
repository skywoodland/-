/**
 * 코스 뼈대(Blueprint): 시작~종료 시각으로 '현실적인' 식사·카페·놀거리·술집 칸을 먼저 정해요. 서버 전용, 순수 함수.
 * - 식사: 실제 식사 시간대(아침 07:00~10:00 · 점심 11:30~14:30 · 저녁 17:30~21:00)와 75분 이상 겹칠 때만 1끼 (하루 종일도 최대 3끼)
 * - 카페: 기본 1곳, 8시간 이상일 때만 최대 2곳, 연달아 두지 않음
 * - 총 장소 수 상한 (최대 7곳). 남는 자리는 놀거리, 긴 일정은 오래 머무는 메인 활동으로
 * AI는 이 칸을 채우고, 서버 가드레일(engine.ts)은 AI가 어겨도 이 상한을 강제해요.
 */
import type { SlotType } from "@/lib/itinerary";
import type { TasteDetail } from "@/lib/taste";
import type { CourseMix } from "@/lib/types";
import { activityKind, hasKids, isSeniorAge, noDrinks, type ActivityKind, type QueryPlan } from "./tasteRules";

export type MealKind = "breakfast" | "brunch" | "lunch" | "dinner";

export interface BlueprintSlot {
  type: SlotType;
  meal?: MealKind;
  /** 놀거리 성격 (any = 상관없음) */
  activity?: ActivityKind | "any";
  /** 이 칸을 시작하면 좋은 시각(분) */
  at: number;
}

export interface Caps {
  meal: number;
  cafe: number;
  bar: number;
  /** 총 장소 수 (필수 장소 포함) */
  total: number;
  /** 총 장소 수 최소 (이보다 줄이지 않아요) */
  minTotal: number;
}

export interface Blueprint {
  start: number;
  end: number;
  slots: BlueprintSlot[];
  caps: Caps;
  /** 사용자가 고른 코스 구성 (있으면 식사·카페 수를 그대로 지키고, 놀거리를 끈 칸은 여유 시간으로) */
  mix?: CourseMix;
}

/* ------------------------------ 시간 규칙 ------------------------------ */

export const MEAL_WINDOWS: Record<"breakfast" | "lunch" | "dinner", [number, number]> = {
  breakfast: [7 * 60, 10 * 60],
  lunch: [11 * 60 + 30, 14 * 60 + 30],
  dinner: [17 * 60 + 30, 21 * 60],
};
/** 식사를 '시작'해도 자연스러운 시각 (07:00~14:00, 17:00~20:30). 점심 15:30, 저녁 16:00 같은 배치는 막아요 */
export const MEAL_START_OK: [number, number][] = [
  [7 * 60, 14 * 60],
  [17 * 60, 20 * 60 + 30],
];
export const mealStartOk = (t: number) => MEAL_START_OK.some(([a, b]) => t >= a && t <= b);

/** 카테고리별 머무는 시간 범위(분) */
export const STAY_RANGES = {
  breakfast: [40, 70],
  meal: [60, 100],
  cafe: [50, 90],
  bar: [60, 120],
  light: [30, 60],
  walk: [40, 90],
  anchor: [90, 180],
  fixed: [30, 180],
} as const satisfies Record<string, readonly [number, number]>;

/** 이 장소에 머무는 시간 범위 (시작 시각이 10시 전인 식사는 아침으로 짧게) */
export function stayRange(
  p: { slotType?: SlotType; name: string; category?: string; categoryName?: string },
  startMin: number,
  fixed = false,
): readonly [number, number] {
  const base = baseStayRange(p, startMin);
  // 필수 장소도 그 종류의 범위를 따르되, 직접 넣은 곳이니 조금 더 오래 머물 수 있게 (지하철 출구에 2시간 같은 일은 없게)
  if (fixed) return [Math.min(base[0], 30), base[1] + 30] as const;
  return base;
}

function baseStayRange(
  p: { slotType?: SlotType; name: string; category?: string; categoryName?: string },
  startMin: number,
): readonly [number, number] {
  switch (p.slotType) {
    case "MEAL":
      return startMin < 10 * 60 ? STAY_RANGES.breakfast : STAY_RANGES.meal;
    case "CAFE":
      return STAY_RANGES.cafe;
    case "BAR":
      return STAY_RANGES.bar;
    default:
      return STAY_RANGES[activityKind({ name: p.name, categoryName: p.categoryName ?? p.category ?? "" })];
  }
}

/* ------------------------------ 상한표 ------------------------------ */

interface Row {
  maxSpan: number;
  total: [number, number];
  meal: number;
  cafe: number;
  bar: number;
}
/** 일정 길이별 상한 (분) */
const ROWS: Row[] = [
  { maxSpan: 180, total: [2, 3], meal: 1, cafe: 1, bar: 0 },
  { maxSpan: 300, total: [3, 4], meal: 1, cafe: 1, bar: 1 },
  { maxSpan: 480, total: [4, 5], meal: 2, cafe: 1, bar: 1 },
  { maxSpan: 660, total: [5, 6], meal: 2, cafe: 2, bar: 1 },
  { maxSpan: Infinity, total: [6, 7], meal: 3, cafe: 2, bar: 1 },
];
export const MAX_TOTAL_STOPS = 7;

const overlap = (s: number, e: number, [a, b]: [number, number]) => Math.max(0, Math.min(e, b) - Math.max(s, a));

/** 이 일정에 들어갈 식사들 (종류 + 시작하면 좋은 시각) */
export function mealsFor(start: number, end: number, cap = 3): { meal: MealKind; at: number }[] {
  const out: { meal: MealKind; at: number }[] = [];
  const W = MEAL_WINDOWS;
  const fits = (w: [number, number]) => overlap(start, end, w) >= 75;
  const place = (pref: number, w: [number, number], dur: number) =>
    Math.max(w[0], Math.min(Math.max(start, pref), w[1] - 45, end - dur));
  const breakfast = fits(W.breakfast) && start <= 8 * 60 + 30;
  const lunch = fits(W.lunch);
  if (breakfast) out.push({ meal: "breakfast", at: place(7 * 60 + 30, W.breakfast, 50) });
  if (lunch) {
    // 9시~10시 반 사이에 시작해서 아침을 건너뛰면 늦은 아침 겸 점심(브런치)
    const brunch = !breakfast && start > 8 * 60 + 30 && start <= 10 * 60 + 30;
    // 10시 이후 시작이면 바로 브런치, 더 이르면 한 곳 들른 뒤 10시 반쯤
    const brunchAt = start >= 10 * 60 ? start : Math.max(start + 90, 10 * 60 + 30);
    out.push({ meal: brunch ? "brunch" : "lunch", at: brunch ? brunchAt : place(12 * 60, W.lunch, 70) });
  }
  if (fits(W.dinner)) out.push({ meal: "dinner", at: place(18 * 60, W.dinner, 80) });
  // 상한을 넘으면 아침부터 빼요
  while (out.length > cap) out.shift();
  return out;
}

/** 술집 칸을 둘지: 술 허용 + (마무리 술 한잔, 또는 상관없음이면서 21시 이후까지) + 20시 이후까지 */
export function wantsBar(t: TasteDetail | undefined, end: number) {
  if (noDrinks(t) || end < 20 * 60) return false;
  if (t?.swipes.finish === "A") return true;
  return t?.swipes.finish !== "B" && end >= 21 * 60;
}

/**
 * 사용자가 정한 식사 횟수만큼 식사 칸 (식사 시간대 기준 → 모자라면 시간대와 조금이라도 겹치는 곳 → 그래도 모자라면 다른 식사와 가장 먼 시각)
 */
export function pickMeals(start: number, end: number, n: number): { meal: MealKind; at: number }[] {
  if (n <= 0) return [];
  const out = mealsFor(start, end, 3);
  while (out.length > n) out.shift();
  const kindAt = (t: number): MealKind => (t < 10 * 60 ? "breakfast" : t < 11 * 60 ? "brunch" : t < 16 * 60 ? "lunch" : "dinner");
  const has = (m: MealKind) => out.some((o) => o.meal === m || (m === "lunch" && o.meal === "brunch"));
  const latest = Math.max(start, end - 60);
  for (const m of ["lunch", "dinner", "breakfast"] as const) {
    if (out.length >= n) break;
    const w = MEAL_WINDOWS[m];
    if (has(m) || overlap(start, end, w) <= 0) continue;
    out.push({ meal: m, at: Math.min(latest, Math.max(start, w[0])) });
  }
  for (let guard = 0; out.length < n && guard < 3; guard++) {
    let best = start;
    let bestD = -1;
    for (let t = start; t <= latest; t += 30) {
      const d = out.length ? Math.min(...out.map((o) => Math.abs(o.at - t))) : Infinity;
      if (d > bestD) {
        best = t;
        bestD = d;
      }
    }
    out.push({ meal: kindAt(best), at: best });
  }
  return out.sort((a, b) => a.at - b.at);
}

/* ------------------------------ 뼈대 만들기 ------------------------------ */

/**
 * @param fixedCount 필수 장소 수 (총 장소 수에 포함, 그래도 AI가 고를 자리는 최소 1곳)
 */
export function buildBlueprint(start: number, end: number, t?: TasteDetail, fixedCount = 0, mix?: CourseMix): Blueprint {
  const span = Math.max(60, end - start);
  const row = ROWS.find((r) => span <= r.maxSpan)!;
  const slow = t?.swipes.pace === "B" || isSeniorAge(t) || hasKids(t);
  const busy = t?.swipes.pace === "A";
  let total = busy ? Math.min(MAX_TOTAL_STOPS, row.total[1] + (span > 300 ? 1 : 0)) : slow ? row.total[0] : row.total[1];
  total = Math.max(total, Math.min(MAX_TOTAL_STOPS + 2, fixedCount + 1));

  const meals = mix ? pickMeals(start, end, mix.meals) : mealsFor(start, end, row.meal);
  const bar = row.bar > 0 && wantsBar(t, end) ? 1 : 0;
  const allowAct = !mix || mix.walk || mix.hobby;
  let cafes: number;
  let acts: number;
  if (mix) {
    // 사용자가 고른 횟수 그대로. 놀거리는 남는 칸만큼 (껐으면 0 → 남는 시간은 여유 시간)
    cafes = mix.cafes;
    total = Math.max(total, meals.length + bar + cafes);
    acts = allowAct ? Math.max(0, total - meals.length - bar - cafes) : 0;
    // 1~2시간짜리 짧은 일정은 놀거리를 한두 칸까지만
    if (span <= 120) acts = Math.min(acts, meals.length + cafes ? 1 : 2);
  } else {
    // 식사·술집이 칸을 다 먹지 않게 (최소 1칸은 카페·놀거리)
    while (meals.length + bar >= total && meals.length > 1) meals.shift();
    const free = total - meals.length - bar;
    // 카페: 기본 1곳, 8시간 이상 + 놀거리가 3칸 이상 남을 때만 2곳
    cafes = free >= 1 ? 1 : 0;
    if (row.cafe >= 2 && span >= 480 && free - 2 >= 3) cafes = 2;
    // 짧은 일정에서 식사가 있으면 카페 1 + 놀거리 1이 되게, 식사가 없으면 카페 1 + 놀거리
    acts = free - cafes;
    if (acts < 0) {
      acts = 0;
      cafes = free;
    }
  }

  // 고정 칸(식사·술집) 사이의 빈 구간에 카페·놀거리를 나눠 넣어요
  type Fixed = { at: number; dur: number; slot: BlueprintSlot };
  const fixedSlots: Fixed[] = meals.map((m) => ({
    at: m.at,
    dur: m.meal === "breakfast" ? 55 : 80,
    slot: { type: "MEAL", meal: m.meal, at: m.at },
  }));
  if (bar) {
    const dinner = fixedSlots.find((f) => f.slot.meal === "dinner");
    const at = Math.max(19 * 60 + 30, dinner ? dinner.at + dinner.dur + 15 : 0, end - 120);
    fixedSlots.push({ at: Math.min(at, end - 60), dur: 90, slot: { type: "BAR", at: Math.min(at, end - 60) } });
  }
  fixedSlots.sort((a, b) => a.at - b.at);

  // 구간: [start, 첫 고정], [고정 끝, 다음 고정], …, [마지막 고정 끝, end]
  const segs: { from: number; to: number; n: number; afterMeal?: MealKind }[] = [];
  let cursor = start;
  let prevMeal: MealKind | undefined;
  for (const f of fixedSlots) {
    segs.push({ from: cursor, to: f.at, n: 0, afterMeal: prevMeal });
    cursor = f.at + f.dur;
    prevMeal = f.slot.meal;
  }
  // 술집이 마지막이면 그 뒤 구간은 없어요
  if (!bar) segs.push({ from: cursor, to: end, n: 0, afterMeal: prevMeal });
  let placed = 0;
  const want = cafes + acts;
  while (placed < want) {
    // 한 칸당 시간이 가장 넉넉한 구간에 넣어요 (한 칸에 최소 50분)
    let best = -1;
    let bestPer = 0;
    segs.forEach((s, i) => {
      const per = (s.to - s.from) / (s.n + 1);
      if (per >= 50 && per > bestPer) {
        best = i;
        bestPer = per;
      }
    });
    // 짧은 일정(1~2시간)은 한 칸 40분까지 허용
    if (best < 0 && span <= 120) {
      segs.forEach((s, i) => {
        const per = (s.to - s.from) / (s.n + 1);
        if (per >= 40 && per > bestPer) {
          best = i;
          bestPer = per;
        }
      });
    }
    if (best < 0) break;
    segs[best].n++;
    placed++;
  }
  // 넣지 못한 칸은 버려요 (놀거리부터 → 그다음 카페)
  let dropped = want - placed;
  while (dropped > 0 && acts > 0) {
    acts--;
    dropped--;
  }
  while (dropped > 0 && cafes > 0) {
    cafes--;
    dropped--;
  }

  // 카페 자리 (구간 번호 → 그 구간 안 위치)
  // 첫 카페: 점심(브런치) 바로 뒤 → 아침 뒤 → 가장 긴 구간의 맨 앞 (식사 → 카페)
  // 두 번째 카페: 오후(13시 이후) 구간의 뒤쪽에만 (첫 카페와 붙지 않게, 오전에 카페 두 번 금지). 자리가 없으면 놀거리로
  const cafeAt = new Map<number, number>();
  let secondInSame: number | undefined;
  const prefer = (m: MealKind) => segs.findIndex((s, i) => s.n > 0 && s.afterMeal === m && !cafeAt.has(i));
  for (let c = 0; c < cafes; c++) {
    if (c === 0) {
      let i = prefer("lunch");
      if (i < 0) i = prefer("brunch");
      if (i < 0) i = prefer("breakfast");
      if (i < 0) {
        i = segs
          .map((s, k) => ({ s, k }))
          .filter(({ s }) => s.n > 0 && !(s.afterMeal === "dinner" && s.from >= 20 * 60))
          .sort((a, b) => b.s.to - b.s.from - (a.s.to - a.s.from))[0]?.k ?? -1;
      }
      if (i >= 0) cafeAt.set(i, 0);
      continue;
    }
    // 같은 구간에 3칸 이상이면 그 구간 마지막 칸, 아니면 다른 오후 구간의 맨 앞
    const same = [...cafeAt.keys()].find((i) => segs[i].n >= 3 && segs[i].to > 13 * 60);
    if (same !== undefined) {
      secondInSame = same;
      continue;
    }
    const other = segs.findIndex((s, i) => s.n > 0 && !cafeAt.has(i) && s.from >= 13 * 60 && s.from < 20 * 60);
    if (other >= 0) cafeAt.set(other, 0);
  }

  const slots: BlueprintSlot[] = [...fixedSlots.map((f) => f.slot)];
  segs.forEach((s, i) => {
    if (!s.n) return;
    const per = (s.to - s.from) / s.n;
    for (let k = 0; k < s.n; k++) {
      const at = Math.round(s.from + per * k);
      if ((k === 0 && cafeAt.get(i) === 0) || (secondInSame === i && k === s.n - 1)) {
        slots.push({ type: "CAFE", at });
        continue;
      }
      let activity: BlueprintSlot["activity"] =
        at < 9 * 60 || at >= 20 * 60 ? "walk" : per >= 120 ? "anchor" : span >= 480 && per >= 100 ? "anchor" : "any";
      // 산책만 / 취미만 골랐으면 그 성격으로
      if (mix && mix.walk && !mix.hobby) activity = "walk";
      if (mix && mix.hobby && !mix.walk && activity === "walk") activity = "any";
      slots.push({ type: "ACTIVITY", activity, at });
    }
  });
  slots.sort((a, b) => a.at - b.at);
  if (mix) {
    // 고른 카페 수에 못 미치면 놀거리 칸을 카페로 (카페끼리 붙지 않는 칸부터), 놀거리를 껐으면 남은 놀거리 칸은 지워요
    const isCafe = (i: number) => slots[i]?.type === "CAFE";
    for (let guard = 0; guard < 6 && slots.filter((s) => s.type === "CAFE").length < cafes; guard++) {
      const open = slots.map((s, i) => ({ s, i })).filter(({ s }) => s.type === "ACTIVITY");
      if (!open.length) break;
      const pick = open.find(({ i }) => !isCafe(i - 1) && !isCafe(i + 1)) ?? open[0];
      slots[pick.i] = { type: "CAFE", at: pick.s.at };
    }
    if (!allowAct) for (let i = slots.length - 1; i >= 0; i--) if (slots[i].type === "ACTIVITY") slots.splice(i, 1);
  }

  const caps: Caps = {
    meal: Math.max(meals.length, 0),
    cafe: mix ? mix.cafes : Math.max(1, slots.filter((s) => s.type === "CAFE").length),
    bar,
    total: Math.max(slots.length, Math.min(MAX_TOTAL_STOPS + 2, fixedCount + 1)),
    minTotal: Math.min(row.total[0], slots.length),
  };
  // 식사 칸이 0이어도 필수 장소로 넣은 식당은 지켜요 (engine에서 fixed는 세되 바꾸지 않음)
  return { start, end, slots, caps, ...(mix ? { mix } : {}) };
}

/** 뼈대 → 카카오 검색 계획 (분류별 후보 목표 수: 일정이 길수록 놀거리 비중을 크게) */
export function queryPlanOf(bp: Blueprint): QueryPlan {
  const n = (type: SlotType) => bp.slots.filter((s) => s.type === type).length;
  const meals = n("MEAL");
  const span = bp.end - bp.start;
  const totalTarget = span > 480 ? 36 : 30;
  const mix = bp.mix;
  const food = meals ? Math.max(6, meals * 4) : mix ? 0 : 2;
  const cafe = mix && !mix.cafes ? 0 : Math.max(4, n("CAFE") * 3);
  const bar = bp.caps.bar ? 4 : 0;
  const play = mix && !mix.walk && !mix.hobby ? 0 : Math.max(8, totalTarget - food - cafe - bar);
  return {
    start: bp.start,
    end: bp.end,
    meals,
    breakfast: bp.slots.some((s) => s.meal === "breakfast" || s.meal === "brunch"),
    bar: bp.caps.bar > 0,
    targets: { food, cafe, play, bar },
    anchorNeeded: (span >= 480 || bp.slots.some((s) => s.activity === "anchor")) && (!mix || mix.hobby),
    ...(mix ? { walk: mix.walk, hobby: mix.hobby } : {}),
  };
}

const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const MEAL_TEXT: Record<MealKind, string> = { breakfast: "아침(가볍게)", brunch: "브런치", lunch: "점심", dinner: "저녁" };
const ACT_TEXT: Record<string, string> = {
  anchor: "오래 머무는 메인 활동(전시·공방·영화·스파·방탈출 등)",
  walk: "산책·공원·야경",
  light: "가볍게 둘러보기",
  any: "놀거리",
};

/** 칸 하나 설명 "12:00 무렵 · MEAL 점심" */
export function slotText(s: BlueprintSlot) {
  const what =
    s.type === "MEAL" ? `MEAL ${MEAL_TEXT[s.meal ?? "lunch"]}`
    : s.type === "CAFE" ? "CAFE"
    : s.type === "BAR" ? "BAR (마지막)"
    : `ACTIVITY ${ACT_TEXT[s.activity ?? "any"]}`;
  return `${hhmm(s.at)} 무렵 · ${what}`;
}

/** 프롬프트에 넣을 뼈대 설명 */
export function blueprintText(bp: Blueprint) {
  return bp.slots.map((s, i) => `${i + 1}. ${slotText(s)}`).join("\n");
}
