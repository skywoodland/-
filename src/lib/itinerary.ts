/**
 * 코스 동선 계산: 장소 종류(MEAL·CAFE·ACTIVITY·BAR), 두 지점 직선거리(Haversine),
 * 구간별 예상 이동 시간·이동 팁, 체류 시간 안내 문구.
 *
 * 화면과 서버가 함께 써요. 서버는 코스를 만들 때 계산해서 내려 주고,
 * 화면은 장소를 바꾸거나 순서를 바꿀 때 같은 식으로 다시 계산해서 늘 맞는 값을 보여 줘요.
 */
import type { EditorStop, Place } from "./types";

/* ------------------------------ 장소 종류 ------------------------------ */

/** MEAL 식당 · CAFE 카페/디저트 · ACTIVITY 놀거리/산책/전시/소품샵 · BAR 술집 */
export type SlotType = "MEAL" | "CAFE" | "ACTIVITY" | "BAR";

export const SLOT_LABEL: Record<SlotType, string> = { MEAL: "식사", CAFE: "카페", ACTIVITY: "놀거리", BAR: "술집" };

/** 예전에 저장된 장소(slotType 없음)는 kind로 추정해요 */
export function slotTypeOf(p: Pick<Place, "slotType" | "kind">): SlotType {
  if (p.slotType) return p.slotType;
  return p.kind === "food" ? "MEAL" : p.kind === "cafe" ? "CAFE" : "ACTIVITY";
}

/* ------------------------------ 이동 수단 ------------------------------ */

export type MoveMode = "walk" | "transit" | "car" | "taxi" | "bike" | "kickboard";

export const MOVE_MODES: { id: MoveMode; emoji: string; label: string }[] = [
  { id: "walk", emoji: "🚶", label: "도보" },
  { id: "transit", emoji: "🚌", label: "대중교통" },
  { id: "car", emoji: "🚗", label: "자가용" },
  { id: "taxi", emoji: "🚕", label: "택시" },
  { id: "bike", emoji: "🚲", label: "자전거" },
  { id: "kickboard", emoji: "🛴", label: "전동킥보드" },
];
export const MAX_MOVE_MODES = 2;
const MODE_IDS = new Set<string>(MOVE_MODES.map((m) => m.id));

/** 아무 값이나 받아서 알려진 이동 수단만 최대 2개 */
export function cleanMoveModes(v: unknown): MoveMode[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x): x is MoveMode => typeof x === "string" && MODE_IDS.has(x)))].slice(0, MAX_MOVE_MODES);
}

export const moveModeLabel = (m: MoveMode) => MOVE_MODES.find((x) => x.id === m)?.label ?? m;

/** 코스 전체에 걸린 이동 조건 (코스를 만들 때 정해져 장소마다 함께 저장돼요) */
export interface MoveContext {
  modes: MoveMode[];
  /** 서울이면 따릉이, 아니면 공유 자전거(지쿠·스윙 등)로 안내 */
  seoul: boolean;
  /** 어르신(할머니·할아버지)이나 어린아이 동반 → 따릉이·킥보드 추천 안 함 */
  fragile: boolean;
  /** 50대 이상·다양한 연령대 → 전동킥보드 추천 안 함, 걷는 속도·거리를 여유 있게 */
  senior: boolean;
}

/** 대중교통 경로의 한 구간 (ODsay 길찾기 결과) */
export interface TransitStep {
  kind: "walk" | "bus" | "subway";
  minutes: number;
  /** 예: "2호선", "2016번" */
  line?: string;
  /** 승차·하차 역/정류장 */
  from?: string;
  to?: string;
  /** 지나는 정거장 수 */
  stops?: number;
}

/** 실제 대중교통 경로 (버스·지하철 노선과 걸리는 시간) */
export interface TransitRoute {
  totalMinutes: number;
  steps: TransitStep[];
  /** 요금(원) */
  fare?: number;
}

/** 한 장소에서 다음 장소로 가는 구간 */
export interface MoveLeg {
  distanceMeters: number;
  estimatedMoveMinutes: number;
  /** 이 구간에 쓰는 이동 수단 */
  mode: MoveMode;
  moveTip: string;
  /** moveTip이 따릉이·킥보드·택시 권유 같은 추천을 담고 있는지 (화면에서 강조) */
  recommend?: boolean;
  /** 대중교통 구간이고 실제 경로를 찾았으면 노선·시간 */
  transit?: TransitRoute;
  /** 사용자가 이 구간의 이동 수단을 직접 골랐는지 */
  chosen?: boolean;
}

/** 두 지점 직선거리(m). x = 경도, y = 위도 */
export function haversineMeters(a: { x: number; y: number }, b: { x: number; y: number }) {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.y - a.y);
  const dLng = rad(b.x - a.x);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.y)) * Math.cos(rad(b.y)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))));
}

const hasXY = (p?: Pick<Place, "x" | "y">): p is { x: number; y: number } =>
  !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && !!p.x && !!p.y;

/** 연달아 가는 두 장소 사이 최대 직선거리(m): 고른 이동 수단 중 가장 먼 것 기준, 어르신·50대 이상이면 줄여요 */
export function maxHopMeters(ctx: MoveContext) {
  const easy = ctx.senior || ctx.fragile;
  const per: Record<MoveMode, number> = {
    walk: easy ? 900 : 1200,
    bike: easy ? 2000 : 2500,
    kickboard: 2500,
    transit: easy ? 4000 : 5000,
    taxi: 7000,
    car: 10000,
  };
  const modes = ctx.modes.length ? ctx.modes : (["walk", "transit"] as MoveMode[]);
  return Math.max(...modes.map((m) => per[m]));
}

/** 카카오 후보 검색 반경(m) */
export function searchRadiusMeters(ctx: MoveContext) {
  const per: Record<MoveMode, number> = { walk: 1500, bike: 3000, kickboard: 3000, transit: 4000, taxi: 5000, car: 8000 };
  const modes = ctx.modes.length ? ctx.modes : (["walk", "transit"] as MoveMode[]);
  const r = Math.max(...modes.map((m) => per[m]));
  return (ctx.senior || ctx.fragile) && r <= 1500 ? 1200 : r;
}

/* ------------------------------ 이동 시간 ------------------------------ */

/** 길은 직선보다 돌아가요 */
const ROUTE = 1.3;
/** 따릉이·킥보드 추천 구간 (걷기엔 살짝 애매하고 버스는 돌아가는 거리) */
const MICRO_MIN = 700;
const MICRO_MAX = 2500;

const walkSpeed = (ctx: MoveContext) => (ctx.senior || ctx.fragile ? 55 : 70); // m/분

function rawMinutes(mode: MoveMode, d: number, ctx: MoveContext) {
  const road = d * ROUTE;
  switch (mode) {
    case "walk":
      return road / walkSpeed(ctx);
    case "bike":
    case "kickboard":
      return road / 230 + 2; // 약 14km/h + 대여·반납
    case "transit":
      return road / 330 + 10; // 약 20km/h + 정류장까지 걷기·기다리기
    case "car":
      return (road * 1.1) / 400 + 5; // 도심 약 24km/h + 주차
    case "taxi":
      return (road * 1.1) / 400 + 4; // + 호출·대기
  }
}

/** 타임라인이 깔끔하게 5분 단위로 */
const round5 = (m: number) => Math.max(5, Math.round(m / 5) * 5);

/** 이 구간에서 이 수단을 쓸 만한지 */
function usable(mode: MoveMode, d: number, ctx: MoveContext) {
  if (mode === "kickboard") return !ctx.fragile && !ctx.senior && d <= 5000;
  if (mode === "bike") return !ctx.fragile && d <= 6000;
  if (mode === "transit") return d >= 800;
  return true;
}

/** 서울은 따릉이, 다른 지역은 공유 자전거로 안내 (어르신·아이·50대 이상은 추천 안 함, 50대 이상은 킥보드 제외) */
function microSuggestion(d: number, ctx: MoveContext, walkMin: number): string | undefined {
  if (d < MICRO_MIN || d > MICRO_MAX || ctx.fragile) return undefined;
  const hasMicro = ctx.modes.includes("bike") || ctx.modes.includes("kickboard");
  if (ctx.modes.includes("car") && !hasMicro) return undefined;
  // 50대 이상·다양한 연령대는 자전거를 직접 고른 경우에만 (킥보드는 항상 제외)
  if (ctx.senior && !ctx.modes.includes("bike")) return undefined;
  const kick = !ctx.senior;
  const m = round5(rawMinutes("bike", d, ctx));
  if (ctx.seoul) {
    return kick
      ? `도보 ${walkMin}분 거리예요. 근처 따릉이나 공유 전동킥보드를 이용하면 약 ${m}분 만에 편하게 이동할 수 있어요!`
      : `도보 ${walkMin}분 거리예요. 근처 따릉이를 이용하면 약 ${m}분 만에 편하게 이동할 수 있어요!`;
  }
  return kick
    ? `도보 ${walkMin}분 거리예요. 근처 공유 자전거(지쿠·스윙 등)나 전동킥보드를 이용하면 ${m}분 만에 이동할 수 있어요!`
    : `도보 ${walkMin}분 거리예요. 근처 공유 자전거를 이용하면 ${m}분 만에 이동할 수 있어요!`;
}

/** 두 장소 사이 구간 (좌표가 없으면 undefined) */
export function planLeg(from: Pick<Place, "x" | "y">, to: Pick<Place, "x" | "y">, ctx: MoveContext): MoveLeg | undefined {
  if (!hasXY(from) || !hasXY(to)) return undefined;
  const d = haversineMeters(from, to);
  const walkMin = round5(rawMinutes("walk", d, ctx));
  const modes = ctx.modes.length ? ctx.modes : (["walk", "transit"] as MoveMode[]);

  // 고른 수단 중 가장 빠른 것. 단, 걸어서 15분 이내면 걷기 (차를 꺼내거나 버스를 기다리는 것보다 편해요)
  let mode: MoveMode = "walk";
  let minutes = walkMin;
  const walkIsFine = walkMin <= 15 && (modes.includes("walk") || d <= 900);
  if (!walkIsFine) {
    let best: { m: MoveMode; t: number } | undefined;
    for (const m of modes) {
      if (!usable(m, d, ctx)) continue;
      const t = round5(rawMinutes(m, d, ctx));
      if (!best || t < best.t) best = { m, t };
    }
    if (best) {
      mode = best.m;
      minutes = best.t;
    }
  }

  const micro = mode === "car" || mode === "taxi" ? undefined : microSuggestion(d, ctx, walkMin);
  let tip: string;
  let recommend = !!micro;
  if (micro && mode !== "transit") {
    tip = micro;
  } else {
    switch (mode) {
      case "walk":
        // 어르신·아이·50대 이상이 15분 넘게 걸어야 하면 택시·대중교통을 권해요
        if (d >= 300 && (ctx.senior || ctx.fragile) && walkMin >= 15) recommend = true;
        tip =
          d < 300
            ? `바로 근처예요. 걸어서 ${walkMin}분이면 도착해요.`
            : recommend
              ? `도보 ${walkMin}분 거리예요. ${ctx.fragile ? "어르신·아이와 함께라면 " : ""}무리하지 말고 택시(약 ${round5(rawMinutes("taxi", d, ctx))}분)나 대중교통을 이용해 보세요.`
              : `걸어서 약 ${dur(walkMin)} 거리예요.`;
        break;
      case "transit":
        // 대중교통 시간·노선은 배지가 따로 보여 주니 추천 문구만
        tip = micro
          ? micro
          : `대중교통으로 약 ${minutes}분이에요${walkMin <= 60 ? ` (걸으면 ${walkMin}분)` : ""}.`;
        break;
      case "car":
        tip = `차로 약 ${minutes}분이에요. 도착지 주차 가능 여부를 미리 확인해 주세요.`;
        break;
      case "taxi":
        tip = `택시로 약 ${minutes}분이에요${walkMin <= 40 ? ` (걸으면 ${walkMin}분)` : ""}.`;
        break;
      case "bike":
        tip = `자전거로 약 ${minutes}분이에요 (걸으면 ${walkMin}분).`;
        break;
      case "kickboard":
        tip = `전동킥보드로 약 ${minutes}분이에요. 헬멧 착용하고 안전하게 이동하세요!`;
        break;
    }
  }
  return { distanceMeters: d, estimatedMoveMinutes: minutes, mode, moveTip: tip, ...(recommend ? { recommend } : {}) };
}

/** 사용자가 직접 고른 이동 수단으로 계산한 구간 (추천 문구 없이 시간·거리만) */
export function planLegAs(from: Pick<Place, "x" | "y">, to: Pick<Place, "x" | "y">, ctx: MoveContext, mode: MoveMode): MoveLeg | undefined {
  if (!hasXY(from) || !hasXY(to)) return undefined;
  const d = haversineMeters(from, to);
  const minutes = round5(rawMinutes(mode, d, ctx));
  const tips: Record<MoveMode, string> = {
    walk: `걸어서 약 ${dur(minutes)} 거리예요.`,
    transit: `대중교통으로 약 ${minutes}분이에요.`,
    car: `차로 약 ${minutes}분이에요. 도착지 주차 가능 여부를 미리 확인해 주세요.`,
    taxi: `택시로 약 ${minutes}분이에요.`,
    bike: `자전거로 약 ${minutes}분이에요.`,
    kickboard: `전동킥보드로 약 ${minutes}분이에요. 헬멧 착용하고 안전하게 이동하세요!`,
  };
  return { distanceMeters: d, estimatedMoveMinutes: minutes, mode, moveTip: tips[mode], chosen: true };
}

/** 이동 조건이 없는 예전 코스에서 구간 수단을 직접 고를 때 쓰는 기본 조건 */
const FALLBACK_CTX: MoveContext = { modes: ["walk", "transit"], seoul: false, fragile: false, senior: false };

/** 예전 코스(이동 조건 없음)·좌표 없는 장소의 이동 시간 */
export const DEFAULT_TRAVEL_MIN = 20;

/** 코스에 저장된 이동 조건 (예전 코스는 없음) */
export const courseMoveContext = (stops: EditorStop[]) => stops.find((s) => s.travel)?.travel;

/** 지금 고른 장소 기준 구간 목록. legs[i] = i번째 → i+1번째 (마지막은 없음)
 *  대중교통 구간은 실제 경로를 받아 두었으면(stop.transit) 그 시간과 노선을 써요 */
export function courseLegs(stops: EditorStop[]): (MoveLeg | undefined)[] {
  const ctx = courseMoveContext(stops);
  return stops.slice(0, -1).map((s, i) => {
    const from = s.options[s.selected];
    const to = stops[i + 1].options[stops[i + 1].selected];
    // 이 구간 수단을 직접 골랐으면 (그 다음 장소가 그대로일 때만) 그 수단으로
    const chosen = s.moveMode && s.moveMode.toId === to.id ? s.moveMode.mode : undefined;
    if (!ctx && !chosen) return undefined;
    const leg = chosen ? planLegAs(from, to, ctx ?? FALLBACK_CTX, chosen) : planLeg(from, to, ctx!);
    if (leg?.mode === "transit") {
      const cached = s.transit;
      if (cached && cached.fromId === from.id && cached.toId === to.id && cached.route) {
        leg.transit = cached.route;
        // 실제 노선 시간은 5분 단위로 올려 잡아요 (늦게 도착하지 않게)
        leg.estimatedMoveMinutes = Math.max(5, Math.ceil(cached.route.totalMinutes / 5) * 5);
      }
    }
    return leg;
  });
}

/** 실제 경로를 아직 받지 않은 대중교통 구간 (화면이 /api/transit 으로 찾아요) */
export function transitLegsToFetch(stops: EditorStop[]) {
  const legs = courseLegs(stops);
  return legs.flatMap((leg, i) => {
    if (leg?.mode !== "transit") return [];
    const from = stops[i].options[stops[i].selected];
    const to = stops[i + 1].options[stops[i + 1].selected];
    const c = stops[i].transit;
    if (c && c.fromId === from.id && c.toId === to.id) return []; // 이미 찾음 (경로 없음 포함)
    return [{ key: stops[i].key, fromId: from.id, toId: to.id, sx: from.x!, sy: from.y!, ex: to.x!, ey: to.y! }];
  });
}

/** 장소 사이에 넣은 빈 시간(분). 첫 장소는 코스 출발 시각으로 조절해요 */
export const gapOf = (stops: EditorStop[], i: number) => (i > 0 ? Math.max(0, stops[i].gapBefore ?? 0) : 0);

/** 카카오맵 길찾기 링크 (by: traffic 대중교통 · car · walk · bicycle) */
export function kakaoRouteUrl(from: Pick<Place, "name" | "x" | "y">, to: Pick<Place, "name" | "x" | "y">, by: "traffic" | "car" | "walk" | "bicycle") {
  const seg = (p: Pick<Place, "name" | "x" | "y">) => `${encodeURIComponent(p.name.replace(/,/g, " "))},${p.y},${p.x}`;
  return `https://map.kakao.com/link/by/${by}/${seg(from)}/${seg(to)}`;
}

/** 구간별 이동 시간(분) */
export const legMinutes = (stops: EditorStop[]) => courseLegs(stops).map((l) => l?.estimatedMoveMinutes ?? DEFAULT_TRAVEL_MIN);

export function formatDistance(m: number) {
  return m < 1000 ? `${Math.round(m / 10) * 10}m` : `${(m / 1000).toFixed(1)}km`;
}

/* ------------------------------ 체류 시간 안내 ------------------------------ */

/** 점심(11:30~13:30)·저녁(17:30~19:30) 붐비는 시간인지 */
export const isPeakMeal = (startMin: number) => (startMin >= 690 && startMin < 810) || (startMin >= 1050 && startMin < 1170);

/** AI가 대기 시간을 주지 않은 장소(예비안 등)의 기본 대기 시간(분) */
export function defaultWaitMinutes(slot: SlotType, startMin: number) {
  if (slot === "MEAL") return isPeakMeal(startMin) ? 25 : 15;
  if (slot === "CAFE") return 10;
  if (slot === "BAR") return 10;
  return 0;
}

const dur = (min: number) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h && m ? `${h}시간 ${m}분` : h ? `${h}시간` : `${m}분`;
};

/** "웨이팅·음식 대기 약 20분 + 식사 50분 + 여유 20분" 같은 한 줄 (총 체류 시간에 맞춰 계산) */
export function stayBreakdown(slot: SlotType, waitMin: number, total: number) {
  const wait = Math.max(0, Math.min(waitMin, total - 20));
  const rest = total - wait;
  switch (slot) {
    case "MEAL": {
      // 식사는 60분 기준, 남는 10분 미만은 식사 시간에 합쳐 합계가 늘 총 체류 시간과 맞게
      const eat = rest - 60 >= 10 ? 60 : rest;
      const spare = rest - eat;
      return `${wait ? `웨이팅·음식 대기 약 ${wait}분 + ` : ""}식사 ${dur(eat)}${spare >= 10 ? ` + 여유 ${dur(spare)}` : ""}`;
    }
    case "CAFE":
      return wait ? `주문·음료 대기 약 ${wait}분 + 대화·휴식 ${dur(rest)}` : `커피 주문 및 대화·휴식 약 ${dur(total)}`;
    case "BAR":
      return wait ? `입장·주문 대기 약 ${wait}분 + 한잔하며 대화 ${dur(rest)}` : `한잔하며 대화 약 ${dur(total)}`;
    default:
      return wait ? `입장 대기 약 ${wait}분 + 구경·체험 ${dur(rest)}` : `구경·체험 약 ${dur(total)}`;
  }
}

/** 화면에 보여 줄 체류 안내: AI 문구가 지금 머무는 시간과 맞으면 그대로, 시간을 바꿨으면 다시 계산 */
export function stayText(p: Place, duration: number, startMin: number) {
  // 예전에 저장된 "대기 약 0분 + …"은 그 부분을 빼고 보여 줘요
  if (p.timeBreakdown && p.stayMinutes === duration) return p.timeBreakdown.replace(/^[^+]*약 0분 \+ /, "");
  const slot = slotTypeOf(p);
  return stayBreakdown(slot, p.waitMinutes ?? defaultWaitMinutes(slot, startMin), duration);
}
