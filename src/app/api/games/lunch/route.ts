/**
 * 미니 게임용 근처 식당 (로그인 없이)
 * GET /api/games/lunch?x=&y=&r=1000[&avoid=spicy,raw] → 점심 뽑기 기계의 공: 반경 안 식당 (카카오 음식점 카테고리 3쪽, 술집 빼기)
 * GET /api/games/lunch?x=&y=&r=1000&q=김치찌개        → 고른 메뉴의 근처 가게 (식당·카페, 가까운 순, 없으면 3km까지)
 * 응답 { places: GamePlace[] }. 직장인 추천 글 수(OfficePlace)를 함께 붙여요 (표가 없어도 동작).
 * 같은 좌표(100m)·반경·검색어는 서버 메모리에 10분 보관해요.
 */
import { NextResponse } from "next/server";
import type { GamePlace } from "@/lib/games";
import { haversineMeters } from "@/lib/itinerary";
import { officeCategoryOf, officeKindOf } from "@/lib/office";
import { db } from "@/lib/server/db";
import { category, isNotDestination, keywordPage, type KakaoPlace } from "@/lib/server/kakao";
import { parseCenter, parseRadius } from "@/lib/server/office";
import { jsonError } from "@/lib/server/session";
import { avoidHit } from "@/lib/server/tasteRules";
import { shortCategory } from "@/lib/server/toPlace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TTL_MS = 10 * 60_000;
const MAX_CACHE = 300;
const cache = new Map<string, { at: number; places: GamePlace[] }>();
const AVOID_IDS = new Set(["seafood", "raw", "spicy", "herb", "offal", "meat", "dairy", "greasy"]);

export async function GET(req: Request) {
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key) return jsonError(500, "KAKAO_REST_API_KEY가 설정되지 않았어요", "MISSING_KEYS");
  const q = new URL(req.url).searchParams;
  const raw = parseCenter(q);
  if (!raw) return jsonError(400, "기준 위치를 먼저 골라 주세요", "NO_CENTER");
  // 100m 단위로만 써요
  const center = { x: Math.round(raw.x * 1000) / 1000, y: Math.round(raw.y * 1000) / 1000 };
  const radius = parseRadius(q);
  const text = (q.get("q") ?? "").replace(/\s+/g, " ").trim().slice(0, 30);
  const avoid = (q.get("avoid") ?? "").split(",").filter((a) => AVOID_IDS.has(a)).sort();

  const cacheKey = `${center.x},${center.y},${radius},${text},${avoid.join(".")}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < TTL_MS) return NextResponse.json({ places: hit.places });

  try {
    const found = text ? await searchMenu(key, text, center, radius) : await sweepRestaurants(key, center, radius, avoid);
    const places = await withRecs(found);
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value as string);
    cache.set(cacheKey, { at: Date.now(), places });
    return NextResponse.json({ places });
  } catch (e) {
    console.error("[games/lunch]", e);
    return jsonError(502, "근처 가게를 찾지 못했어요. 잠시 뒤 다시 시도해 주세요");
  }
}

type Center = { x: number; y: number };

function toGamePlace(p: KakaoPlace, center: Center): GamePlace | null {
  const kind = officeKindOf(p.groupCode, p.categoryName);
  if (!kind || isNotDestination(p)) return null;
  return {
    id: p.id,
    name: p.name,
    category: shortCategory(p.categoryName, p.name),
    officeCategory: officeCategoryOf(kind, p.categoryName),
    x: p.x,
    y: p.y,
    distance: Math.round(haversineMeters(center, p)),
    url: p.url,
    recs: 0,
  };
}

const dedupe = (list: (GamePlace | null)[]) => {
  const seen = new Set<string>();
  return list.filter((p): p is GamePlace => !!p && !seen.has(p.id) && !!seen.add(p.id));
};

/** 점심 뽑기 기계: 반경 안 음식점 카테고리 3쪽 (최대 45곳), 술집·카페·제외 음식은 빼요 */
async function sweepRestaurants(key: string, center: Center, radius: number, avoid: string[]) {
  const pages = await Promise.all([1, 2, 3].map((page) => category(key, "FD6", { ...center, radius, page })));
  return dedupe(
    pages
      .flat()
      .filter((p) => !avoid.length || !avoidHit(p, avoid))
      .map((p) => toGamePlace(p, center))
      .filter((p) => p?.officeCategory !== "카페"),
  ).filter((p) => p.distance <= radius + 50);
}

/** 고른 메뉴의 근처 가게: 반경 안 → 모자라면 3km까지, 가까운 순 */
async function searchMenu(key: string, text: string, center: Center, radius: number) {
  const run = async (r: number) => {
    const [a, b] = await Promise.all([
      keywordPage(key, text, { ...center, radius: r, sort: "accuracy", size: 15 }),
      keywordPage(key, text, { ...center, radius: r, sort: "distance", size: 15 }),
    ]);
    return dedupe([...a.places, ...b.places].map((p) => toGamePlace(p, center)));
  };
  let list = await run(radius);
  if (list.length < 3 && radius < 3000) list = dedupe([...list, ...(await run(3000))]);
  return list.sort((p, q) => p.distance - q.distance).slice(0, 20);
}

/** 직장인 점심 추천 글 수 붙이기 (표가 없거나 DB가 없으면 0) */
async function withRecs(list: GamePlace[]) {
  if (!list.length || !process.env.DATABASE_URL) return list;
  try {
    const rows = await db().officePlace.findMany({ where: { id: { in: list.map((p) => p.id) } }, select: { id: true, postCount: true } });
    const by = new Map(rows.map((r) => [r.id, r.postCount]));
    return list.map((p) => ({ ...p, recs: by.get(p.id) ?? 0 }));
  } catch {
    return list;
  }
}
