/**
 * 장소 행동 기록·집계 (2026-12-03, 행동 기반 보정 3단계). 서버 전용.
 *
 * - 기록(PlaceEvent): 코스 저장(shown) · 코스 PATCH 때 이전 상태와 비교(swapped_out·removed·won·shown) · 게시(kept·verified·rated)
 * - 집계(PlaceFeedback): 기록을 쓸 때 장소마다 누적 수를 함께 늘려요 (요청마다 다시 세지 않게).
 *   최근 7일 노출은 시간상수 7일 지수 감쇠 값 (꾸준히 노출되면 '최근 7일 노출 수'와 같아요)
 * - 같은 코스·같은 장소·같은 종류는 한 번만 (되돌리기로 왔다 갔다 해도 부풀지 않게)
 * - 필수 장소(fixed)·카카오가 아닌 장소는 기록하지 않아요 (AI 추천이 아니니까)
 * - 표가 없거나 DB가 안 되면 경고 한 번 남기고 10분 동안 건너뛰어요. 실패가 저장·생성을 막지 않아요
 * - 개인정보: userId는 PlaceEvent에만 (선택). 집계·리포트·점수는 장소 단위만 봐요
 */
import type { EditorStop, Place } from "@/lib/types";
import type { FeedbackStat } from "./score";

export const EVENT_TYPES = ["shown", "kept", "swapped_out", "won", "removed", "verified", "rated"] as const;
export type PlaceEventType = (typeof EVENT_TYPES)[number];

export interface PlaceEventInput {
  /** 카카오 id ("kakao-" 없이) */
  placeId: string;
  type: PlaceEventType;
  /** rated: 별점 1~5 */
  value?: number;
  /** 집계 표에 남길 이름·분류 (리포트용) */
  name?: string;
  category?: string;
}

/* ------------------------------ 코스 → 기록 (순수 함수) ------------------------------ */

const sel = (s: EditorStop): Place | undefined => s.options?.[s.selected ?? 0] ?? s.options?.[0];
/** 기록 대상: 카카오 장소이고 필수 장소가 아닌 곳 → 카카오 id */
const kakaoId = (p: Place | undefined) => (p && /^kakao-\d+$/.test(p.id) ? p.id.slice(6) : undefined);
const trackable = (s: EditorStop) => (s.fixed ? undefined : kakaoId(sel(s)));
const ev = (s: EditorStop, type: PlaceEventType, value?: number): PlaceEventInput => {
  const p = sel(s)!;
  return { placeId: kakaoId(p)!, type, ...(value !== undefined ? { value } : {}), name: p.name, category: p.category };
};

/** 새로 만든 코스: 들어간 장소마다 shown */
export function shownEvents(stops: EditorStop[]): PlaceEventInput[] {
  return stops.filter(trackable).map((s) => ev(s, "shown"));
}

/**
 * 코스 PATCH: 이전 상태(DB)와 새 상태를 장소 자리(key)로 맞춰 비교해요.
 * - 같은 자리에서 고른 장소가 바뀜 → 예전 곳 swapped_out, 새 곳 shown (+ 그 자리 '이미 본 후보'가 늘었으면 월드컵 → 새 곳 won)
 * - 같은 장소 그대로인데 '이미 본 후보'가 늘었음 → 월드컵에서 지금 장소가 이김 → won
 *   ([새 후보 받기]도 같은 모양이라 함께 세요: 후보를 보고도 지금 장소를 남겼다는 뜻이라 가점으로 봐도 무리가 없어요)
 * - 자리가 사라짐 → 같은 요청에 새 자리가 생겼으면(다시 짜기) swapped_out, 아니면 removed
 * - 새 자리 → shown
 * - 순서만 바뀐 곳(다른 자리에 같은 장소)은 아무것도 안 남겨요
 */
export function diffCourseEvents(prev: EditorStop[], next: EditorStop[]): PlaceEventInput[] {
  const out: PlaceEventInput[] = [];
  const prevByKey = new Map(prev.map((s) => [s.key, s]));
  const nextKeys = new Set(next.map((s) => s.key));
  const prevIds = new Set(prev.map(trackable).filter(Boolean));
  const nextIds = new Set(next.map(trackable).filter(Boolean));
  const added = next.filter((s) => !prevByKey.has(s.key));

  for (const p of prev) {
    if (nextKeys.has(p.key)) continue;
    const id = trackable(p);
    if (id && !nextIds.has(id)) out.push(ev(p, added.length ? "swapped_out" : "removed"));
  }
  for (const n of next) {
    const p = prevByKey.get(n.key);
    const nid = trackable(n);
    if (!p) {
      if (nid && !prevIds.has(nid)) out.push(ev(n, "shown"));
      continue;
    }
    const pid = trackable(p);
    const seenBefore = new Set(p.seenIds ?? []);
    const cup = (n.seenIds ?? []).some((id) => !seenBefore.has(id));
    if (sel(p)?.id !== sel(n)?.id) {
      if (pid && !nextIds.has(pid)) out.push(ev(p, "swapped_out"));
      if (nid && !prevIds.has(nid)) out.push(ev(n, "shown"));
      if (nid && cup) out.push(ev(n, "won"));
    } else if (nid && cup) {
      out.push(ev(n, "won"));
    }
  }
  return out;
}

/**
 * 게시·인증: 지금 남은 장소 kept, 사진을 올린 장소 verified, 별점을 준 장소 rated(값 포함).
 * ratings는 { 자리 번호: 별점 } (publishMeta.stops에서, 장소 id가 그대로인 것만 넘겨요)
 */
export function publishEvents(stops: EditorStop[], photoIdx: number[], ratings: Record<number, number>): PlaceEventInput[] {
  const out: PlaceEventInput[] = [];
  const photos = new Set(photoIdx);
  stops.forEach((s, i) => {
    if (!trackable(s)) return;
    out.push(ev(s, "kept"));
    if (photos.has(i)) out.push(ev(s, "verified"));
    const r = ratings[i];
    if (typeof r === "number" && r >= 1 && r <= 5) out.push(ev(s, "rated", r));
  });
  return out;
}

/* ------------------------------ 집계 증분 (순수 함수) ------------------------------ */

const DAY = 24 * 3600 * 1000;
/** 최근 노출 감쇠 시간상수 (7일) */
export const RECENT_TAU_MS = 7 * DAY;

/** recentAt 시점 값 → now 시점 값 */
export const decayRecent = (value: number, at: number, now = Date.now()) => value * Math.exp(-Math.max(0, now - at) / RECENT_TAU_MS);

export interface FeedbackRow extends FeedbackStat {
  recentAt: number;
}
export const emptyFeedback = (now = Date.now()): FeedbackRow => ({
  shown: 0,
  kept: 0,
  swapped: 0,
  removed: 0,
  won: 0,
  verified: 0,
  ratingSum: 0,
  ratingCount: 0,
  recentShown7d: 0,
  recentAt: now,
});

/** 기록 묶음 → 장소별 증분 */
export function deltasOf(events: PlaceEventInput[]) {
  const m = new Map<string, FeedbackRow & { name?: string; category?: string }>();
  for (const e of events) {
    const d = m.get(e.placeId) ?? { ...emptyFeedback(0) };
    if (e.name) d.name = e.name;
    if (e.category) d.category = e.category;
    if (e.type === "shown") {
      d.shown++;
      d.recentShown7d++;
    } else if (e.type === "kept") d.kept++;
    else if (e.type === "swapped_out") d.swapped++;
    else if (e.type === "removed") d.removed++;
    else if (e.type === "won") d.won++;
    else if (e.type === "verified") d.verified++;
    else if (e.type === "rated" && typeof e.value === "number") {
      d.ratingSum += e.value;
      d.ratingCount++;
    }
    m.set(e.placeId, d);
  }
  return m;
}

/** 집계 값에 증분 더하기 (최근 노출은 now까지 감쇠한 뒤 더해요) */
export function applyDelta(cur: FeedbackRow | undefined, d: FeedbackStat, now = Date.now()): FeedbackRow {
  const c = cur ?? emptyFeedback(now);
  return {
    shown: c.shown + d.shown,
    kept: c.kept + d.kept,
    swapped: c.swapped + d.swapped,
    removed: c.removed + d.removed,
    won: c.won + d.won,
    verified: c.verified + d.verified,
    ratingSum: c.ratingSum + d.ratingSum,
    ratingCount: c.ratingCount + d.ratingCount,
    recentShown7d: decayRecent(c.recentShown7d, c.recentAt, now) + d.recentShown7d,
    recentAt: now,
  };
}

/** 같은 코스에서 이미 남긴 (장소, 종류)는 빼요. 한 요청 안의 중복도 하나로 */
export function dedupeEvents(events: PlaceEventInput[], existing: { placeId: string; type: string }[]) {
  const seen = new Set(existing.map((e) => `${e.placeId}|${e.type}`));
  return events.filter((e) => {
    const k = `${e.placeId}|${e.type}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/* ------------------------------ 메모리 (DB 없을 때 저장소, 있을 때 10분 캐시) ------------------------------ */

const MEMORY_TTL = 10 * 60 * 1000;
const MEMORY_MAX = 5000;
const memory = new Map<string, { v: FeedbackRow; at: number }>();
function remember(id: string, v: FeedbackRow, at = Date.now()) {
  memory.delete(id);
  memory.set(id, { v, at });
  while (memory.size > MEMORY_MAX) memory.delete(memory.keys().next().value!);
}
/** DB 없이 돌 때 코스별 기록 (중복 방지용) */
const memoryEvents = new Map<string, { placeId: string; type: string }[]>();
/** 테스트·측정용 */
export function resetPlaceFeedbackMemory() {
  memory.clear();
  memoryEvents.clear();
}

/* ------------------------------ DB ------------------------------ */

let dbOffUntil = 0;
const dbConfigured = () => !!process.env.DATABASE_URL;
const dbUsable = () => dbConfigured() && Date.now() >= dbOffUntil;
function dbFailed(what: string, e: unknown) {
  dbOffUntil = Date.now() + 10 * 60 * 1000;
  console.warn(`[placeEvent] ${what} 실패 → 10분 동안 행동 기록 없이 진행 (supabase-upgrade-10.sql 실행 필요?)`, e instanceof Error ? e.message : e);
}

export interface RecordContext {
  courseId: string;
  userId?: string | null;
  /** 코스 지역 (집계 표의 지역 칸, 리포트용) */
  region?: string;
}

/**
 * 기록 + 집계 증분. 실패해도 던지지 않아요 (route에서는 next/server의 after()로 응답 뒤에 돌려요).
 * DB가 없으면(측정 스크립트) 메모리 집계만 늘려요.
 */
export async function recordPlaceEvents(events: PlaceEventInput[], ctx: RecordContext): Promise<number> {
  if (!events.length) return 0;
  const now = Date.now();
  if (!dbConfigured()) {
    const fresh = dedupeEvents(events, memoryEvents.get(ctx.courseId) ?? []);
    memoryEvents.set(ctx.courseId, [...(memoryEvents.get(ctx.courseId) ?? []), ...fresh.map((e) => ({ placeId: e.placeId, type: e.type }))]);
    for (const [id, d] of deltasOf(fresh)) remember(id, applyDelta(memory.get(id)?.v, d, now));
    return fresh.length;
  }
  if (!dbUsable()) return 0;
  try {
    const { db } = await import("./db");
    const { Prisma } = await import("@/generated/prisma/client");
    const prisma = db();
    const existing = await prisma.placeEvent.findMany({ where: { courseId: ctx.courseId }, select: { placeId: true, type: true } });
    const fresh = dedupeEvents(events, existing);
    if (!fresh.length) return 0;
    const deltas = deltasOf(fresh);
    const at = new Date(now);
    const values = [...deltas].map(([id, d]) =>
      Prisma.sql`(${id}, ${d.name?.slice(0, 80) ?? null}, ${d.category?.slice(0, 120) ?? null}, ${ctx.region?.slice(0, 62) ?? null},
        ${d.shown}, ${d.kept}, ${d.swapped}, ${d.removed}, ${d.won}, ${d.verified}, ${d.ratingSum}, ${d.ratingCount}, ${d.recentShown7d}, ${at}, ${at})`,
    );
    await prisma.$transaction([
      prisma.placeEvent.createMany({
        data: fresh.map((e) => ({ placeId: e.placeId, courseId: ctx.courseId, userId: ctx.userId ?? null, type: e.type, value: e.value ?? null })),
      }),
      // 최근 노출: 예전 값을 지금까지 감쇠한 뒤 더해요 (604800초 = 7일)
      prisma.$executeRaw`
        INSERT INTO "PlaceFeedback" ("id", "name", "category", "region", "shownCount", "keptCount", "swappedCount", "removedCount", "wonCount",
          "verifiedCount", "ratingSum", "ratingCount", "recentShown7d", "recentAt", "updatedAt")
        VALUES ${Prisma.join(values)}
        ON CONFLICT ("id") DO UPDATE SET
          "name" = COALESCE(EXCLUDED."name", "PlaceFeedback"."name"),
          "category" = COALESCE(EXCLUDED."category", "PlaceFeedback"."category"),
          "region" = COALESCE(EXCLUDED."region", "PlaceFeedback"."region"),
          "shownCount" = "PlaceFeedback"."shownCount" + EXCLUDED."shownCount",
          "keptCount" = "PlaceFeedback"."keptCount" + EXCLUDED."keptCount",
          "swappedCount" = "PlaceFeedback"."swappedCount" + EXCLUDED."swappedCount",
          "removedCount" = "PlaceFeedback"."removedCount" + EXCLUDED."removedCount",
          "wonCount" = "PlaceFeedback"."wonCount" + EXCLUDED."wonCount",
          "verifiedCount" = "PlaceFeedback"."verifiedCount" + EXCLUDED."verifiedCount",
          "ratingSum" = "PlaceFeedback"."ratingSum" + EXCLUDED."ratingSum",
          "ratingCount" = "PlaceFeedback"."ratingCount" + EXCLUDED."ratingCount",
          "recentShown7d" = "PlaceFeedback"."recentShown7d"
            * exp(-GREATEST(0, EXTRACT(EPOCH FROM (EXCLUDED."recentAt" - "PlaceFeedback"."recentAt"))) / 604800.0)
            + EXCLUDED."recentShown7d",
          "recentAt" = EXCLUDED."recentAt",
          "updatedAt" = EXCLUDED."updatedAt"`,
    ]);
    // 이 인스턴스 캐시에 있는 곳은 바로 반영
    for (const [id, d] of deltas) {
      const m = memory.get(id);
      if (m) remember(id, applyDelta(m.v, d, now), m.at);
    }
    return fresh.length;
  } catch (e) {
    dbFailed("기록", e);
    return 0;
  }
}

type Row = {
  id: string;
  shownCount: number;
  keptCount: number;
  swappedCount: number;
  removedCount: number;
  wonCount: number;
  verifiedCount: number;
  ratingSum: number;
  ratingCount: number;
  recentShown7d: number;
  recentAt: Date;
};
const fromRow = (r: Row): FeedbackRow => ({
  shown: r.shownCount,
  kept: r.keptCount,
  swapped: r.swappedCount,
  removed: r.removedCount,
  won: r.wonCount,
  verified: r.verifiedCount,
  ratingSum: r.ratingSum,
  ratingCount: r.ratingCount,
  recentShown7d: r.recentShown7d,
  recentAt: r.recentAt.getTime(),
});

/** 행동 보정을 끄는 스위치 (PLACE_FEEDBACK=off) */
export const feedbackEnabled = () => process.env.PLACE_FEEDBACK !== "off";

/**
 * 후보들의 행동 집계 (카카오 id → 값, 최근 노출은 지금 시점으로 감쇠). 기록이 없는 곳은 빠져요.
 * 메모리 10분 → DB. DB가 없으면 메모리만.
 */
export async function readPlaceFeedback(ids: string[]): Promise<Map<string, FeedbackStat>> {
  const out = new Map<string, FeedbackStat>();
  if (!feedbackEnabled() || !ids.length) return out;
  const now = Date.now();
  const toStat = (v: FeedbackRow): FeedbackStat => ({ ...v, recentShown7d: decayRecent(v.recentShown7d, v.recentAt, now) });
  const rest: string[] = [];
  for (const id of new Set(ids)) {
    const m = memory.get(id);
    if (m && (!dbConfigured() || now - m.at < MEMORY_TTL)) out.set(id, toStat(m.v));
    else rest.push(id);
  }
  if (!rest.length || !dbUsable()) return out;
  try {
    const { db } = await import("./db");
    const rows = (await db().placeFeedback.findMany({ where: { id: { in: rest } } })) as Row[];
    for (const r of rows) {
      const v = fromRow(r);
      remember(r.id, v, now);
      out.set(r.id, toStat(v));
    }
  } catch (e) {
    dbFailed("읽기", e);
  }
  return out;
}
