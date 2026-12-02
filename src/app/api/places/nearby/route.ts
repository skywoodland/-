/**
 * 코스에 장소 하나 더 넣기 (편집 화면의 [+ 다른 장소 넣기] → 카테고리 선택)
 * POST /api/places/nearby { category, x, y, day, start, end, excludeIds, profileId }
 * - 앞뒤 장소 사이 근처에서 그 카테고리의 실제 매장을 카카오 로컬로 찾아요 (AI 없음)
 * - 제외 음식은 내 프로필 기준으로 빼고, 영업시간 키가 있으면 그 요일에 쉬는 곳은 빼고 여는 곳을 앞으로
 */
import { NextResponse } from "next/server";
import { DAYS } from "@/lib/mock";
import { addCategoryOf, type NearbyRequest } from "@/lib/addPlace";
import { openStatus } from "@/lib/hours";
import { haversineMeters } from "@/lib/itinerary";
import { readStoredTaste } from "@/lib/taste";
import type { Place } from "@/lib/types";
import { db } from "@/lib/server/db";
import { fillHours, isOffDay, toPlace } from "@/lib/server/engine";
import { CourseGenError } from "@/lib/server/errors";
import { keyword, type KakaoPlace } from "@/lib/server/kakao";
import { placesEnabled } from "@/lib/server/places";
import { jsonError, withUser } from "@/lib/server/session";
import { avoidHit } from "@/lib/server/tasteRules";
import { readJson } from "@/lib/server/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const WANT = 5;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function validate(b: Record<string, unknown>): NearbyRequest | string {
  const category = str(b.category, 20);
  if (!addCategoryOf(category)) return "카테고리가 올바르지 않아요";
  const x = num(b.x);
  const y = num(b.y);
  if (x === undefined || y === undefined) return "위치가 올바르지 않아요";
  const day = str(b.day, 1);
  if (!DAYS.includes(day)) return "요일이 올바르지 않아요";
  const excludeIds = Array.isArray(b.excludeIds) ? b.excludeIds.map((v) => str(v, 60)).filter(Boolean).slice(0, 80) : [];
  return { category, x, y, day, start: num(b.start) ?? 720, end: num(b.end) ?? 780, excludeIds, profileId: str(b.profileId, 40) || undefined };
}

export const POST = withUser<unknown>(async (user, _ctx, request) => {
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key) return jsonError(500, "KAKAO_REST_API_KEY가 설정되지 않았어요", "MISSING_KEYS");
  const b = await readJson(request, 16 * 1024);
  if (!b) return jsonError(400, "요청 형식이 올바르지 않아요");
  const req = validate(b);
  if (typeof req === "string") return jsonError(400, req);
  const cat = addCategoryOf(req.category)!;

  let avoid: string[] = [];
  if (req.profileId) {
    const profile = await db().profile.findFirst({ where: { id: req.profileId, userId: user.id } });
    if (profile) avoid = readStoredTaste(profile.tasteCards).taste.avoidFoods ?? [];
  }

  try {
    const near = { x: req.x, y: req.y, sort: "distance" as const };
    // 가까운 곳 먼저, 부족하면 조금 더 넓게
    let found = await keyword(key, cat.query, { ...near, radius: 1500 });
    if (found.length < WANT) found = [...found, ...(await keyword(key, cat.query, { ...near, radius: 4000 }))];

    const used = new Set(req.excludeIds.map((id) => id.replace(/^kakao-/, "")));
    const fits = (k: KakaoPlace) => {
      if (used.has(k.id) || !Number.isFinite(k.x) || !Number.isFinite(k.y)) return false;
      if (cat.bucket && k.bucket !== cat.bucket) return false;
      if (cat.slot && k.slot !== cat.slot) return false;
      if (!cat.slot && k.slot === "BAR" && cat.id !== "play") return false; // 음식점·카페에 술집이 섞이지 않게
      if (avoid.length && avoidHit(k, avoid)) return false;
      return true;
    };
    const places: Place[] = [];
    for (const k of found) {
      if (places.length >= WANT + 3) break; // 영업시간으로 몇 곳 빠질 수 있어 조금 넉넉히
      if (!fits(k)) continue;
      used.add(k.id);
      const p = toPlace(k);
      p.reason = `직접 고른 '${cat.label}' 카테고리에서 찾은 근처 장소예요.`;
      places.push(p);
    }

    let out = places;
    if (placesEnabled() && places.length) {
      const { status } = await fillHours(places);
      const rank = (x: Place) => ({ open: 0, unknown: 1, outsideHours: 2, closedDay: 3 })[openStatus(x, req.day, req.start, req.end)];
      const dist = (x: Place) => haversineMeters({ x: req.x, y: req.y }, { x: x.x!, y: x.y! });
      out = places
        .filter((x) => !isOffDay(x, status.get(x.id), req.day, req.start, req.end))
        .sort((a, b) => rank(a) - rank(b) || dist(a) - dist(b));
    }
    return NextResponse.json({ places: out.slice(0, WANT) });
  } catch (e) {
    if (e instanceof CourseGenError) return jsonError(e.status, e.message, e.code);
    console.error("[places/nearby]", e);
    return jsonError(502, "근처 장소를 찾지 못했어요");
  }
});
