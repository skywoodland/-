/**
 * 장소 품질 캐시 PlaceStat (2026-12-03, 후보 품질 2단계). 서버 전용.
 *
 * 카카오 장소마다 구글 평점·리뷰 수·가격대·영업시간·영업 상태(+ 선택: 네이버 블로그 글 수)를 30일 동안 재사용해요.
 * - 두 겹: 서버 메모리(같은 인스턴스 안에서 바로) → DB "PlaceStat" 표 (prisma/supabase-upgrade-9.sql)
 * - 표가 아직 없거나 DB가 안 되면 경고 한 번만 남기고 10분 동안 DB를 건너뛰어요 (캐시 없이 예전처럼 동작)
 * - 조회 실패(네트워크 오류)는 저장하지 않아요. '구글에 없음(notFound)'은 저장해요 (동네 가게를 매번 다시 찾지 않게)
 */
import type { OpeningHours } from "@/lib/types";
import { lookupHours, mapLimit, type PlaceHours } from "./places";

/** 캐시에 든 값 = 구글 조회 결과 + 네이버 블로그 글 수 + 받은 시각 */
export interface PlaceStatValue extends PlaceHours {
  naverBlogCount?: number;
  fetchedAt: number;
}

/** 조회에 필요한 장소 정보 (id는 카카오 id, "kakao-" 없이) */
export interface StatPlace {
  id: string;
  name: string;
  address: string;
  x: number;
  y: number;
}

/** verify.ts·테스트에서 바꿔 끼우는 캐시 */
export interface StatCache {
  read(ids: string[]): Promise<Map<string, PlaceStatValue>>;
  write(entries: [string, PlaceHours & { naverBlogCount?: number }][]): Promise<void>;
}

const DAY = 24 * 3600 * 1000;
/** 기본 30일 (PLACE_STAT_TTL_DAYS로 바꿀 수 있어요). 임시 휴업은 금방 바뀌니 7일 */
export const ttlMs = (status?: PlaceHours["status"]) =>
  status === "closedTemporarily" ? 7 * DAY : (Number(process.env.PLACE_STAT_TTL_DAYS) || 30) * DAY;
const fresh = (v: PlaceStatValue, now = Date.now()) => now - v.fetchedAt < ttlMs(v.status);

export const kakaoIdOf = (placeId: string) => placeId.replace(/^kakao-/, "");

/* ------------------------------ 적중률 (측정용) ------------------------------ */

const counters = { hits: 0, misses: 0 };
/** 구글 정보가 필요했던 장소 중 캐시에서 바로 쓴 수(hits)와 새로 조회한 수(misses) */
export const placeStatCounters = () => ({ ...counters });
export const notePlaceStat = (hits: number, misses: number) => {
  counters.hits += hits;
  counters.misses += misses;
};

/* ------------------------------ 메모리 ------------------------------ */

const MEMORY_MAX = 5000;
const memory = new Map<string, PlaceStatValue>();

function remember(id: string, v: PlaceStatValue) {
  memory.delete(id);
  memory.set(id, v);
  // 오래된 것부터 지워요 (Map은 넣은 순서를 지켜요)
  while (memory.size > MEMORY_MAX) memory.delete(memory.keys().next().value!);
}

/** 테스트용: 메모리 캐시·적중 수 비우기 */
export function resetPlaceStatMemory() {
  memory.clear();
  counters.hits = 0;
  counters.misses = 0;
}

/* ------------------------------ DB ------------------------------ */

let dbOffUntil = 0;
const dbUsable = () => !!process.env.DATABASE_URL && Date.now() >= dbOffUntil;
function dbFailed(what: string, e: unknown) {
  dbOffUntil = Date.now() + 10 * 60 * 1000;
  console.warn(`[placeStat] ${what} 실패 → 10분 동안 캐시 없이 진행 (supabase-upgrade-9.sql 실행 필요?)`, e instanceof Error ? e.message : e);
}

type Row = {
  id: string;
  googlePlaceId: string | null;
  rating: number | null;
  reviewCount: number | null;
  priceLevel: number | null;
  openingHours: unknown;
  businessStatus: string;
  notFound: boolean;
  naverBlogCount: number | null;
  fetchedAt: Date;
};
const STATUSES = new Set<PlaceHours["status"]>(["ok", "closedPermanently", "closedTemporarily", "noHours", "notFound"]);

function fromRow(r: Row): PlaceStatValue {
  const status = r.notFound ? "notFound" : STATUSES.has(r.businessStatus as PlaceHours["status"]) ? (r.businessStatus as PlaceHours["status"]) : "ok";
  const hours = r.openingHours && typeof r.openingHours === "object" && Array.isArray((r.openingHours as OpeningHours).periods) ? (r.openingHours as OpeningHours) : undefined;
  return {
    status,
    ...(hours ? { hours } : {}),
    ...(r.rating !== null ? { rating: r.rating, reviews: r.reviewCount ?? 0 } : {}),
    ...(r.googlePlaceId ? { googlePlaceId: r.googlePlaceId } : {}),
    ...(r.priceLevel !== null ? { priceLevel: r.priceLevel } : {}),
    ...(r.naverBlogCount !== null ? { naverBlogCount: r.naverBlogCount } : {}),
    fetchedAt: r.fetchedAt.getTime(),
  };
}

async function readDb(ids: string[]): Promise<Map<string, PlaceStatValue>> {
  const out = new Map<string, PlaceStatValue>();
  if (!ids.length || !dbUsable()) return out;
  try {
    const { db } = await import("./db");
    const since = new Date(Date.now() - ttlMs());
    const rows = (await db().placeStat.findMany({ where: { id: { in: ids }, fetchedAt: { gte: since } } })) as Row[];
    for (const r of rows) {
      const v = fromRow(r);
      if (fresh(v)) out.set(r.id, v);
    }
  } catch (e) {
    dbFailed("읽기", e);
  }
  return out;
}

async function writeDb(entries: [string, PlaceStatValue][]) {
  if (!entries.length || !dbUsable()) return;
  try {
    const { db } = await import("./db");
    const { Prisma } = await import("@/generated/prisma/client");
    // 여러 곳을 한 번에 (INSERT … ON CONFLICT). 네이버 글 수는 새 값이 없으면 예전 값을 지켜요
    const values = entries.map(([id, v]) =>
      Prisma.sql`(${id}, ${v.googlePlaceId ?? null}, ${v.rating ?? null}, ${v.rating !== undefined ? (v.reviews ?? 0) : null}, ${v.priceLevel ?? null},
        ${v.hours ? JSON.stringify(v.hours) : null}::jsonb, ${v.status === "notFound" ? "ok" : v.status}, ${v.status === "notFound"}, ${v.naverBlogCount ?? null}, ${new Date(v.fetchedAt)})`,
    );
    await db().$executeRaw`
      INSERT INTO "PlaceStat" ("id", "googlePlaceId", "rating", "reviewCount", "priceLevel", "openingHours", "businessStatus", "notFound", "naverBlogCount", "fetchedAt")
      VALUES ${Prisma.join(values)}
      ON CONFLICT ("id") DO UPDATE SET
        "googlePlaceId" = EXCLUDED."googlePlaceId", "rating" = EXCLUDED."rating", "reviewCount" = EXCLUDED."reviewCount",
        "priceLevel" = EXCLUDED."priceLevel", "openingHours" = EXCLUDED."openingHours", "businessStatus" = EXCLUDED."businessStatus",
        "notFound" = EXCLUDED."notFound", "naverBlogCount" = COALESCE(EXCLUDED."naverBlogCount", "PlaceStat"."naverBlogCount"),
        "fetchedAt" = EXCLUDED."fetchedAt"`;
  } catch (e) {
    dbFailed("저장", e);
  }
}

/* ------------------------------ 기본 캐시 ------------------------------ */

export const placeStatCache: StatCache = {
  /** 30일(임시 휴업은 7일) 안 된 값만. 메모리에 없는 것만 DB에서 */
  async read(ids) {
    const out = new Map<string, PlaceStatValue>();
    const now = Date.now();
    const rest: string[] = [];
    for (const id of new Set(ids)) {
      const v = memory.get(id);
      if (v && fresh(v, now)) out.set(id, v);
      else rest.push(id);
    }
    const fromDb = await readDb(rest);
    for (const [id, v] of fromDb) {
      remember(id, v);
      out.set(id, v);
    }
    return out;
  },
  async write(entries) {
    const now = Date.now();
    const rows: [string, PlaceStatValue][] = entries.map(([id, h]) => {
      const prev = memory.get(id);
      const v: PlaceStatValue = { ...h, fetchedAt: now };
      if (v.naverBlogCount === undefined && prev?.naverBlogCount !== undefined) v.naverBlogCount = prev.naverBlogCount;
      remember(id, v);
      return [id, v];
    });
    await writeDb(rows);
  },
};

/* ------------------------------ 네이버 블로그 글 수 (선택) ------------------------------ */

export const naverEnabled = () => !!(process.env.NAVER_SEARCH_CLIENT_ID && process.env.NAVER_SEARCH_CLIENT_SECRET);

/** "서울 성동구 성수이로 …" → "성동구" (같은 이름 가게가 많아서 구 이름을 붙여 찾아요) */
const districtOf = (address: string) => address.split(/\s+/).find((w) => /(구|군|시)$/.test(w) && !/^(서울|부산|대구|인천|광주|대전|울산|세종)/.test(w)) ?? "";

/** 네이버 블로그 검색 결과 수 (화제성). 키가 없거나 실패하면 undefined */
export async function naverBlogCount(p: Pick<StatPlace, "name" | "address">): Promise<number | undefined> {
  if (!naverEnabled()) return undefined;
  try {
    const q = `${districtOf(p.address)} ${p.name}`.trim();
    const res = await fetch(`https://openapi.naver.com/v1/search/blog.json?${new URLSearchParams({ query: q, display: "1" })}`, {
      headers: { "X-Naver-Client-Id": process.env.NAVER_SEARCH_CLIENT_ID!, "X-Naver-Client-Secret": process.env.NAVER_SEARCH_CLIENT_SECRET! },
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
    });
    if (!res.ok) return undefined;
    const total = Number(((await res.json()) as { total?: unknown }).total);
    return Number.isFinite(total) && total >= 0 ? total : undefined;
  } catch {
    return undefined;
  }
}

/* ------------------------------ 후보 미리 조회 ------------------------------ */

export interface PrefetchOptions {
  /** 새로 조회할 최대 수 (기본 GOOGLE_PREFETCH_MAX_CALLS 또는 10, 0이면 캐시만 읽어요) */
  maxCalls?: number;
  /** 이 시간(ms)이 지나면 기다리지 않고 받은 것만 돌려줘요 (늦게 온 결과도 캐시에는 저장). 기본 GOOGLE_PREFETCH_TIMEOUT_MS 또는 2500 */
  timeoutMs?: number;
  lookup?: (p: StatPlace) => Promise<PlaceHours>;
  cache?: StatCache;
}

/**
 * 후보들의 품질 정보: 캐시에 있는 건 바로, 없는 곳은 앞에서부터 maxCalls곳만 구글(+네이버)로 미리 조회해 캐시를 채워요.
 * places는 '먼저 조회할 순서'로 줘요 (점수가 높을 것 같은 후보부터).
 */
export async function prefetchPlaceStats(
  places: StatPlace[],
  o: PrefetchOptions = {},
): Promise<{ stats: Map<string, PlaceStatValue>; calls: number; hits: number; late: number }> {
  const cache = o.cache ?? placeStatCache;
  const stats = await cache.read(places.map((p) => p.id));
  const max = o.maxCalls ?? (Number(process.env.GOOGLE_PREFETCH_MAX_CALLS ?? 10) || 0);
  const todo = places.filter((p) => !stats.has(p.id) && Number.isFinite(p.x) && Number.isFinite(p.y)).slice(0, Math.max(0, max));
  const hits = places.filter((p) => stats.has(p.id)).length;
  notePlaceStat(hits, todo.length);
  if (!todo.length) return { stats, calls: 0, hits, late: 0 };

  const lookup = o.lookup ?? ((p: StatPlace) => lookupHours(p));
  type Entry = [string, PlaceHours & { naverBlogCount?: number }];
  const arrived: Entry[] = [];
  const work = mapLimit(todo, 10, async (p) => {
    const [g, n] = await Promise.allSettled([lookup(p), naverBlogCount(p)]);
    if (g.status === "rejected") return; // 실패는 저장하지 않아요
    arrived.push([p.id, { ...g.value, ...(n.status === "fulfilled" && n.value !== undefined ? { naverBlogCount: n.value } : {}) }]);
  }).then(async () => {
    await cache.write(arrived);
    return arrived;
  });
  const timeoutMs = o.timeoutMs ?? (Number(process.env.GOOGLE_PREFETCH_TIMEOUT_MS) || 2500);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const done = await Promise.race([
    work,
    new Promise<undefined>((r) => {
      timer = setTimeout(() => r(undefined), timeoutMs);
    }),
  ]);
  clearTimeout(timer);
  // 늦으면 그때까지 온 것만 쓰고, 나머지는 다 오면 캐시에 저장돼요 (다음 코스·검증 단계에서 씀)
  const got = done ?? [...arrived];
  for (const [id, v] of got) stats.set(id, { ...v, fetchedAt: Date.now() });
  work.catch((e) => console.warn("[placeStat] 미리 조회 저장 실패", e instanceof Error ? e.message : e));
  return { stats, calls: todo.length, hits, late: done ? 0 : todo.length - got.length };
}
