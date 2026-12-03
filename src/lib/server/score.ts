/**
 * 후보 장소 점수 + 칸별 shortlist (2026-12-03, 후보 품질 2단계). 서버 전용, 순수 함수.
 *
 * 점수(0~1 근처) = 품질 + 취향 적합도 + 동선 + 화제성 − 개인 기록 감점 + 행동 점수 − 노출 패널티
 * - 행동 점수·노출 패널티(3단계, 2026-12-03): 모든 사용자의 장소 행동 집계(PlaceFeedback)로 보정. 가중치는 BEHAVIOR 한 곳에
 * - 품질: 구글 평점을 베이지안 평균 (v·R + m·C)/(v+m)으로 줄이고(리뷰 2개에 5.0점이 1등 하지 않게), 리뷰 수는 log로 보정.
 *   값이 없는 곳(구글에 없음·리뷰 5개 미만)은 0.5 = 중간값 → 동네 가게가 불리하지 않아요
 * - 가게 고르는 기준(ratingMode)마다 가중치가 달라요. '숨은 로컬'은 리뷰가 많은 곳(300개 넘음)을 감점
 * - 놀거리(공원·전시)는 평점 의미가 약해 품질 가중치를 절반으로
 *
 * 칸별 shortlist: 뼈대 칸마다 같은 종류 후보를 점수 소프트맥스(온도 조절, 시드 난수)로 3~5곳 뽑아요.
 * 높은 점수일수록 잘 뽑히지만, 매번 1등만 나오지 않게(다양성 1단계 유지).
 */
import type { RatingMode, TasteDetail } from "@/lib/taste";
import { haversineMeters, type SlotType } from "@/lib/itinerary";
import type { BlueprintSlot } from "./blueprint";
import type { KakaoPlace } from "./kakao";
import type { PlaceHours } from "./places";
import type { Rng } from "./rng";
import { LIKE_FAMILY, activityKind, foodFamily } from "./tasteRules";

/** 점수에 쓰는 구글·네이버 정보 (PlaceStat 캐시 값) */
export interface QualityStat {
  status?: PlaceHours["status"];
  rating?: number;
  reviews?: number;
  naverBlogCount?: number;
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const NEUTRAL = 0.5;

/* ------------------------------ 품질 ------------------------------ */

/** 베이지안 평균 평점: 리뷰가 적을수록 전체 평균 C 쪽으로 당겨요 */
export function bayesianRating(rating: number, reviews: number, C = 4.0, m = 20) {
  const v = Math.max(0, reviews);
  return (v * rating + m * C) / (v + m);
}

/** 기준마다 사전 리뷰 수 m (클수록 리뷰가 많아야 높은 평점을 믿어요) */
const PRIOR_M: Record<RatingMode, number> = { any: 20, high: 20, proven: 60, hidden: 10 };
/** 리뷰 수 정규화: 1000개 ≈ 1 */
const volumeOf = (v: number) => clamp(Math.log10(1 + v) / 3);

/** 품질 0~1. 값이 없거나(구글에 없음·리뷰 5개 미만) 판단할 수 없으면 0.5 */
export function qualityPart(stat: QualityStat | undefined, mode: RatingMode = "any"): number {
  if (!stat || stat.status === "notFound" || typeof stat.rating !== "number" || (stat.reviews ?? 0) < 5) return NEUTRAL;
  const v = stat.reviews ?? 0;
  const b = bayesianRating(stat.rating, v, 4.0, PRIOR_M[mode]);
  // 4.15 ≈ 중간(0.5), 3.6 이하 0, 4.7 이상 1
  const r = clamp((b - 3.6) / 1.1);
  const vol = volumeOf(v);
  switch (mode) {
    case "high":
      return clamp(0.9 * r + 0.1 * vol);
    case "proven":
      return clamp(0.6 * r + 0.4 * vol);
    case "hidden": {
      // 리뷰 10~300개는 그대로, 300개를 넘으면 많을수록 감점 (1000개 ≈ -0.33, 3000개 ≈ -0.5)
      const crowd = v > 300 ? Math.min(0.5, 0.2 + 0.25 * Math.log10(v / 300)) : 0;
      return clamp(r - crowd);
    }
    default:
      return clamp(0.85 * r + 0.15 * vol);
  }
}

/** 화제성(네이버 블로그 글 수) 0~1. 없으면 0.5. '숨은 로컬'은 글이 많을수록 낮게 */
export function buzzPart(stat: QualityStat | undefined, mode: RatingMode = "any"): number {
  if (typeof stat?.naverBlogCount !== "number") return NEUTRAL;
  const b = clamp(Math.log10(1 + stat.naverBlogCount) / Math.log10(5001));
  return mode === "hidden" ? 1 - b : b;
}

/* ------------------------------ 취향 적합도 ------------------------------ */

/** 취미 id → 그 취미에 맞는 장소 (카테고리·이름) */
const HOBBY_RE: Record<string, RegExp> = {
  exhibit: /전시|미술관|갤러리|아트/,
  shop: /소품|편집숍|편집샵|잡화|문구|팬시|인테리어/,
  bookstore: /서점|책방|북스/,
  craft: /공방|체험|클래스|공예|도자기|향수|캔들/,
  game: /방탈출|보드게임|보드카페|오락|VR/,
  park: /공원|산책|숲|정원|수목원|식물원|둘레길|호수|강변|한강/,
  show: /영화|시네마|CGV|메가박스|공연|극장|뮤지컬|연극/,
  sports: /클라이밍|볼링|당구|스크린|탁구|스케이트|스포츠/,
  spa: /스파|찜질|사우나|마사지|온천/,
  lp: /LP|만화카페|레코드/,
};
/** 고기·해산물집도 한식으로 느껴져요 (한식을 좋아하면 절반쯤 맞음) */
const KOREAN_LIKE = new Set(["고기", "해산물"]);

export function tastePart(k: Pick<KakaoPlace, "name" | "categoryName" | "slot">, t: TasteDetail | undefined, slot?: BlueprintSlot): number {
  const text = `${k.categoryName} ${k.name}`;
  if (k.slot === "MEAL") {
    const likes = (t?.likeFoods ?? []).map((l) => LIKE_FAMILY[l]).filter(Boolean);
    if (!likes.length) return NEUTRAL;
    const fam = foodFamily(k);
    if (fam === likes[0]) return 1;
    if (fam === likes[1]) return 0.85;
    if (likes.includes("한식") && KOREAN_LIKE.has(fam)) return 0.65;
    return fam === "기타" ? 0.45 : 0.3;
  }
  if (k.slot === "CAFE") {
    if (t?.swipes.cafe === "A") return /디저트|베이커리|제과|케이크|빵/.test(text) ? 0.85 : NEUTRAL;
    if (t?.swipes.cafe === "B") return /북카페|로스터리|찻집|전통차|티룸|조용/.test(text) ? 0.85 : NEUTRAL;
    return NEUTRAL;
  }
  if (k.slot === "ACTIVITY") {
    const hobbies = t?.hobbies ?? [];
    const hobby = !hobbies.length ? NEUTRAL : hobbies.some((h) => HOBBY_RE[h]?.test(text)) ? 1 : 0.35;
    // 칸 성격(오래 머무는 활동·산책)과 맞는지
    const want = slot?.activity;
    if (!want || want === "any") return hobby;
    const fit = activityKind(k) === want ? 1 : 0.3;
    return (hobby + fit) / 2;
  }
  return NEUTRAL;
}

/* ------------------------------ 동선 ------------------------------ */

/** 기준점(필수 장소가 있으면 가장 가까운 필수 장소, 없으면 검색 중심)에서 가까울수록 1, 검색 반경 밖이면 0 */
export function routePart(k: { x: number; y: number }, anchors: { x: number; y: number }[], radius: number): number {
  if (!anchors.length || !(radius > 0)) return NEUTRAL;
  const d = Math.min(...anchors.map((a) => haversineMeters(a, k)));
  return clamp(1 - d / radius);
}

/* ------------------------------ 행동 보정 (3단계) ------------------------------ */

/** 장소 행동 집계 (PlaceFeedback, 최근 노출은 지금 시점으로 감쇠한 값) */
export interface FeedbackStat {
  shown: number;
  kept: number;
  swapped: number;
  removed: number;
  won: number;
  verified: number;
  ratingSum: number;
  ratingCount: number;
  /** 최근 7일 노출 (시간상수 7일 감쇠) */
  recentShown7d: number;
}

/**
 * 행동 보정 가중치 — 여기 한 곳에서 조절해요 (2026-12-03).
 * 비율은 모두 가상 표본(prior)으로 당겨서, 표본이 적은 곳은 영향이 작아요.
 */
export const BEHAVIOR = {
  /** 가상 표본 수: 노출이 이만큼 쌓여야 실제 비율이 절반쯤 반영돼요 */
  prior: 10,
  /** 사전 비율 (기록이 없을 때 이렇게 본다고 가정) */
  keepPrior: 0.3,
  swapPrior: 0.2,
  /** 빼기는 바꾸기의 절반 무게로 감점 (일정이 빡빡해서 뺀 경우도 많아서) */
  removedWeight: 0.5,
  /** 별점: 사전 평균 4.0, 가상 별점 3개 */
  ratingPrior: 4.0,
  ratingPriorN: 3,
  /** 항목별 최대 영향 (점수 단위, 전체 점수는 0~1 근처) */
  keep: 0.05,
  won: 0.04,
  verified: 0.03,
  rating: 0.05,
  swap: 0.08,
  /** 행동 점수 합의 상한 (±) */
  cap: 0.1,
  /** 노출 패널티: 최근 7일 노출이 free회를 넘으면 1회당 per씩, 최대 max */
  exposureFree: 3,
  exposurePer: 0.005,
  exposureMax: 0.05,
};

/**
 * 행동 점수 (기록이 없으면 0, −cap~+cap).
 * ① 끝까지 남음(kept)·월드컵 우승·사진 인증은 가점만 (사전 비율보다 높을 때)
 * ② 바꾸기·빼기 비율이 사전 비율보다 높으면 감점
 * ③ 게시 별점은 사전 평균 4.0 기준 위아래 (가상 별점 3개로 당겨요)
 */
export function behaviorPart(f: FeedbackStat | undefined, b = BEHAVIOR): number {
  if (!f || (f.shown <= 0 && f.ratingCount <= 0)) return 0;
  const n = Math.max(0, f.shown) + b.prior;
  const keepRate = (f.kept + b.prior * b.keepPrior) / n;
  const keep = clamp((keepRate - b.keepPrior) / (1 - b.keepPrior));
  const won = clamp(f.won / n);
  const verified = clamp(f.verified / n);
  const swapRate = (f.swapped + b.removedWeight * f.removed + b.prior * b.swapPrior) / n;
  const swap = clamp((swapRate - b.swapPrior) / (1 - b.swapPrior));
  const avgRating = (f.ratingSum + b.ratingPriorN * b.ratingPrior) / (f.ratingCount + b.ratingPriorN);
  const rating = clamp((avgRating - b.ratingPrior) / 1, -1, 1);
  const total = b.keep * keep + b.won * won + b.verified * verified + b.rating * rating - b.swap * swap;
  return clamp(total, -b.cap, b.cap);
}

/** 노출 패널티 (0 이상): 최근 7일 노출이 많은 곳을 살짝 내려 인기 몇 곳 쏠림을 막아요 */
export function exposurePenalty(f: FeedbackStat | undefined, b = BEHAVIOR): number {
  const r = f?.recentShown7d ?? 0;
  return clamp((r - b.exposureFree) * b.exposurePer, 0, b.exposureMax);
}

/* ------------------------------ 합치기 ------------------------------ */

export interface Weights {
  quality: number;
  taste: number;
  route: number;
  buzz: number;
}
/** 기준을 고르지 않으면 취향·동선 위주, 평점 기준을 고르면 품질 위주 */
export const WEIGHTS: Record<RatingMode, Weights> = {
  any: { quality: 0.35, taste: 0.35, route: 0.25, buzz: 0.05 },
  high: { quality: 0.45, taste: 0.3, route: 0.2, buzz: 0.05 },
  proven: { quality: 0.45, taste: 0.25, route: 0.2, buzz: 0.1 },
  hidden: { quality: 0.45, taste: 0.3, route: 0.2, buzz: 0.05 },
};
/** 지난 코스에 들어간 곳 (1단계 개인 기록) */
export const HISTORY_PENALTY = 0.12;
/** 직접 입력 요청으로 찾은 곳 */
export const REQUEST_BONUS = 0.15;

export interface ScoreContext {
  taste?: TasteDetail;
  /** 동선 기준점: 필수 장소들, 없으면 검색 중심 */
  anchors: { x: number; y: number }[];
  /** 검색 반경(m) */
  radius: number;
  /** 카카오 id → 품질 정보 (PlaceStat) */
  stats?: Map<string, QualityStat>;
  /** 지난 코스에 들어간 카카오 id */
  avoidIds?: Set<string>;
  /** 카카오 id → 행동 집계 (PlaceFeedback, 3단계). 없으면 행동 보정 없음 */
  feedback?: Map<string, FeedbackStat>;
}

export interface PlaceScore {
  total: number;
  quality: number;
  taste: number;
  route: number;
  buzz: number;
  /** 행동 점수 (−0.1~+0.1, 기록 없으면 0) */
  behavior: number;
  /** 노출 패널티 (0~0.05) */
  exposure: number;
  /** 폐업·임시 휴업으로 알려진 곳 (shortlist에서 빼요) */
  closed: boolean;
}

export function scorePlace(k: KakaoPlace, ctx: ScoreContext, slot?: BlueprintSlot): PlaceScore {
  const mode = ctx.taste?.ratingMode ?? "any";
  const stat = ctx.stats?.get(k.id);
  const w = { ...WEIGHTS[mode] };
  if (k.slot === "ACTIVITY") {
    // 공원·전시는 평점 의미가 약해요 → 품질 가중치 절반은 취향으로
    w.taste += w.quality / 2;
    w.quality /= 2;
  }
  const quality = qualityPart(stat, mode);
  const taste = tastePart(k, ctx.taste, slot);
  const route = routePart(k, ctx.anchors, ctx.radius);
  const buzz = buzzPart(stat, mode);
  let total = w.quality * quality + w.taste * taste + w.route * route + w.buzz * buzz;
  if (ctx.avoidIds?.has(k.id)) total -= HISTORY_PENALTY;
  if (k.requested) total += REQUEST_BONUS;
  const fb = ctx.feedback?.get(k.id);
  const behavior = behaviorPart(fb);
  const exposure = exposurePenalty(fb);
  total += behavior - exposure;
  const closed = stat?.status === "closedPermanently" || stat?.status === "closedTemporarily";
  return { total: closed ? -1 : total, quality, taste, route, buzz, behavior, exposure, closed };
}

/* ------------------------------ 소프트맥스 샘플링 ------------------------------ */

/**
 * 점수 소프트맥스로 k개 비복원 추출. 온도가 낮을수록 1등 위주, 높을수록 고르게.
 * penalize(picked, cand)가 0~1을 돌려주면 그만큼 남은 후보의 가중치를 곱해요 (같은 계열이 한 칸에 몰리지 않게)
 */
export function softmaxSample<T>(
  items: { item: T; score: number }[],
  k: number,
  temperature: number,
  rng: Rng,
  penalize?: (picked: T, cand: T) => number,
): T[] {
  const left = items.map((x) => ({ ...x }));
  const max = Math.max(...left.map((x) => x.score));
  const T = Math.max(1e-3, temperature);
  const weight = left.map((x) => Math.exp((x.score - max) / T));
  const out: T[] = [];
  while (out.length < k && left.length) {
    const sum = weight.reduce((a, b) => a + b, 0);
    let u = rng() * sum;
    let i = 0;
    while (i < left.length - 1 && u >= weight[i]) u -= weight[i++];
    const [pick] = left.splice(i, 1);
    weight.splice(i, 1);
    out.push(pick.item);
    if (penalize) left.forEach((x, j) => (weight[j] *= penalize(pick.item, x.item)));
  }
  return out;
}

/* ------------------------------ 칸별 shortlist ------------------------------ */

export interface Shortlist {
  slot: BlueprintSlot;
  places: KakaoPlace[];
}

export interface ShortlistOptions {
  /** 칸마다 후보 수 (기본 COURSE_SHORTLIST_SIZE 또는 4, 3~5) */
  size?: number;
  /** 소프트맥스 온도 (기본 COURSE_SHORTLIST_TEMP 또는 0.08) */
  temperature?: number;
}

const slotKey = (k: KakaoPlace) => (k.slot === "MEAL" ? `MEAL:${foodFamily(k)}` : k.slot === "ACTIVITY" ? `ACT:${activityKind(k)}` : k.slot);

/**
 * 뼈대 칸마다 같은 종류 후보 중 점수 소프트맥스로 3~5곳.
 * - 한 후보는 한 칸에만 (모자랄 때만 다른 칸 후보와 겹쳐요)
 * - 놀거리 칸이 '오래 머무는 활동'·'산책'이면 그 성격 후보를 먼저 (모자라면 놀거리 전체)
 * - 한 칸 안에서 같은 식사 계열·같은 놀거리 성격이 몰리지 않게 뽑을 때마다 가중치를 낮춰요
 * - 폐업·휴업으로 알려진 곳은 빼요 (그것뿐이면 그대로)
 */
export function buildShortlists(
  slots: BlueprintSlot[],
  candidates: KakaoPlace[],
  ctx: ScoreContext,
  rng: Rng,
  o: ShortlistOptions = {},
): Shortlist[] {
  const size = Math.round(clamp(o.size ?? (Number(process.env.COURSE_SHORTLIST_SIZE) || 4), 3, 5));
  const temperature = o.temperature ?? (Number(process.env.COURSE_SHORTLIST_TEMP) || 0.08);
  const taken = new Set<string>();
  return slots.map((slot) => {
    const sameType = candidates.filter((k) => k.slot === (slot.type as SlotType));
    const want = slot.type === "ACTIVITY" && slot.activity && slot.activity !== "any" ? slot.activity : undefined;
    const fitting = want ? sameType.filter((k) => activityKind(k) === want) : sameType;
    let pool = (fitting.length >= 3 ? fitting : sameType).filter((k) => !taken.has(k.id));
    if (pool.length < 3) pool = fitting.length >= 3 ? fitting : sameType;
    const scored = pool.map((k) => ({ item: k, score: scorePlace(k, ctx, slot).total }));
    const open = scored.filter((x) => x.score >= 0);
    const picked = softmaxSample(open.length ? open : scored, size, temperature, rng, (a, b) => (slotKey(a) === slotKey(b) ? 0.5 : 1));
    picked.forEach((k) => taken.add(k.id));
    return { slot, places: picked };
  });
}

/**
 * 미리 조회할 순서: 칸마다 돌아가며 그 종류의 점수(품질 빼고) 높은 후보부터.
 * 구글 미리 조회는 이 순서 앞쪽 몇 곳만 해요.
 */
export function prefetchOrder(slots: BlueprintSlot[], candidates: KakaoPlace[], ctx: ScoreContext): KakaoPlace[] {
  const noStats = { ...ctx, stats: undefined };
  const byType = new Map<string, KakaoPlace[]>();
  for (const k of candidates) byType.set(k.slot, [...(byType.get(k.slot) ?? []), k]);
  for (const [t, list] of byType) {
    const s = new Map(list.map((k) => [k.id, scorePlace(k, noStats).total]));
    byType.set(t, [...list].sort((a, b) => s.get(b.id)! - s.get(a.id)!));
  }
  const order: KakaoPlace[] = [];
  const types = slots.length ? slots.map((s) => s.type as string) : [...byType.keys()];
  for (let guard = 0; guard < candidates.length && order.length < candidates.length; guard++) {
    let moved = false;
    for (const t of types) {
      const next = byType.get(t)?.shift();
      if (next) {
        order.push(next);
        moved = true;
      }
    }
    if (!moved) break;
  }
  // 칸에 없는 종류(뼈대에 없는 술집 등)는 맨 뒤
  for (const list of byType.values()) order.push(...list);
  return order;
}
