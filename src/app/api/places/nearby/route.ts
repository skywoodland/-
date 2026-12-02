/**
 * 코스에 장소 하나 더 넣기 (편집 화면의 [+ 다른 장소 넣기] → 카테고리 선택)
 * POST /api/places/nearby { category | query, x, y, day, start, end, excludeIds, profileId }
 * - query(직접 검색)면 카테고리 규칙 없이 그 이름으로 찾아요: 코스 근처 20km 안을 정확도 순, 없으면 전국
 * - 앞뒤 장소 사이 근처에서 그 카테고리의 실제 매장을 카카오 로컬로 찾아요 (AI 없음)
 * - 키워드만으로 찾으면 '보라매공원점' 같은 식당도 '공원'에 걸리므로, 카카오 카테고리(category_name·그룹 코드)로 한 번 더 걸러요
 * - 제외 음식은 내 프로필 기준으로 빼고, 영업시간 키가 있으면 그 요일에 쉬는 곳은 빼고 여는 곳을 앞으로
 */
import { NextResponse } from "next/server";
import { DAYS } from "@/lib/mock";
import { addCategoryOf, type NearbyRequest } from "@/lib/addPlace";
import { openStatus } from "@/lib/hours";
import { haversineMeters } from "@/lib/itinerary";
import { readStoredTaste, type TasteDetail } from "@/lib/taste";
import type { Place } from "@/lib/types";
import { db } from "@/lib/server/db";
import { fillHours, isOffDay, toPlace } from "@/lib/server/engine";
import { CourseGenError } from "@/lib/server/errors";
import { isNotDestination, keyword, type KakaoPlace } from "@/lib/server/kakao";
import { placesEnabled } from "@/lib/server/places";
import { jsonError, withUser } from "@/lib/server/session";
import { gateReason } from "@/lib/server/tasteRules";
import { readJson } from "@/lib/server/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const WANT = 5;

/* ---------- 카테고리별 '진짜 그 종류인지' 규칙 (카카오 category_name 기준, 가게 이름은 보지 않아요) ---------- */

/** 먹고 마시는 곳 (식당·카페·술집) */
const isEatery = (k: KakaoPlace) => k.bucket === "food" || k.bucket === "cafe" || k.slot === "BAR";
/** 먹고 마시는 곳이 아니면서 카테고리 이름이 규칙에 맞는지 */
const notEatery = (re: RegExp) => (k: KakaoPlace) => !isEatery(k) && re.test(k.categoryName);

const RULES: Record<string, (k: KakaoPlace) => boolean> = {
  food: (k) => k.bucket === "food" && k.slot !== "BAR",
  cafe: (k) => k.bucket === "cafe",
  dessert: (k) => k.bucket === "cafe" && /디저트|제과|베이커리|케이크|아이스크림|도넛|떡|빙수|와플|마카롱|초콜릿|간식/.test(k.categoryName),
  shop: notEatery(/소품|생활용품|잡화|문구|팬시|인테리어|선물|기념품|편집|액세서리|디자인|공예품|캐릭터/),
  walk: notEatery(/공원|산책|둘레길|수목원|식물원|정원|숲|호수|저수지|하천|계곡|해수욕장|해변|등산|자연/),
  exhibit: notEatery(/미술관|박물관|전시|갤러리|화랑|기념관|과학관|아트/),
  book: (k) => !isEatery(k) && /서점|책방|도서(?!관)/.test(k.categoryName),
  photo: notEatery(/관광,명소|전망대|명소|포토|사진|테마거리|야경|해변|공원|정원|한옥/),
  workshop: (k) => !isEatery(k) && /공방|체험|공예|클래스|도자기|만들기|향수|캔들|가죽|목공|원데이|취미/.test(`${k.categoryName} ${k.name}`),
  play: (k) =>
    !isEatery(k) && (k.groupCode === "AT4" || k.groupCode === "CT1" || /^(여행|문화,예술|스포츠,레저)/.test(k.categoryName)),
  bar: (k) => k.slot === "BAR",
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function validate(b: Record<string, unknown>): NearbyRequest | string {
  const category = str(b.category, 20);
  const query = str(b.query, 40);
  if (!query && (!addCategoryOf(category) || !RULES[category])) return "카테고리가 올바르지 않아요";
  const x = num(b.x);
  const y = num(b.y);
  if (x === undefined || y === undefined) return "위치가 올바르지 않아요";
  const day = str(b.day, 1);
  if (!DAYS.includes(day)) return "요일이 올바르지 않아요";
  const excludeIds = Array.isArray(b.excludeIds) ? b.excludeIds.map((v) => str(v, 60)).filter(Boolean).slice(0, 80) : [];
  return { category: query ? undefined : category, query: query || undefined, x, y, day, start: num(b.start) ?? 720, end: num(b.end) ?? 780, excludeIds, profileId: str(b.profileId, 40) || undefined };
}

export const POST = withUser<unknown>(async (user, _ctx, request) => {
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key) return jsonError(500, "KAKAO_REST_API_KEY가 설정되지 않았어요", "MISSING_KEYS");
  const b = await readJson(request, 16 * 1024);
  if (!b) return jsonError(400, "요청 형식이 올바르지 않아요");
  const req = validate(b);
  if (typeof req === "string") return jsonError(400, req);

  let taste: TasteDetail | undefined;
  if (req.profileId) {
    const profile = await db().profile.findFirst({ where: { id: req.profileId, userId: user.id } });
    if (profile) taste = readStoredTaste(profile.tasteCards).taste;
  }

  try {
    const center = { x: req.x, y: req.y };
    const dist = (x: { x?: number; y?: number }) => haversineMeters(center, { x: x.x!, y: x.y! });

    // 직접 검색: 이름이 맞는 곳을 그대로 (코스 근처 정확도 순 → 없으면 전국)
    if (req.query) {
      const used = new Set(req.excludeIds.map((id) => id.replace(/^kakao-/, "")));
      let found = await keyword(key, req.query, { ...center, radius: 20000, sort: "accuracy" });
      if (!found.length) found = await keyword(key, req.query, {});
      const places = found
        .filter((k) => !used.has(k.id) && Number.isFinite(k.x) && Number.isFinite(k.y))
        .slice(0, 8)
        .map((k) => {
          const p = toPlace(k);
          p.reason = "직접 찾아서 넣은 장소예요.";
          return p;
        });
      if (placesEnabled() && places.length) await fillHours(places).catch(() => null);
      return NextResponse.json({ places });
    }

    const cat = addCategoryOf(req.category!)!;
    const rule = RULES[cat.id];
    const used = new Set(req.excludeIds.map((id) => id.replace(/^kakao-/, "")));
    const fits = (k: KakaoPlace) =>
      !used.has(k.id) &&
      Number.isFinite(k.x) &&
      Number.isFinite(k.y) &&
      !isNotDestination(k) &&
      rule(k) &&
      // 코스와 같은 제외 규칙 (술집 카테고리를 직접 고른 경우엔 술 제외 규칙만 건너뛰어요)
      !gateReason(k, taste, { allowDrinks: cat.id === "bar" });

    // 검색어마다 가까운 곳(1.5km)부터, 맞는 곳이 부족하면 4km까지 넓혀요
    const found = new Map<string, KakaoPlace>();
    for (const radius of [1500, 4000]) {
      const lists = await Promise.all(
        cat.queries.map((q) => keyword(key, q, { ...center, radius, sort: "distance" }).catch(() => [] as KakaoPlace[])),
      );
      for (const k of lists.flat()) if (!found.has(k.id) && fits(k)) found.set(k.id, k);
      if (found.size >= WANT + 3) break;
    }

    const places: Place[] = [...found.values()]
      .sort((a, b) => dist(a) - dist(b))
      .slice(0, WANT + 3) // 영업시간으로 몇 곳 빠질 수 있어 조금 넉넉히
      .map((k) => {
        const p = toPlace(k);
        p.reason = `직접 고른 '${cat.label}' 카테고리에서 찾은 근처 장소예요.`;
        return p;
      });

    let out = places;
    if (placesEnabled() && places.length) {
      const { status } = await fillHours(places);
      const rank = (x: Place) => ({ open: 0, unknown: 1, outsideHours: 2, closedDay: 3 })[openStatus(x, req.day, req.start, req.end)];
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
