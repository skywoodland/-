/**
 * 코스 하드 가드레일: AI가 규칙을 어겨도 서버가 '말이 되는' 코스로 고쳐요. 서버 전용, 네트워크 없음(테스트 가능).
 * - enforceCategoryQuotas: 식사·카페·술집 상한, 카페 연속 금지, 술집은 마지막, 총 장소 수 상한
 * - enforceMealFamilies: 점심·저녁 같은 계열 금지
 * - enforceMealSpacing: 식사 연속 금지·간격 3시간 30분
 * - enforceHopLimit: 구간 최대 거리
 * - enforceMealWindows / enforceTimeOfDay: 식사 시각, 시간대와 장소 성격
 * - fitSchedule: 종류별 최소·최대 체류 시간 안에서만 시간을 맞추고, 남는 시간은 여유 시간·시작/끝 조정으로
 * 모든 교체 후보는 이미 제외 규칙(gateReason)을 통과한 pool 에서만 골라요.
 */
import type { EditorStop, Place } from "@/lib/types";
import { haversineMeters, slotTypeOf, type MoveContext, type SlotType } from "@/lib/itinerary";
import { stopStartTimes } from "@/lib/utils";
import type { AiSummary } from "./ai";
import type { KakaoPlace } from "./kakao";
import { toPlace } from "./toPlace";
import { activityKind, foodFamily, isLateCafe, isMuseum, type ActivityKind } from "./tasteRules";
import { DINNER_START, LUNCH_START, mealStartOk, mealsFor, stayRange, type Blueprint, type Caps } from "./blueprint";

export interface GuardContext {
  /** 아직 코스에 안 들어간 후보 (제외 규칙 통과) */
  pool: KakaoPlace[];
  /** 코스에 들어간(또는 이미 써 버린) 카카오 id */
  used: Set<string>;
  ctx?: MoveContext;
  maxHop: number;
  summaryOf: (k: KakaoPlace) => AiSummary | undefined;
  /** 카카오 id → 원본 (계열 판정용 전체 카테고리) */
  byId: Map<string, KakaoPlace>;
  /** 사용자가 식사 횟수를 직접 정했어요 → 식사 시각이 어중간해도 다른 종류로 바꾸지 않고, 간격 기준도 2시간 30분으로 */
  keepMeals?: boolean;
  /**
   * 후보 점수 0~1 (2026-12-03, score.ts). 교체 후보를 고를 때 거리 다음 기준: 점수 0.1 차이 ≈ 60m.
   * 음수(폐업·휴업으로 알려진 곳)는 다른 곳이 없을 때만. 없으면 예전처럼 거리만
   */
  preference?: (k: KakaoPlace) => number;
}

/** 점수 1점 차이를 몇 m 거리 차이로 볼지 */
const PREFERENCE_METERS = 600;

export const placeOf = (s: EditorStop) => s.options[s.selected ?? 0] ?? s.options[0];
export const slotAt = (stops: EditorStop[], i: number): SlotType | undefined => (stops[i] ? slotTypeOf(placeOf(stops[i])) : undefined);
const xy = (p?: Place) => (p && p.x && p.y ? { x: p.x, y: p.y } : undefined);

/** 장소의 원본 카카오 데이터 (없으면 화면 정보로) */
function rawOf(g: GuardContext, s: EditorStop) {
  const p = placeOf(s);
  return g.byId.get(s.key) ?? { name: p.name, categoryName: p.category };
}
export const familyOf = (g: GuardContext, s: EditorStop) => foodFamily(rawOf(g, s));
export const actKindOf = (g: GuardContext, s: EditorStop): ActivityKind => activityKind(rawOf(g, s));

/** 남은 후보 중 원하는 종류이면서 앞뒤 장소와 가장 가까운 곳 (허용 거리를 넘는 곳은 뒤로) */
export function pickReplacement(
  g: GuardContext,
  want: SlotType[],
  prev: Place | undefined,
  next: Place | undefined,
  filter?: (k: KakaoPlace) => boolean,
): KakaoPlace | undefined {
  let best: { k: KakaoPlace; score: number } | undefined;
  for (const k of g.pool) {
    if (g.used.has(k.id) || !want.includes(k.slot) || (filter && !filter(k))) continue;
    let score = 0;
    for (const n of [xy(prev), xy(next)]) {
      if (!n) continue;
      const d = haversineMeters(n, k);
      score += d + (d > g.maxHop ? 100000 : 0);
    }
    score += want.indexOf(k.slot) * 300;
    if (g.preference) {
      const pref = g.preference(k);
      score += pref < 0 ? 1_000_000 : (0.5 - pref) * PREFERENCE_METERS;
    }
    if (!best || score < best.score) best = { k, score };
  }
  return best?.k;
}

const DEFAULT_STAY: Record<SlotType, number> = { MEAL: 80, CAFE: 70, ACTIVITY: 90, BAR: 90 };

/** 후보 하나로 새 장소 칸 만들기 (예비안은 나중에 백그라운드로) */
export function newStop(g: GuardContext, k: KakaoPlace, base?: EditorStop): EditorStop {
  g.used.add(k.id);
  const place = toPlace(k, g.summaryOf(k), base ? placeOf(base).bestTime : undefined);
  return {
    key: k.id,
    options: [place],
    selected: 0,
    duration: DEFAULT_STAY[k.slot],
    altsPending: true,
    travel: g.ctx,
  };
}

/** i번째 칸을 want 종류의 가까운 후보로 바꿔요. 후보가 없으면 false */
function replaceAt(g: GuardContext, stops: EditorStop[], i: number, want: SlotType[], filter?: (k: KakaoPlace) => boolean) {
  const rep = pickReplacement(g, want, stops[i - 1] && placeOf(stops[i - 1]), stops[i + 1] && placeOf(stops[i + 1]), filter);
  if (!rep) return false;
  stops[i] = newStop(g, rep, stops[i]);
  return true;
}

/** 바꿀 후보가 없을 때 빼도 흐름이 안 깨지는지 (식사·카페가 붙지 않게) */
function canRemove(stops: EditorStop[], i: number) {
  if (stops[i].fixed || stops.filter((s) => !s.fixed).length <= 2) return false;
  const a = slotAt(stops, i - 1);
  const b = slotAt(stops, i + 1);
  return !(a && a === b && (a === "MEAL" || a === "CAFE"));
}

/* ------------------------------ 종류별 상한 ------------------------------ */

export function enforceCategoryQuotas(stops: EditorStop[], caps: Caps, startMin: number, g: GuardContext) {
  let fixes = 0;
  const count = (t: SlotType) => stops.filter((_, i) => slotAt(stops, i) === t).length;
  const notAround = (i: number, t: SlotType) => slotAt(stops, i - 1) !== t && slotAt(stops, i + 1) !== t;

  // 다른 종류로 바꾸거나(놀거리 우선), 안 되면 빼요
  const demote = (i: number) => {
    // 카페가 아직 모자라면 카페부터 (식당이 넘쳐서 빼는 자리를 카페로 채워요)
    const want: SlotType[] = count("CAFE") < caps.cafe && notAround(i, "CAFE") ? ["CAFE", "ACTIVITY"] : ["ACTIVITY"];
    if (replaceAt(g, stops, i, want)) return true;
    if (canRemove(stops, i)) {
      stops.splice(i, 1);
      return true;
    }
    return false;
  };

  for (let guard = 0; guard < 12; guard++) {
    const times = stopStartTimes(startMin, stops);
    let target = -1;
    // 1) 식사 상한: 어중간한 시각 → 다른 식사와 붙은 곳 → 뒤쪽 순으로
    if (count("MEAL") > caps.meal) {
      const meals = stops.map((_, i) => i).filter((i) => slotAt(stops, i) === "MEAL" && !stops[i].fixed);
      target =
        meals.find((i) => !mealStartOk(times[i])) ??
        meals.find((i) => slotAt(stops, i - 1) === "MEAL" || slotAt(stops, i + 1) === "MEAL") ??
        meals[meals.length - 1] ?? -1;
    }
    // 2) 카페 상한 / 카페 연속
    if (target < 0) {
      const cafes = stops.map((_, i) => i).filter((i) => slotAt(stops, i) === "CAFE" && !stops[i].fixed);
      if (count("CAFE") > caps.cafe) target = cafes[cafes.length - 1] ?? -1;
      else target = cafes.find((i) => slotAt(stops, i - 1) === "CAFE") ?? -1;
    }
    // 3) 술집 상한
    if (target < 0 && count("BAR") > caps.bar) {
      const bars = stops.map((_, i) => i).filter((i) => slotAt(stops, i) === "BAR" && !stops[i].fixed);
      target = bars[0] ?? -1;
    }
    if (target >= 0) {
      if (!demote(target)) break;
      fixes++;
      continue;
    }
    // 4) 술집은 마지막에
    const barIdx = stops.findIndex((s, i) => slotAt(stops, i) === "BAR" && !s.fixed && i < stops.length - 1);
    if (barIdx >= 0) {
      const [bar] = stops.splice(barIdx, 1);
      stops.push(bar);
      fixes++;
      continue;
    }
    // 5) 총 장소 수 상한: 가벼운 놀거리 → 두 번째 카페 → 메인이 아닌 놀거리 순으로 빼요
    if (stops.length > caps.total) {
      const order = (i: number) => {
        const t = slotAt(stops, i);
        if (t === "ACTIVITY") return { light: 0, walk: 1, anchor: 3 }[actKindOf(g, stops[i])];
        if (t === "CAFE") return count("CAFE") > 1 ? 2 : 4;
        return 9;
      };
      const victim = stops
        .map((_, i) => i)
        .filter((i) => order(i) < 9 && canRemove(stops, i))
        .sort((a, b) => order(a) - order(b))[0];
      if (victim === undefined) break;
      stops.splice(victim, 1);
      fixes++;
      continue;
    }
    break;
  }
  return fixes;
}

/* ------------------------------ 고른 횟수 채우기 ------------------------------ */

/**
 * 사용자가 식사·카페 횟수를 정했는데 AI가 덜 넣었으면, 뼈대의 그 칸 시각 근처에 후보를 넣어요.
 * 같은 종류(식사·카페)끼리 붙지 않는 자리에만, 전체 상한(caps.total)을 넘지 않게.
 */
export function enforceMixMinimums(stops: EditorStop[], bp: Blueprint, startMin: number, g: GuardContext) {
  if (!bp.mix) return 0;
  let fixes = 0;
  for (const type of ["MEAL", "CAFE"] as const) {
    const want = bp.slots.filter((s) => s.type === type);
    for (let guard = 0; guard < 3; guard++) {
      const have = stops.filter((_, i) => slotAt(stops, i) === type).length;
      if (have >= want.length) break;
      const slot = want[have] ?? want[want.length - 1];
      const times = stopStartTimes(startMin, stops);
      // 그 칸 시각에 가장 가까운 자리 (앞뒤가 같은 종류면 건너뛰기)
      const spots = Array.from({ length: stops.length + 1 }, (_, i) => i)
        .filter((i) => slotAt(stops, i - 1) !== type && slotAt(stops, i) !== type)
        .sort((a, b) => Math.abs((times[a] ?? Infinity) - slot.at) - Math.abs((times[b] ?? Infinity) - slot.at));
      // 놀거리 칸이 있으면 바꾸고, 자리가 남으면 끼워 넣어요
      const actIdx = stops
        .map((_, i) => i)
        .filter((i) => !stops[i].fixed && slotAt(stops, i) === "ACTIVITY" && slotAt(stops, i - 1) !== type && slotAt(stops, i + 1) !== type)
        .sort((a, b) => Math.abs(times[a] - slot.at) - Math.abs(times[b] - slot.at))[0];
      if (actIdx !== undefined && stops.length >= bp.caps.total) {
        if (replaceAt(g, stops, actIdx, [type])) {
          fixes++;
          continue;
        }
      }
      const at = spots[0];
      if (at === undefined) break;
      const rep = pickReplacement(g, [type], stops[at - 1] && placeOf(stops[at - 1]), stops[at] && placeOf(stops[at]));
      if (!rep) break;
      stops.splice(at, 0, newStop(g, rep));
      fixes++;
    }
  }
  return fixes;
}

/* ------------------------------ 점심·저녁 같은 계열 금지 ------------------------------ */

export function enforceMealFamilies(stops: EditorStop[], g: GuardContext) {
  let fixes = 0;
  const seen = new Map<string, number>();
  for (let i = 0; i < stops.length; i++) {
    if (slotAt(stops, i) !== "MEAL") continue;
    const fam = familyOf(g, stops[i]);
    if (fam === "기타") continue;
    if (!seen.has(fam)) {
      seen.set(fam, i);
      continue;
    }
    // 뒤쪽(필수 장소가 아니면)을 다른 계열 식당으로
    const other = seen.get(fam)!;
    const victim = !stops[i].fixed ? i : !stops[other].fixed ? other : -1;
    if (victim < 0) continue;
    const taken = new Set(
      stops.filter((s, k) => k !== victim && slotAt(stops, k) === "MEAL").map((s) => familyOf(g, s)),
    );
    if (replaceAt(g, stops, victim, ["MEAL"], (k) => !taken.has(foodFamily(k)))) {
      fixes++;
      seen.set(familyOf(g, stops[victim]), victim);
    }
  }
  return fixes;
}

/* ------------------------------ 식사 간격 ------------------------------ */

/** 식사와 다음 식사 사이 최소 간격 (시작 시각 기준 3시간 30분) */
export const MEAL_GAP_MIN = 210;

/** '밥 → 밥' 차단: 식사가 연속이거나 시작 간격이 3시간 30분보다 짧으면 필수 장소가 아닌 쪽을 카페·놀거리로 */
export function enforceMealSpacing(stops: EditorStop[], startMin: number, g: GuardContext) {
  let fixes = 0;
  const minGap = g.keepMeals ? 150 : MEAL_GAP_MIN;
  for (let guard = 0; guard < 8; guard++) {
    const times = stopStartTimes(startMin, stops);
    let bad = -1;
    let other = -1;
    let lastMeal = -1;
    for (let i = 0; i < stops.length; i++) {
      if (slotAt(stops, i) !== "MEAL") continue;
      if (lastMeal >= 0 && (i === lastMeal + 1 || times[i] - times[lastMeal] < minGap)) {
        bad = i;
        other = lastMeal;
        break;
      }
      lastMeal = i;
    }
    if (bad < 0) break;
    const victim = !stops[bad].fixed ? bad : !stops[other].fixed ? other : -1;
    if (victim < 0) break;
    const around = [slotAt(stops, victim - 1), slotAt(stops, victim + 1)];
    let want = (["ACTIVITY", "CAFE"] as SlotType[]).filter((x) => !around.includes(x));
    if (!want.length) want = ["ACTIVITY"];
    if (replaceAt(g, stops, victim, want)) fixes++;
    else if (canRemove(stops, victim)) {
      stops.splice(victim, 1);
      fixes++;
    } else break;
  }
  return fixes;
}

/* ------------------------------ 동선 거리 ------------------------------ */

/** 앞(첫 장소면 뒤) 장소와 허용 거리보다 먼 추천 장소를 같은 종류의 가까운 후보로 (계열·제외 규칙 유지) */
export function enforceHopLimit(stops: EditorStop[], g: GuardContext) {
  let fixes = 0;
  for (let i = 0; i < stops.length; i++) {
    const s = stops[i];
    if (s.fixed || stops.length < 2) continue;
    const prev = i > 0 ? placeOf(stops[i - 1]) : undefined;
    const next = i + 1 < stops.length ? placeOf(stops[i + 1]) : undefined;
    const me = placeOf(s);
    const ref = xy(prev ?? next);
    const mine = xy(me);
    if (!ref || !mine || haversineMeters(ref, mine) <= g.maxHop) continue;
    const slot = slotTypeOf(me);
    // 식사는 다른 식사와 계열이 겹치지 않게, 놀거리는 같은 성격(오래·산책·가볍게)으로
    const otherFams = new Set(stops.filter((x, k) => k !== i && slotAt(stops, k) === "MEAL").map((x) => familyOf(g, x)));
    const kind = slot === "ACTIVITY" ? actKindOf(g, s) : undefined;
    const filter = (k: KakaoPlace) =>
      haversineMeters(ref, k) <= g.maxHop &&
      (slot !== "MEAL" || !otherFams.has(foodFamily(k)) || foodFamily(k) === "기타") &&
      (!kind || activityKind(k) === kind);
    const rep =
      pickReplacement(g, [slot], prev, next, filter) ??
      pickReplacement(g, [slot], prev, next, (k) => haversineMeters(ref, k) <= g.maxHop);
    if (!rep) continue;
    const ns = newStop(g, rep, s);
    ns.options[0].waitMinutes = me.waitMinutes;
    stops[i] = { ...s, key: ns.key, options: ns.options };
    fixes++;
  }
  return fixes;
}

/* ------------------------------ 시각 규칙 ------------------------------ */

const ceil10 = (n: number) => Math.ceil(n / 10) * 10;

/**
 * 식사 시작 시각이 식사 시간대(점심 11:30~14:00, 저녁 17:00~19:00)를 벗어나면:
 * 조금 이르면 앞에 여유 시간 → 늦은 점심·저녁이면 앞 장소와 순서 바꾸기 → 안 되면 다른 종류로 바꾸기
 * (필수 장소·사용자가 식사 횟수를 직접 정한 코스는 다른 종류로 바꾸지 않아요)
 */
export function enforceMealWindows(stops: EditorStop[], startMin: number, g: GuardContext) {
  let fixes = 0;
  const keep = new Set<EditorStop>();
  for (let guard = 0; guard < 10; guard++) {
    const times = stopStartTimes(startMin, stops);
    const i = stops.findIndex((s, k) => slotAt(stops, k) === "MEAL" && !mealStartOk(times[k]) && !keep.has(s));
    if (i < 0) break;
    const t = times[i];
    const nextOk = t < LUNCH_START[0] ? LUNCH_START[0] : t > LUNCH_START[1] && t < DINNER_START[0] ? DINNER_START[0] : undefined;
    // 1) 조금 이르면 기다렸다가 (최대 60분)
    if (nextOk && nextOk - t <= 60 && i > 0) {
      stops[i].gapBefore = (stops[i].gapBefore ?? 0) + ceil10(nextOk - t);
      fixes++;
      continue;
    }
    // 2) 늦은 점심(14시 이후)·늦은 저녁(19시 이후)이면 앞 장소와 순서를 바꿔 당겨요
    const late = (t > LUNCH_START[1] && t < DINNER_START[0]) || t > DINNER_START[1];
    if (late && i > 0 && !stops[i - 1].fixed && slotAt(stops, i - 1) !== "MEAL" && slotAt(stops, i - 2) !== "MEAL") {
      const before = stops.slice();
      [stops[i - 1], stops[i]] = [stops[i], stops[i - 1]];
      const t2 = stopStartTimes(startMin, stops)[i - 1];
      if (mealStartOk(t2)) {
        fixes++;
        continue;
      }
      stops.splice(0, stops.length, ...before);
    }
    // 필수 장소·직접 정한 식사 횟수는 그 시각 그대로 두고 다음 식사를 봐요
    if (stops[i].fixed || g.keepMeals) {
      keep.add(stops[i]);
      continue;
    }
    // 3) 다른 종류로 (식사 시간이 아닌데 억지로 넣은 식사)
    const around = [slotAt(stops, i - 1), slotAt(stops, i + 1)];
    const want = (["ACTIVITY", "CAFE"] as SlotType[]).filter((x) => x === "ACTIVITY" || !around.includes(x));
    if (replaceAt(g, stops, i, want)) fixes++;
    else if (canRemove(stops, i)) {
      stops.splice(i, 1);
      fixes++;
    } else break;
  }
  return fixes;
}

/** 시간대와 장소 성격: 술집은 18시 이후, 미술관·박물관은 17시 전 시작, 카페는 21시 전(24시 카페 제외) */
export function enforceTimeOfDay(stops: EditorStop[], startMin: number, g: GuardContext) {
  let fixes = 0;
  for (let guard = 0; guard < 8; guard++) {
    const times = stopStartTimes(startMin, stops);
    let changed = false;
    for (let i = 0; i < stops.length && !changed; i++) {
      const s = stops[i];
      if (s.fixed) continue;
      const t = times[i];
      const slot = slotAt(stops, i);
      const raw = rawOf(g, s);
      if (slot === "BAR" && t < 18 * 60) {
        if (i < stops.length - 1) {
          stops.splice(i, 1);
          stops.push(s);
        } else if (!replaceAt(g, stops, i, ["ACTIVITY"], (k) => !isMuseum(k))) {
          if (!canRemove(stops, i)) continue;
          stops.splice(i, 1);
        }
        changed = true;
      } else if (slot === "ACTIVITY" && isMuseum(raw) && t >= 17 * 60) {
        if (replaceAt(g, stops, i, ["ACTIVITY"], (k) => !isMuseum(k))) changed = true;
      } else if (slot === "CAFE" && t >= 21 * 60 && !isLateCafe(raw)) {
        if (replaceAt(g, stops, i, ["ACTIVITY"], (k) => activityKind(k) === "walk") || replaceAt(g, stops, i, ["ACTIVITY"], (k) => !isMuseum(k))) {
          changed = true;
        }
      }
    }
    if (!changed) break;
    fixes++;
  }
  return fixes;
}

/* ------------------------------ 시간 맞추기 ------------------------------ */

const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
/** 구간마다 넣을 수 있는 여유 시간 최대(분). 식사 직전은 자리 기다리기로 60분까지 */
export const MAX_GAP = 30;
const MAX_GAP_BEFORE_MEAL = 60;
/** fitSchedule이 넣은 여유 시간 (다시 맞출 때 걷어 내려고 기억해요) */
const FIT_GAP = new WeakMap<EditorStop, number>();

/** 식사 칸마다 '이 시각쯤 시작하면 좋은' 목표 시각 (뼈대와 같은 식사 시간대 기준, 순서를 지키며 가장 가까운 것) */
function mealTargets(stops: EditorStop[], naive: number[], startMin: number, endMin: number, mealAt?: number[]): Map<number, number> {
  // 기본 점심·저녁 목표 + 사용자가 직접 정한 식사 시각(점심·저녁 시간대 밖일 수 있어요). AI가 놓은 순서에 가장 가까운 것을 써요
  const targets = [...new Set([...mealsFor(startMin, endMin, 3).map((m) => m.at), ...(mealAt ?? [])])].sort((a, b) => a - b);
  const out = new Map<number, number>();
  let from = 0;
  stops.forEach((_, i) => {
    if (slotAt(stops, i) !== "MEAL" || from >= targets.length) return;
    // 남은 식사 수만큼 목표를 남겨 두면서 가장 가까운 목표
    const mealsLeft = stops.slice(i).filter((__, k) => slotAt(stops, i + k) === "MEAL").length;
    let best = from;
    for (let k = from; k <= targets.length - Math.min(mealsLeft, targets.length - from); k++) {
      if (Math.abs(targets[k] - naive[i]) < Math.abs(targets[best] - naive[i])) best = k;
    }
    out.set(i, targets[best]);
    from = best + 1;
  });
  return out;
}

/**
 * 일정 시간 맞추기 (10분 단위). 식사는 식사 시간대 목표 시각에 맞춰 '고정점'으로 두고, 그 사이 구간마다 따로 맞춰요.
 * - 장소마다 종류별 최소·최대 체류 시간을 지켜요 (카페 3시간, 식사 20분 같은 억지 조정 금지)
 * - 시간이 남으면 장소 사이 여유 시간(최대 30분, 식사 직전 60분)을 넣고, 첫 구간에서 더 남으면 시작을 늦추고, 마지막 구간에서 남으면 일찍 끝내요
 * - 시간이 모자라면 식사를 조금 늦추고(식사 시간대 안에서), 그래도 안 되면 가벼운 장소부터 빼요
 */
export function fitSchedule(
  stops: EditorStop[],
  startMin: number,
  endMin: number,
  /** mealAt: 사용자가 식사 횟수를 직접 정했을 때 뼈대의 식사 시각 (점심·저녁 시간대 밖일 수 있어요) */
  opts: { maxGap?: number; mealAt?: number[] } = {},
): { startMin: number; endMin: number; notices: string[] } {
  const notices: string[] = [];
  // 놀거리를 끈 코스는 남는 시간을 장소 사이 여유 시간으로 넉넉히 (최대 3시간)
  const maxGap = Math.max(MAX_GAP, opts.maxGap ?? MAX_GAP);
  if (!stops.length) return { startMin, endMin, notices };
  const origStart = startMin;
  // 예전에 시간 맞추기로 넣은 여유 시간은 걷어 내고 다시 계산
  for (const s of stops) {
    const added = FIT_GAP.get(s) ?? 0;
    if (added) {
      s.gapBefore = Math.max(0, (s.gapBefore ?? 0) - added) || undefined;
      FIT_GAP.delete(s);
    }
  }
  const addGap = (i: number, n: number) => {
    stops[i].gapBefore = (stops[i].gapBefore ?? 0) + n;
    FIT_GAP.set(stops[i], (FIT_GAP.get(stops[i]) ?? 0) + n);
  };
  const rangeAt = (i: number, t: number) => {
    const p = placeOf(stops[i]);
    return stayRange({ slotType: slotTypeOf(p), name: p.name, category: p.category }, t, !!stops[i].fixed);
  };

  /** 가벼운 장소부터 하나 빼기 (lo~hi 구간 안에서) */
  const dropOne = (lo: number, hi: number) => {
    const order = (i: number) => {
      const p = placeOf(stops[i]);
      const slot = slotTypeOf(p);
      if (slot === "ACTIVITY") return { light: 0, walk: 1, anchor: 3 }[activityKind({ name: p.name, categoryName: p.category })];
      return slot === "CAFE" ? 2 : 9;
    };
    const victim = Array.from({ length: hi - lo }, (_, k) => lo + k)
      .filter((i) => order(i) < 9 && canRemove(stops, i))
      .sort((a, b) => order(a) - order(b))[0];
    if (victim === undefined) return false;
    dropNotices.push(`시간이 모자라 '${placeOf(stops[victim]).name}'은(는) 뺐어요`);
    stops.splice(victim, 1);
    return true;
  };

  const dropNotices: string[] = [];
  outer: for (let round = 0; round < 6; round++) {
    startMin = origStart;
    // 다시 맞출 때는 앞 라운드의 안내(비워 두고 시작 등)를 지워요. 뺀 장소 안내만 남겨요
    notices.length = 0;
    notices.push(...dropNotices);
    // 1) 범위 안으로 (식사는 처음엔 보통 길이로)
    let naive = stopStartTimes(startMin, stops);
    stops.forEach((s, i) => {
      const [a, b] = rangeAt(i, naive[i]);
      s.duration = Math.min(b, Math.max(a, Math.round(s.duration / 10) * 10));
    });
    naive = stopStartTimes(startMin, stops);
    const anchors = mealTargets(stops, naive, origStart, endMin, opts.mealAt);
    const anchorIdx = [...anchors.keys()].sort((a, b) => a - b);

    /** lo~hi-1 칸의 체류 시간을 slack(+면 늘리기, -면 줄이기)만큼 범위 안에서 조정하고 남은 slack을 돌려줘요 */
    const flex = (lo: number, hi: number, slack: number, at: number) => {
      for (let guard = 0; guard < 300 && Math.abs(slack) >= 10; guard++) {
        const grow = slack > 0;
        const room = (i: number) => {
          const [a, b] = rangeAt(i, at);
          return (stops[i].duration - a) / Math.max(1, b - a);
        };
        const pick = Array.from({ length: hi - lo }, (_, k) => lo + k)
          .filter((i) => {
            const [a, b] = rangeAt(i, at);
            return grow ? stops[i].duration + 10 <= b : stops[i].duration - 10 >= a;
          })
          .sort((x, y) => (grow ? room(x) - room(y) : room(y) - room(x)))[0];
        if (pick === undefined) break;
        stops[pick].duration += grow ? 10 : -10;
        slack += grow ? -10 : 10;
      }
      return slack;
    };
    /** 여유 시간 넣기 (lo+1~hi 칸 앞, hi가 식사면 그 앞은 60분까지) */
    const pad = (lo: number, hi: number, slack: number) => {
      for (let pass = 0; pass < Math.max(MAX_GAP_BEFORE_MEAL, maxGap) / 10 && slack >= 10; pass++) {
        for (let i = Math.max(1, lo + 1); i <= Math.min(hi, stops.length - 1) && slack >= 10; i++) {
          const cap = anchors.has(i) ? Math.max(MAX_GAP_BEFORE_MEAL, maxGap) : maxGap;
          if ((stops[i].gapBefore ?? 0) + 10 > cap) continue;
          addGap(i, 10);
          slack -= 10;
        }
      }
      return slack;
    };

    // 2) 식사(고정점) 사이 구간마다 맞추기
    let lo = 0;
    for (const hi of anchorIdx) {
      const T = anchors.get(hi)!;
      const s = stopStartTimes(startMin, stops);
      let slack = T - s[hi];
      if (hi === lo) {
        // 바로 앞 칸이 없으면: 첫 칸이면 시작을 늦추고, 아니면 여유 시간
        if (slack >= 10 && hi === 0) {
          notices.push(`${hhmm(startMin)}~${hhmm(startMin + slack)}은 비워 두고 ${hhmm(startMin + slack)}부터 시작해요`);
          startMin += Math.floor(slack / 10) * 10;
        } else if (slack >= 10) pad(hi - 1, hi, slack);
      } else {
        slack = flex(lo, hi, slack, s[lo]);
        if (slack >= 10) slack = pad(lo, hi, slack);
        if (slack >= 10 && lo === 0) {
          const shift = Math.floor(slack / 10) * 10;
          notices.push(`${hhmm(startMin)}~${hhmm(startMin + shift)}은 비워 두고 ${hhmm(startMin + shift)}부터 시작해요`);
          startMin += shift;
        }
        // 모자라면 식사가 늦어져요. 식사 시간대를 벗어날 만큼이면 가벼운 장소를 빼고 다시
        if (slack <= -10) {
          const late = stopStartTimes(startMin, stops)[hi];
          if (!mealStartOk(late) && mealStartOk(T) && dropOne(lo, hi)) continue outer;
        }
      }
      lo = hi + 1;
    }

    // 3) 마지막 구간: 끝 시각까지 (마지막 식사도 조금 길게 머물 수 있어요)
    const flexFrom = anchorIdx.length ? anchorIdx[anchorIdx.length - 1] : 0;
    const end0 = () => {
      const s = stopStartTimes(startMin, stops);
      const last = stops.length - 1;
      return s[last] + stops[last].duration;
    };
    let slack = endMin - end0();
    slack = flex(flexFrom, stops.length, slack, stopStartTimes(startMin, stops)[flexFrom] ?? startMin);
    if (slack >= 10) slack = pad(flexFrom, stops.length - 1, Math.min(slack, maxGap * Math.max(0, stops.length - 1 - flexFrom)));
    slack = endMin - end0();
    if (slack <= -15) {
      if (dropOne(flexFrom, stops.length)) continue outer;
    }
    if (slack >= 30) {
      if (!anchorIdx.length && startMin < 9 * 60) {
        const shift = Math.floor(slack / 10) * 10;
        notices.push(`${hhmm(startMin)}~${hhmm(startMin + shift)}은 비워 두고 ${hhmm(startMin + shift)}부터 시작해요`);
        startMin += shift;
      } else {
        notices.push(`일정은 ${hhmm(end0())} 무렵 끝나요. 남는 시간은 자유롭게 쉬어 가세요`);
        endMin = end0();
      }
    }
    break;
  }
  return { startMin, endMin, notices };
}
