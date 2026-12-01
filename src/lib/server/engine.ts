/**
 * 2단계 AI 코스 생성 엔진: 카카오 로컬(실제 장소) → LLM(선정·요약) → 검증·보정 → MyCourse
 * 예비안 B~E는 여기서 만들지 않고, 코스를 보여 준 뒤 ./alternatives.ts 가 백그라운드로 찾아요.
 */
import { parseTimeRange } from "@/lib/timeRange";
import type { EditorStop, GenerateCourseRequest, MyCourse, Place } from "@/lib/types";
import { aiProvider, askCourse, buildPrompt, type AiSummary } from "./ai";
import { CourseGenError } from "./errors";
import { collectPlaces, type Bucket, type KakaoPlace } from "./kakao";
import { avoidHit, hasElders, hasKids, isSeniorAge, stopDelta } from "./tasteRules";
import { lookupHours, mapLimit, placesEnabled, type PlaceHours } from "./places";
import { openStatus } from "@/lib/hours";
import { stopStartTimes } from "@/lib/utils";
import {
  courseLegs,
  haversineMeters,
  legMinutes,
  maxHopMeters,
  searchRadiusMeters,
  slotTypeOf,
  stayText,
  type MoveContext,
  type MoveMode,
  type SlotType,
} from "@/lib/itinerary";

/** 카테고리 → 목업 사진용 이모지 */
function emojiOf(cat: string, bucket: Bucket): string {
  const rules: [RegExp, string][] = [
    [/베이커리|제과|빵/, "🥐"],
    [/디저트|케이크|아이스크림/, "🍰"],
    [/카페|커피|차$|찻집|티/, "☕"],
    [/와인/, "🍷"],
    [/맥주|호프|펍/, "🍺"],
    [/칵테일|바$|술집|이자카야|포장마차|주점/, "🍶"],
    [/일식|초밥|스시|라멘|돈까스/, "🍣"],
    [/양식|파스타|이탈리|피자|스테이크/, "🍝"],
    [/중식|중국/, "🥟"],
    [/고기|육류|삼겹|갈비|한우/, "🥩"],
    [/국밥|탕|찌개|해장/, "🍲"],
    [/회|해산물|조개|생선/, "🐟"],
    [/분식|떡볶이|김밥/, "🍢"],
    [/국수|냉면|칼국수|면/, "🍜"],
    [/버거|햄버거/, "🍔"],
    [/한식|한정식|백반/, "🍚"],
    [/공원|숲|산책|정원/, "🌳"],
    [/미술관|갤러리|전시/, "🖼️"],
    [/박물관|기념관|문화유적|고궁/, "🏛️"],
    [/사찰|절/, "⛩️"],
    [/해수욕장|해변|바다/, "🌊"],
    [/공방|체험|클래스/, "🧴"],
    [/사진|스튜디오/, "📸"],
    [/쇼핑|소품|편집숍|시장|백화점/, "🛍️"],
    [/서점|책/, "📚"],
    [/영화/, "🎬"],
  ];
  for (const [re, e] of rules) if (re.test(cat)) return e;
  return bucket === "food" ? "🍽️" : bucket === "cafe" ? "☕" : "📍";
}

function hueOf(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

/** 카카오 실제 데이터 → 화면용 Place. 이름·좌표·주소·링크는 전부 카카오 값만 씁니다. */
export function toPlace(k: KakaoPlace, s?: AiSummary, bestTime?: string): Place {
  const shortCat = k.categoryName.split(">").pop()?.trim() || k.categoryName;
  const area = k.address.split(" ").slice(0, 2).join(" ");
  return {
    id: `kakao-${k.id}`,
    name: k.name,
    category: shortCat,
    emoji: emojiOf(k.categoryName, k.bucket),
    hue: hueOf(k.id),
    summary: [
      s?.menu?.trim() || `${shortCat} 매장이에요`,
      s?.strength?.trim() || "코스 동선에 잘 맞는 곳이에요",
      s?.tip?.trim() || "방문 전 영업시간을 한 번 더 확인해 주세요",
    ],
    menuTags: [],
    spotTags: [],
    real: true,
    kind: k.bucket,
    slotType: k.slot,
    address: k.address,
    phone: k.phone || undefined,
    x: k.x,
    y: k.y,
    url: k.url,
    naverUrl: `https://map.naver.com/p/search/${encodeURIComponent(`${area} ${k.name}`)}`,
    bestTime,
    reason: s?.reason?.trim().slice(0, 120) || undefined,
  };
}

/** "12:00-13:10" → 70분 (형식이 틀리면 undefined) */
function minutesOf(range: string | undefined) {
  const m = range?.match(/(\d{1,2}):(\d{2})\s*[-~–]\s*(\d{1,2}):(\d{2})/);
  if (!m) return undefined;
  let d = +m[3] * 60 + +m[4] - (+m[1] * 60 + +m[2]);
  if (d <= 0) d += 1440;
  return d;
}

const clampStay = (n: number | undefined) => {
  const v = Math.round((n ?? 60) / 10) * 10;
  return Math.min(180, Math.max(30, v));
};

/** 서버 함수 제한(60초) 안에서 AI에 줄 시간. 나머지는 영업시간 조회·응답에 남겨 둬요 */
const AI_BUDGET_MS = 45000;

/**
 * AI가 고를 추천 장소 수. 시간대 길이 기준 (오전·오후·저녁 3곳, 하루 종일 5곳) + 동선 취향 ±1.
 * 필수 장소는 이 수를 줄이지 않고 더하되, 한 곳 평균 50분도 못 머물 만큼 많아지면 그만큼만 줄여요
 * (최대 총 장소: 오전 3 · 오후 5 · 저녁 4 · 하루 종일 9).
 */
export function aiStopCount(windowMin: number, slotCount: number, paceDelta: number, fixedCount: number) {
  const base = Math.max(slotCount, Math.round(windowMin / 130));
  const wanted = Math.min(7, Math.max(2, base + paceDelta));
  const maxTotal = Math.floor(windowMin / 70);
  return Math.max(2, Math.min(wanted, maxTotal - fixedCount));
}

const STAY_MIN = 30;
const STAY_MAX = 180;

/**
 * 첫 장소 시작부터 시간대 끝까지 일정이 이어지도록 머무는 시간을 늘리거나 줄여요 (10분 단위, 30~180분).
 * 남는 시간은 늘릴 여유가 큰 곳부터 나눠 주고, 넘치면 긴 곳부터 줄여요.
 * 장소 사이 이동 시간은 구간별 실제 거리·이동 수단으로 계산한 값을 써요.
 */
export function fitDurations(stops: EditorStop[], windowMin: number) {
  if (!stops.length) return;
  const budget = windowMin - legMinutes(stops).reduce((a, b) => a + b, 0);
  const total = () => stops.reduce((s, x) => s + x.duration, 0);
  let diff = budget - total();
  // 10분씩 한 곳씩 조정 (늘릴 땐 가장 짧은 곳, 줄일 땐 가장 긴 곳부터) → 비율이 자연스럽게 맞춰짐
  while (Math.abs(diff) >= 10) {
    const grow = diff > 0;
    const pick = stops
      .filter((s) => (grow ? s.duration < STAY_MAX : s.duration > STAY_MIN))
      .sort((a, b) => (grow ? a.duration - b.duration : b.duration - a.duration))[0];
    if (!pick) break;
    pick.duration += grow ? 10 : -10;
    diff += grow ? -10 : 10;
  }
}

/** 식사와 다음 식사 사이 최소 간격 (시작 시각 기준 3시간 30분) */
const MEAL_GAP_MIN = 210;

/** 이번 코스의 이동 조건: 화면에서 고른 이동 수단(최대 2개) → 없으면 프로필 이동 수단 → 도보+대중교통 */
function moveContextOf(req: GenerateCourseRequest): MoveContext {
  const t = req.taste;
  const modes: MoveMode[] = req.transportModes?.length ? req.transportModes : t?.transport ? [t.transport] : ["walk", "transit"];
  return {
    modes,
    seoul: /서울/.test(req.region),
    fragile: (t ? hasElders(t) : false) || hasKids(t),
    senior: isSeniorAge(t),
  };
}

const placeOf = (s: EditorStop) => s.options[0];
const slotAt = (stops: EditorStop[], i: number): SlotType | undefined => (stops[i] ? slotTypeOf(placeOf(stops[i])) : undefined);

/** 남은 후보 중 원하는 종류이면서 앞뒤 장소와 가장 가까운 곳 (허용 거리를 넘는 곳은 뒤로) */
function pickReplacement(
  pool: KakaoPlace[],
  used: Set<string>,
  want: SlotType[],
  prev: Place | undefined,
  next: Place | undefined,
  maxHop: number,
): KakaoPlace | undefined {
  let best: { k: KakaoPlace; score: number } | undefined;
  for (const k of pool) {
    if (used.has(k.id) || !want.includes(k.slot)) continue;
    let score = 0;
    for (const n of [prev, next]) {
      if (!n?.x || !n?.y) continue;
      const d = haversineMeters(n as { x: number; y: number }, k);
      score += d + (d > maxHop ? 100000 : 0);
    }
    // 원하는 종류 중 앞쪽(우선순위 높은 종류)을 조금 더 선호
    score += want.indexOf(k.slot) * 300;
    if (!best || score < best.score) best = { k, score };
  }
  return best?.k;
}

/**
 * '밥 → 밥' 차단: MEAL이 연속이거나, 두 식사 시작 간격이 3시간 30분보다 짧으면
 * 필수 장소가 아닌 쪽을 CAFE·ACTIVITY 후보로 바꿔요 (후보가 없으면 빼요). 고친 횟수를 돌려줘요.
 */
function enforceMealSpacing(
  stops: EditorStop[],
  startMin: number,
  pool: KakaoPlace[],
  used: Set<string>,
  ctx: MoveContext,
  maxHop: number,
  summaryOf: (k: KakaoPlace) => AiSummary | undefined,
) {
  let fixes = 0;
  for (let guard = 0; guard < 8; guard++) {
    const times = stopStartTimes(startMin, stops);
    let bad = -1;
    let other = -1;
    let lastMeal = -1;
    for (let i = 0; i < stops.length; i++) {
      if (slotAt(stops, i) !== "MEAL") continue;
      if (lastMeal >= 0 && (i === lastMeal + 1 || times[i] - times[lastMeal] < MEAL_GAP_MIN)) {
        bad = i;
        other = lastMeal;
        break;
      }
      lastMeal = i;
    }
    if (bad < 0) break;
    const victim = !stops[bad].fixed ? bad : !stops[other].fixed ? other : -1;
    if (victim < 0) break; // 둘 다 사용자가 넣은 필수 장소면 그대로
    const around = [slotAt(stops, victim - 1), slotAt(stops, victim + 1)];
    let want = (["ACTIVITY", "CAFE"] as SlotType[]).filter((x) => !around.includes(x));
    if (!want.length) want = ["ACTIVITY", "CAFE"];
    const rep = pickReplacement(pool, used, want, stops[victim - 1] && placeOf(stops[victim - 1]), stops[victim + 1] && placeOf(stops[victim + 1]), maxHop);
    if (rep) {
      used.add(rep.id);
      stops[victim] = {
        key: rep.id,
        options: [toPlace(rep, summaryOf(rep))],
        selected: 0,
        duration: rep.slot === "ACTIVITY" ? 90 : 70,
        altsPending: true,
        travel: ctx,
      };
    } else if (stops.filter((s) => !s.fixed).length > 2) {
      stops.splice(victim, 1);
    } else break;
    fixes++;
  }
  return fixes;
}

/** 동선 꼬임 방지: 앞(또는 첫 장소면 뒤) 장소와 허용 거리보다 멀리 떨어진 추천 장소를 같은 종류의 가까운 후보로 바꿔요 */
function enforceHopLimit(
  stops: EditorStop[],
  pool: KakaoPlace[],
  used: Set<string>,
  maxHop: number,
  summaryOf: (k: KakaoPlace) => AiSummary | undefined,
) {
  let fixes = 0;
  for (let i = 0; i < stops.length; i++) {
    const s = stops[i];
    if (s.fixed || stops.length < 2) continue;
    const prev = i > 0 ? placeOf(stops[i - 1]) : undefined;
    const next = i + 1 < stops.length ? placeOf(stops[i + 1]) : undefined;
    const me = placeOf(s);
    const ref = prev ?? next;
    if (!ref?.x || !ref?.y || !me.x || !me.y) continue;
    if (haversineMeters(ref as { x: number; y: number }, me as { x: number; y: number }) <= maxHop) continue;
    const rep = pickReplacement(pool, used, [slotTypeOf(me)], prev, next, maxHop);
    if (!rep || haversineMeters(ref as { x: number; y: number }, rep) > maxHop) continue;
    used.add(rep.id);
    const place = toPlace(rep, summaryOf(rep), me.bestTime);
    place.waitMinutes = me.waitMinutes;
    stops[i] = { ...s, key: rep.id, options: [place] };
    fixes++;
  }
  return fixes;
}

const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

export async function generateRealCourse(req: GenerateCourseRequest): Promise<{ course: MyCourse; notices: string[] }> {
  const notices: string[] = [];
  const t0 = Date.now();
  const lap = (label: string, since: number) => console.info(`[generate-course] ${label} ${Date.now() - since}ms`);
  const ts = parseTimeRange(req.timeSlot) ?? parseTimeRange("하루 종일")!;

  // 키 확인 (빠진 키를 한 번에 알려 줌)
  const missing = [
    !process.env.KAKAO_REST_API_KEY && "KAKAO_REST_API_KEY",
    !aiProvider() && "OPENAI_API_KEY(또는 GEMINI_API_KEY, GROQ_API_KEY)",
  ].filter(Boolean) as string[];
  if (missing.length) {
    throw new CourseGenError("MISSING_KEYS", `서버에 ${missing.join(", ")}가 설정되지 않았어요`, 500);
  }

  // 이동 수단·연령대·동반자 → 검색 반경, 구간 최대 거리
  const ctx = moveContextOf(req);
  const maxHop = maxHopMeters(ctx);

  // 1) 카카오 로컬 API로 실제 매장 수집
  const { fixed, candidates, unresolvedMustVisit, center } = await collectPlaces({ ...req, radius: searchRadiusMeters(ctx) });
  // 서울이면 따릉이, 아니면 공유 자전거로 안내 (지역 이름 또는 실제 주소 기준)
  ctx.seoul = ctx.seoul || /^서울/.test((fixed[0] ?? candidates[0])?.address ?? "");
  lap(`카카오 검색 (후보 ${candidates.length}곳)`, t0);
  if (unresolvedMustVisit.length) notices.push(`'${unresolvedMustVisit.join("', '")}'은(는) 카카오맵에서 찾지 못해 빠졌어요`);
  for (const f of fixed) {
    const hit = req.taste?.avoidFoods.length ? avoidHit(f, req.taste.avoidFoods) : undefined;
    if (hit) notices.push(`필수 장소 '${f.name}'은(는) 제외 음식(${hit})에 해당할 수 있지만 직접 넣은 곳이라 그대로 넣었어요`);
  }

  // 2) AI는 이 목록의 id 중에서만 선택. 추천 장소 수는 시간대 길이로 정하고 (약 2시간 10분에 1곳),
  //    동선 취향(꽉 찬 투어 +1곳, 느긋한 산책 -1곳)을 반영. 필수 장소는 추천을 줄이지 않고 그 위에 더해요.
  const freeStops = aiStopCount(ts.end - ts.start, ts.slots.length, stopDelta(req.taste), fixed.length);
  const tAi = Date.now();
  const ai = await askCourse(
    buildPrompt(req, fixed, candidates, freeStops, hhmm(ts.start), hhmm(ts.end), { ctx, maxHopMeters: maxHop, origin: center }),
    t0 + AI_BUDGET_MS,
  );
  lap("AI 전체", tAi);

  // 3) 서버에서 id → 실제 데이터 매핑. 목록에 없는 id는 전부 버림 (가짜 매장 차단)
  const byId = new Map<string, KakaoPlace>([...fixed, ...candidates].map((p) => [p.id, p]));
  const fixedIds = new Set(fixed.map((f) => f.id));
  const norm = (v: unknown) => String(v ?? "").trim();
  const summaryMap = new Map(ai.summaries.map((s) => [norm(s.id), s]));
  const summaryOf = (k: KakaoPlace) => summaryMap.get(k.id);

  let unknownIds = 0;
  const used = new Set<string>();
  const stops: EditorStop[] = [];
  let repaired = 0;

  // 예비안 B~E는 여기서 만들지 않아요. 코스를 먼저 보여 주고 화면이 /api/alternatives 로 따로 찾아요.
  for (const s of ai.stops) {
    const id = norm(s.id);
    const a = byId.get(id);
    if (!a) {
      unknownIds++;
      continue;
    }
    if (used.has(a.id)) {
      repaired++;
      continue;
    }
    used.add(a.id);
    const isFixed = fixedIds.has(a.id);
    const range = norm(s.timeRange ?? s.recommendedTime) || undefined;
    const aiStay = Number(s.stayMinutes) > 0 ? Math.round(Number(s.stayMinutes)) : minutesOf(range);
    const place = toPlace(a, summaryOf(a), range);
    // 체류 안내: AI가 준 문구는 AI 체류 시간 기준이라, 시간을 조정하면 끝에서 다시 계산해요
    place.stayMinutes = aiStay;
    const wait = Number(s.waitMinutes);
    if (Number.isFinite(wait) && wait >= 0) place.waitMinutes = Math.min(90, Math.round(wait));
    const breakdown = norm(s.timeBreakdown);
    if (breakdown) place.timeBreakdown = breakdown.slice(0, 80);
    stops.push({
      key: a.id,
      options: [place],
      selected: 0,
      duration: clampStay(aiStay),
      travel: ctx,
      ...(isFixed ? { fixed: true } : { altsPending: true }),
    });
  }

  // AI가 필수 장소를 빠뜨렸다면 두 번째 자리에 넣기
  for (const f of fixed) {
    if (used.has(f.id)) continue;
    used.add(f.id);
    repaired++;
    stops.splice(Math.min(1, stops.length), 0, {
      key: f.id, options: [toPlace(f, summaryOf(f))], selected: 0, duration: 60, fixed: true, travel: ctx,
    });
  }

  if (unknownIds) console.warn(`[generate-course] 목록에 없는 id ${unknownIds}개를 버렸어요`);
  if (repaired) console.warn(`[generate-course] AI 응답 보정 ${repaired}건`);
  if (stops.filter((s) => !s.fixed).length < 2) {
    throw new CourseGenError(
      "AI_EMPTY_SELECTION",
      `AI가 실제 매장 목록에서 고른 장소가 너무 적어요${unknownIds ? ` (목록에 없는 id ${unknownIds}개를 버림)` : ""}. 다시 시도해 주세요`,
      502,
    );
  }

  // 코스 흐름·동선 규칙을 서버에서 한 번 더 강제 (AI가 어겨도 '밥 → 밥', 지그재그 동선이 나오지 않게)
  const pool = candidates.filter((c) => !used.has(c.id));
  const mealFixes = enforceMealSpacing(stops, ts.start, pool, used, ctx, maxHop, summaryOf);
  const hopFixes = enforceHopLimit(stops, pool, used, maxHop, summaryOf);
  if (mealFixes || hopFixes) console.warn(`[generate-course] 흐름 보정 ${mealFixes}건 · 동선 보정 ${hopFixes}건`);

  // 시간대 끝까지 일정이 이어지도록 머무는 시간 조정 (구간별 실제 이동 시간 기준, 화면 타임라인과 같은 계산)
  fitDurations(stops, ts.end - ts.start);

  // 4) 영업시간 반영 (GOOGLE_PLACES_API_KEY 가 있을 때만) — 코스에 들어간 장소만 조회
  if (placesEnabled()) {
    const tHours = Date.now();
    const refill = candidates.filter((c) => !used.has(c.id));
    notices.push(...(await applyOpeningHours(stops, req.day, ts.start, refill, summaryOf)));
    lap("영업시간 조회", tHours);
  }
  annotateStops(stops, ts.start);
  lap("코스 생성 전체", t0);

  const course: MyCourse = {
    id: `my-${Date.now()}`,
    title: req.title || `${req.region} ${req.day}요일 코스`,
    region: req.region,
    day: req.day,
    timeSlot: ts.label,
    startMin: ts.start,
    profileId: req.profileId,
    pinned: false,
    isNew: true,
    createdAt: new Date().toISOString(),
    stops,
    summary: ai.courseSummary || undefined,
    source: "ai",
  };
  return { course, notices };
}

/**
 * 최종 시간 기준으로 장소마다 체류 안내(timeBreakdown)를 맞추고,
 * 다음 장소까지 구간(distanceMeters·estimatedMoveMinutes·moveTip)을 붙여요.
 */
function annotateStops(stops: EditorStop[], startMin: number) {
  const times = stopStartTimes(startMin, stops);
  const legs = courseLegs(stops);
  stops.forEach((s, i) => {
    const p = placeOf(s);
    p.timeBreakdown = stayText(p, s.duration, times[i]);
    p.stayMinutes = s.duration;
    p.bestTime = `${hhmm(times[i])} ~ ${hhmm(times[i] + s.duration)}`;
    if (legs[i]) s.moveToNext = legs[i];
    else delete s.moveToNext;
  });
}

/* ------------------------------------------------------------------ */
/*  영업시간: 코스 장소만 조회 → 그 요일에 쉬면 남은 후보로 교체            */
/* ------------------------------------------------------------------ */

const CLOSED = new Set<PlaceHours["status"]>(["closedPermanently", "closedTemporarily"]);

/** 장소들의 영업시간을 조회해 place.openingHours 에 채우고, 상태를 돌려줘요 */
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
    if (results[i].hours) p.openingHours = results[i].hours;
  });
  return { status, failures, lastError };
}

/** 이 요일에 못 가는 곳인지 (폐업·임시휴업·정기 휴무) */
export function isOffDay(p: Place, h: PlaceHours | undefined, day: string, s: number, e: number) {
  if (h && CLOSED.has(h.status)) return true;
  return openStatus(p, day, s, e) === "closedDay";
}

async function applyOpeningHours(
  stops: EditorStop[],
  day: string,
  startMin: number,
  refillPool: KakaoPlace[],
  summaryOf: (k: KakaoPlace) => AiSummary | undefined,
): Promise<string[]> {
  const notices: string[] = [];
  const mains = stops.map((s) => s.options[0]);
  const { status, failures, lastError } = await fillHours(mains);
  if (mains.length && failures === mains.length) {
    console.error("[generate-course] 영업시간 조회 전부 실패:", lastError);
    return ["영업시간을 불러오지 못해 휴무 여부는 확인하지 못했어요"];
  }

  const times = stopStartTimes(startMin, stops);
  const taken = new Set<string>();

  for (let i = 0; i < stops.length; i++) {
    const st = stops[i];
    const s0 = times[i];
    const e0 = s0 + st.duration;
    const a = st.options[0];
    const off = isOffDay(a, status.get(a.id), day, s0, e0);

    if (st.fixed) {
      if (off) notices.push(`필수 장소 '${a.name}'은(는) ${day}요일에 쉬는 것 같아요. 꼭 확인해 주세요`);
      continue;
    }
    const outside = !off && openStatus(a, day, s0, e0) === "outsideHours";
    if (!off && !outside) continue;

    // 쉬거나 그 시간에 닫혀 있으면 → 남은 후보(같은 종류 우선) 몇 곳만 조회해서 교체
    const kind = a.kind;
    const pool = refillPool
      .filter((k) => !taken.has(k.id))
      .sort((x, y) => Number(y.bucket === kind) - Number(x.bucket === kind))
      .slice(0, 3);
    pool.forEach((k) => taken.add(k.id));
    const extra = pool.map((k) => toPlace(k, summaryOf(k)));
    const got = await fillHours(extra);
    const better = extra.find((p) =>
      off ? !isOffDay(p, got.status.get(p.id), day, s0, e0) : openStatus(p, day, s0, e0) === "open",
    );
    if (better) {
      st.options = [{ ...better, bestTime: a.bestTime }];
      st.key = better.id.replace(/^kakao-/, "");
      notices.push(
        off
          ? `'${a.name}'은(는) ${day}요일 휴무라 '${better.name}'(으)로 바꿨어요`
          : `'${a.name}'은(는) 그 시간에 문을 닫아서 '${better.name}'을(를) 먼저 추천했어요`,
      );
    } else if (off) {
      notices.push(`'${a.name}'은(는) ${day}요일 휴무로 보이는데 대신할 곳을 찾지 못했어요`);
    }
  }
  return notices;
}
