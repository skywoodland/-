/**
 * Google Places 검증: 영업시간 + 평점·리뷰 기준(취향 카드 A). 서버 전용.
 * - 카카오 후보 전체가 아니라 '코스 장소 + 예비 후보 몇 곳'만 동시에(Promise.allSettled) 조회해요 (코스당 최대 14곳)
 * - 1차: 코스 장소 전부 + (평점 기준이 있으면) 식사·카페·술집 칸마다 예비 1곳
 * - 2차: 1차에서 대신할 곳을 못 찾은 칸만 예비 2곳씩
 * 한국 동네 가게는 구글에 없거나 리뷰가 적은 경우가 많아서, '확인 못 함'은 실패로 보지 않고 단계적으로 완화해요.
 */
import type { EditorStop, Place } from "@/lib/types";
import type { RatingMode } from "@/lib/taste";
import { openStatus } from "@/lib/hours";
import { haversineMeters, slotTypeOf, type SlotType } from "@/lib/itinerary";
import { stopStartTimes } from "@/lib/utils";
import type { AiSummary } from "./ai";
import type { KakaoPlace } from "./kakao";
import { lookupHours, mapLimit, type PlaceHours } from "./places";
import { toPlace } from "./toPlace";
import { activityKind, foodFamily } from "./tasteRules";

/* ------------------------------ 영업시간 ------------------------------ */

const CLOSED = new Set<PlaceHours["status"]>(["closedPermanently", "closedTemporarily"]);

function applyLookup(p: Place, h: PlaceHours) {
  if (h.hours) p.openingHours = h.hours;
  if (typeof h.rating === "number") {
    p.googleRating = h.rating;
    p.googleReviews = h.reviews ?? 0;
  }
}

/** 장소들의 영업시간·평점을 조회해 Place에 채우고, 상태를 돌려줘요 (예비안·장소 넣기용) */
export async function fillHours(places: Place[]): Promise<{ status: Map<string, PlaceHours>; failures: number; lastError: string }> {
  const status = new Map<string, PlaceHours>();
  let failures = 0;
  let lastError = "";
  const todo = places.filter((p) => p.real && p.x && p.y);
  const results = await mapLimit(todo, 10, async (p) => {
    try {
      return await lookupHours({ name: p.name, address: p.address ?? "", x: p.x!, y: p.y! });
    } catch (e) {
      failures++;
      lastError = e instanceof Error ? e.message : String(e);
      return { status: "notFound" } as PlaceHours;
    }
  });
  todo.forEach((p, i) => {
    status.set(p.id, results[i]);
    applyLookup(p, results[i]);
  });
  return { status, failures, lastError };
}

/** 이 요일에 못 가는 곳인지 (폐업·임시휴업·정기 휴무) */
export function isOffDay(p: Place, h: PlaceHours | undefined, day: string, s: number, e: number) {
  if (h && CLOSED.has(h.status)) return true;
  return openStatus(p, day, s, e) === "closedDay";
}

/* ------------------------------ 평점 기준 ------------------------------ */

export const RATING_RULES: Record<Exclude<RatingMode, "any">, { min: number; reviews: number; maxReviews?: number }> = {
  high: { min: 4.2, reviews: 0 },
  proven: { min: 4.2, reviews: 100 },
  hidden: { min: 4.4, reviews: 10, maxReviews: 300 },
};

/**
 * meets 기준 충족 · relaxed 한 단계 완화하면 충족(평점 -0.2, 리뷰 수 절반) · below 미달
 * bad 평이 정말 나쁨(평점 3.8 미만 + 리뷰 20개 이상) · unknown 구글에 없거나 리뷰 5개 미만(동네 가게 예외)
 * 놀거리(공원·전시 등)는 평점 의미가 약해 늘 meets
 */
export type Quality = "meets" | "relaxed" | "below" | "bad" | "unknown";

export function qualityOf(mode: RatingMode | undefined, slot: SlotType, rating?: number, reviews?: number): Quality {
  if (!mode || mode === "any" || slot === "ACTIVITY") return "meets";
  if (typeof rating !== "number" || (reviews ?? 0) < 5) return "unknown";
  const r = RATING_RULES[mode];
  const v = reviews ?? 0;
  if (rating >= r.min && v >= r.reviews) return "meets";
  if (rating < 3.8 && v >= 20) return "bad";
  if (rating >= r.min - 0.2 && v >= Math.max(5, r.reviews * 0.5)) return "relaxed";
  return "below";
}

/** 리뷰 수를 반영한 점수 (리뷰 2개에 5.0점인 곳이 위로 오지 않게). '숨은 로컬'은 리뷰가 너무 많으면 살짝 낮춰요 */
export function bayesScore(rating: number | undefined, reviews: number | undefined, mode?: RatingMode) {
  if (typeof rating !== "number") return 3.9;
  const v = reviews ?? 0;
  const s = (v * rating + 20 * 4.0) / (v + 20);
  return mode === "hidden" && v > (RATING_RULES.hidden.maxReviews ?? Infinity) ? s - 0.15 : s;
}

/* ------------------------------ 검증 + 자동 교체 ------------------------------ */

export interface VerifyOptions {
  day: string;
  startMin: number;
  /** 아직 코스에 안 들어간 후보 (제외 규칙 통과) */
  pool: KakaoPlace[];
  used: Set<string>;
  ratingMode?: RatingMode;
  maxHop: number;
  summaryOf: (k: KakaoPlace) => AiSummary | undefined;
  /** 테스트에서 바꿔 끼우는 조회 함수 (기본은 Google Places) */
  lookup?: (p: Place) => Promise<PlaceHours>;
  /** 코스당 최대 조회 수 (기본 GOOGLE_PLACES_MAX_CALLS 또는 14) */
  maxCalls?: number;
}

export interface VerifyResult {
  notices: string[];
  calls: number;
  swaps: number;
}

const defaultLookup = (p: Place) => lookupHours({ name: p.name, address: p.address ?? "", x: p.x!, y: p.y! });

export async function enforceQualityAndHours(stops: EditorStop[], o: VerifyOptions): Promise<VerifyResult> {
  const notices: string[] = [];
  const lookup = o.lookup ?? defaultLookup;
  const mode = o.ratingMode && o.ratingMode !== "any" ? o.ratingMode : undefined;
  let budget = o.maxCalls ?? (Number(process.env.GOOGLE_PLACES_MAX_CALLS) || 14);
  let calls = 0;
  const status = new Map<string, PlaceHours>();
  const taken = new Set(o.used);

  /** 조회 안 한 곳만, 남은 횟수 안에서 동시에 */
  const query = async (places: Place[]) => {
    const todo = places.filter((p) => !status.has(p.id) && p.x && p.y).slice(0, Math.max(0, budget));
    budget -= todo.length;
    calls += todo.length;
    const res = await Promise.allSettled(todo.map((p) => lookup(p)));
    let failed = 0;
    todo.forEach((p, i) => {
      const r = res[i];
      const h: PlaceHours = r.status === "fulfilled" ? r.value : { status: "notFound" };
      if (r.status === "rejected") failed++;
      status.set(p.id, h);
      applyLookup(p, h);
    });
    return { asked: todo.length, failed };
  };

  const mains = stops.map((s) => s.options[0]);
  const times = stopStartTimes(o.startMin, stops);

  /** i번째 칸의 예비 후보: 같은 종류(놀거리는 같은 성격), 앞뒤 장소와 가까운 순, 식사는 다른 식사와 계열이 겹치지 않게 */
  const backupsFor = (i: number, n: number): Place[] => {
    const me = mains[i];
    const slot = slotTypeOf(me);
    const prev = mains[i - 1];
    const next = mains[i + 1];
    const otherFams = new Set(
      mains.filter((p, k) => k !== i && slotTypeOf(p) === "MEAL").map((p) => foodFamily({ name: p.name, categoryName: p.category })),
    );
    const kind = slot === "ACTIVITY" ? activityKind({ name: me.name, categoryName: me.category }) : undefined;
    const dist = (k: KakaoPlace) =>
      [prev, next].reduce((a, p) => a + (p?.x && p?.y ? haversineMeters({ x: p.x, y: p.y }, k) : 0), 0);
    const picked = o.pool
      .filter((k) => !taken.has(k.id) && k.slot === slot)
      .filter((k) => !kind || activityKind(k) === kind)
      .filter((k) => slot !== "MEAL" || foodFamily(k) === "기타" || !otherFams.has(foodFamily(k)))
      .filter((k) => [prev, next].every((p) => !p?.x || !p?.y || haversineMeters({ x: p.x, y: p.y }, k) <= o.maxHop * 1.2))
      .sort((a, b) => dist(a) - dist(b))
      .slice(0, n);
    picked.forEach((k) => taken.add(k.id));
    return picked.map((k) => toPlace(k, o.summaryOf(k)));
  };

  const backups = new Map<number, Place[]>();
  if (mode) {
    stops.forEach((s, i) => {
      if (!s.fixed && slotTypeOf(mains[i]) !== "ACTIVITY") backups.set(i, backupsFor(i, 1));
    });
  }

  // 1차 조회
  const first = await query([...mains, ...[...backups.values()].flat()]);
  if (first.asked && first.failed === first.asked) {
    console.error("[generate-course] 구글 장소 조회 전부 실패");
    return { notices: ["영업시간·평점을 불러오지 못해 확인하지 못했어요"], calls, swaps: 0 };
  }

  const evalAt = (p: Place, i: number) => {
    const h = status.get(p.id);
    const s0 = times[i];
    const e0 = s0 + stops[i].duration;
    const off = isOffDay(p, h, o.day, s0, e0);
    const open = openStatus(p, o.day, s0, e0);
    return { off, outside: !off && open === "outsideHours", open: !off && open !== "outsideHours", q: qualityOf(mode, slotTypeOf(p), h?.rating, h?.reviews) };
  };
  type Ev = ReturnType<typeof evalAt>;
  const needs = (e: Ev) => e.off || e.outside || e.q === "below" || e.q === "relaxed" || e.q === "bad" || (mode === "proven" && e.q === "unknown");
  const qualityOnly = (e: Ev) => !e.off && !e.outside;

  /** 대신할 곳 고르기: 기준 충족 → 한 단계 완화 → (휴무·평이 나쁜 곳이면) 열려 있는 곳 중 점수 높은 곳 */
  const choose = (i: number, cur: Ev, cands: Place[]): Place | undefined => {
    const scored = cands
      .map((p) => ({ p, e: evalAt(p, i), s: bayesScore(p.googleRating, p.googleReviews, mode) }))
      .filter((x) => x.e.open || (!cur.outside && !x.e.off))
      .sort((a, b) => b.s - a.s);
    const meets = scored.find((x) => x.e.q === "meets" && x.e.open);
    if (meets) return meets.p;
    if (mode === "proven" && cur.q === "unknown" && qualityOnly(cur)) return undefined; // 검증된 곳만 대신 넣어요
    const relaxed = scored.find((x) => (x.e.q === "relaxed" || x.e.q === "meets") && !x.e.off);
    if (relaxed && (cur.q !== "relaxed" || !qualityOnly(cur))) return relaxed.p;
    if (cur.off || cur.q === "bad") return scored.find((x) => x.e.q !== "bad" && !x.e.off)?.p;
    if (cur.outside) return scored.find((x) => x.e.open && x.e.q !== "bad")?.p;
    return undefined;
  };

  let swaps = 0;
  let qualitySwaps = 0;
  const maxQualitySwaps = Math.ceil(stops.length / 2);
  const unknownKept: string[] = [];
  const pending: number[] = [];

  const apply = (i: number, rep: Place, cur: Ev) => {
    const old = mains[i];
    const st = stops[i];
    st.options = [{ ...rep, bestTime: old.bestTime, waitMinutes: old.waitMinutes }];
    st.key = rep.id.replace(/^kakao-/, "");
    mains[i] = st.options[0];
    o.used.add(st.key);
    swaps++;
    if (qualityOnly(cur)) qualitySwaps++;
    const why = cur.off
      ? `${o.day}요일 휴무라`
      : cur.outside
        ? "그 시간에 문을 닫아서"
        : cur.q === "unknown"
          ? "구글 리뷰로 확인되지 않아"
          : `구글 평점(${old.googleRating?.toFixed(1)}·리뷰 ${old.googleReviews ?? 0}개)이 기준에 못 미쳐서`;
    notices.push(`'${old.name}'은(는) ${why} '${rep.name}'(으)로 바꿨어요`);
  };

  const decide = (i: number, wave: 1 | 2) => {
    const st = stops[i];
    const cur = evalAt(mains[i], i);
    if (st.fixed) {
      if (cur.off) notices.push(`필수 장소 '${mains[i].name}'은(는) ${o.day}요일에 쉬는 것 같아요. 꼭 확인해 주세요`);
      return true;
    }
    if (!needs(cur)) {
      // 구글에 없거나 리뷰가 적은 동네 가게는 실패로 보지 않고 그대로 두되, 확인 못 했다고 알려요
      if (cur.q === "unknown" && mode) unknownKept.push(mains[i].name);
      return true;
    }
    if (qualityOnly(cur) && qualitySwaps >= maxQualitySwaps) return finalize(i, cur);
    const rep = choose(i, cur, backups.get(i) ?? []);
    if (rep) {
      apply(i, rep, cur);
      return true;
    }
    if (wave === 1) return false;
    return finalize(i, cur);
  };

  /** 대신할 곳이 없을 때 (코스가 깨지지 않게 그대로 두고 안내) */
  const finalize = (i: number, cur: Ev) => {
    const p = mains[i];
    if (cur.off) notices.push(`'${p.name}'은(는) ${o.day}요일 휴무로 보이는데 대신할 곳을 찾지 못했어요`);
    else if (cur.q === "unknown") unknownKept.push(p.name);
    else if (cur.q === "below" || cur.q === "relaxed" || cur.q === "bad") {
      notices.push(`'${p.name}'은(는) 구글 평점(${p.googleRating?.toFixed(1)})이 기준에 조금 못 미치지만 근처에 대신할 곳이 없어 그대로 뒀어요`);
    }
    return true;
  };

  stops.forEach((_, i) => {
    if (!decide(i, 1)) pending.push(i);
  });

  // 2차 조회: 못 찾은 칸만 예비 2곳씩 (동시에)
  if (pending.length && budget > 0) {
    pending.forEach((i) => backups.set(i, [...(backups.get(i) ?? []), ...backupsFor(i, 2)]));
    await query(pending.flatMap((i) => backups.get(i) ?? []));
  }
  pending.forEach((i) => decide(i, 2));

  if (unknownKept.length && mode) {
    notices.push(`구글 리뷰가 아직 적은 동네 가게 ${unknownKept.length}곳(${unknownKept.slice(0, 2).join(", ")}${unknownKept.length > 2 ? " 등" : ""})은 그대로 두었어요`);
  }
  return { notices, calls, swaps };
}
