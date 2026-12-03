/**
 * 2단계 AI 코스 생성 엔진:
 * 코스 뼈대(blueprint) → 카카오 로컬(실제 장소, 제외 규칙) → 후보 품질(PlaceStat 캐시 + 상위 후보 구글 미리 조회 → 점수 → 칸별 shortlist)
 * → LLM(칸별 후보에서 고르고 순서·시간·설명) → 서버 가드레일 → Google 검증 → MyCourse
 * 예비안 B~E는 여기서 만들지 않고, 코스를 보여 준 뒤 ./alternatives.ts 가 백그라운드로 찾아요.
 */
import { parseTimeRange } from "@/lib/timeRange";
import type { EditorStop, GenerateCourseRequest, MyCourse } from "@/lib/types";
import { aiProvider, askCourse, buildPrompt } from "./ai";
import { CourseGenError } from "./errors";
import { category as categorySearch, collectPlaces, isNotDestination, type KakaoPlace } from "./kakao";
import { categoryLabel } from "@/lib/utils";
import { activityKind, avoidHit, gateReason, hasElders, hasKids, isSeniorAge } from "./tasteRules";
import { interpretNote, type NoteHint } from "./mixNote";
import type { CourseMix } from "@/lib/types";
import { placesEnabled } from "./places";
import { stopStartTimes } from "@/lib/utils";
import { courseLegs, maxHopMeters, searchRadiusMeters, stayText, type MoveContext, type MoveMode } from "@/lib/itinerary";
import { buildBlueprint, queryPlanOf } from "./blueprint";
import { toPlace } from "./toPlace";
import {
  enforceCategoryQuotas,
  enforceHopLimit,
  enforceMealFamilies,
  enforceMealSpacing,
  enforceMealWindows,
  enforceMixMinimums,
  enforceTimeOfDay,
  fitSchedule,
  placeOf,
  type GuardContext,
} from "./guards";
import { enforceQualityAndHours } from "./verify";
import { courseSeed, rngFor } from "./rng";
import { buildShortlists, prefetchOrder, scorePlace, type ScoreContext } from "./score";
import { prefetchPlaceStats } from "./placeStats";
import { readPlaceFeedback } from "./placeEvents";

// 예전 위치에서 가져다 쓰는 곳(alternatives·places/nearby)을 위해 그대로 내보내요
export { toPlace } from "./toPlace";
export { fillHours, isOffDay } from "./verify";

/** "12:00-13:10" → 70분 (형식이 틀리면 undefined) */
function minutesOf(range: string | undefined) {
  const m = range?.match(/(\d{1,2}):(\d{2})\s*[-~–]\s*(\d{1,2}):(\d{2})/);
  if (!m) return undefined;
  let d = +m[3] * 60 + +m[4] - (+m[1] * 60 + +m[2]);
  if (d <= 0) d += 1440;
  return d;
}

/** 서버 함수 제한(60초) 안에서 AI에 줄 시간. 나머지는 영업시간 조회·응답에 남겨 둬요 */
const AI_BUDGET_MS = 45000;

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

/** 코스 구성에서 뺀 종류는 후보에서도 빼요 (AI가 고를 수 없게) */
export function mixAllows(k: Pick<KakaoPlace, "slot" | "name" | "categoryName">, mix?: CourseMix) {
  if (!mix) return true;
  if (k.slot === "MEAL") return mix.meals > 0;
  if (k.slot === "CAFE") return mix.cafes > 0;
  if (k.slot === "ACTIVITY") return activityKind(k) === "walk" ? mix.walk : mix.hobby;
  return true;
}

/** 놀거리를 다 끈 코스는 남는 시간을 여유 시간으로 (구간마다 최대 3시간) */
const OPEN_GAP = 180;

const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

export interface GenerateOptions {
  /** 시드 "userId|날짜|다시 만들기 횟수" (rng.ts courseSeed). 같은 시드 → 같은 검색어·후보 순서. 없으면 무작위 */
  seed?: string;
  /** 이 사용자의 지난 코스에 들어간 카카오 id — 후보에서 뒤로 미뤄요 */
  avoidIds?: Set<string>;
}

export async function generateRealCourse(
  req: GenerateCourseRequest,
  opts: GenerateOptions = {},
): Promise<{ course: MyCourse; notices: string[] }> {
  const notices: string[] = [];
  const t0 = Date.now();
  const lap = (label: string, since: number) => console.info(`[generate-course] ${label} ${Date.now() - since}ms`);
  const seed = opts.seed ?? courseSeed({});
  console.info(`[generate-course] 시드 ${seed}${opts.avoidIds?.size ? ` · 지난 코스 장소 ${opts.avoidIds.size}곳은 뒤로` : ""}`);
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

  // 0) 코스 뼈대: 시간대 기준 식사·카페·술집 상한과 칸 (필수 장소 수는 아직 모르니 입력 개수로)
  const mix = req.mix;
  let blueprint = buildBlueprint(ts.start, ts.end, req.taste, req.mustVisit.length, mix);

  // 직접 입력 요청이 있으면 먼저 해석해서 검색어로 (실패해도 원문으로 진행)
  let hint: NoteHint | undefined;
  if (mix?.note) {
    const tNote = Date.now();
    hint = await interpretNote(mix.note, req.region);
    lap(`직접 입력 해석 (검색어 ${hint.keywords.map((k) => k.keyword).join(", ") || "없음"})`, tNote);
  }

  // 1) 카카오 로컬 API로 실제 매장 수집 (제외 규칙은 여기서 1차 차단)
  const collected = await collectPlaces({
    ...req,
    radius: searchRadiusMeters(ctx),
    plan: queryPlanOf(blueprint),
    minCandidates: Math.max(4, blueprint.slots.length * 2),
    seed,
    avoidIds: opts.avoidIds,
    extraKeywords: hint?.keywords.filter(
      (k) => !mix || (k.bucket === "food" ? mix.meals > 0 : k.bucket === "cafe" ? mix.cafes > 0 : k.bucket === "play" ? mix.walk || mix.hobby : true),
    ),
  });
  const { fixed, unresolvedMustVisit, center } = collected;
  // 코스 구성에서 뺀 종류(식사 0·카페 0·산책·취미 끔)는 후보에서 빼요
  const candidates = collected.candidates.filter((k) => mixAllows(k, mix));
  // 카페를 넣기로 했는데 후보에 카페가 하나도 없으면 주변 카페를 따로 찾아요 (식당이 카페 자리를 차지하지 않게)
  if (mix?.cafes && center && !candidates.some((k) => k.slot === "CAFE")) {
    const seen = new Set([...candidates, ...fixed].map((k) => k.id));
    const found = (await categorySearch(process.env.KAKAO_REST_API_KEY!, "CE7", { ...center, radius: Math.max(800, searchRadiusMeters(ctx)) }))
      .filter((k) => !seen.has(k.id) && !isNotDestination(k) && k.slot === "CAFE");
    const ok = found.filter((k) => !gateReason(k, req.taste));
    candidates.push(...(ok.length ? ok : found.filter((k) => !gateReason(k, req.taste, { allowCafeChains: true }))).slice(0, 8));
  }
  if (!candidates.length) {
    throw new CourseGenError("KAKAO_TOO_FEW", "고른 코스 구성(식사·카페·산책·취미)에 맞는 장소를 찾지 못했어요. 구성을 하나 이상 켜 주세요", 422);
  }
  if (fixed.length !== req.mustVisit.length) blueprint = buildBlueprint(ts.start, ts.end, req.taste, fixed.length, mix);
  // 서울이면 따릉이, 아니면 공유 자전거로 안내 (지역 이름 또는 실제 주소 기준)
  ctx.seoul = ctx.seoul || /^서울/.test((fixed[0] ?? candidates[0])?.address ?? "");
  lap(`카카오 검색 (후보 ${candidates.length}곳, 검색 ${collected.calls}번)`, t0);
  if (unresolvedMustVisit.length) notices.push(`'${unresolvedMustVisit.join("', '")}'은(는) 카카오맵에서 찾지 못해 빠졌어요`);
  for (const f of fixed) {
    const hit = req.taste?.avoidFoods.length ? avoidHit(f, req.taste.avoidFoods) : undefined;
    const why = hit ? `제외 음식(${hit})` : gateReason(f, req.taste);
    if (why) notices.push(`필수 장소 '${f.name}'은(는) ${why}에 해당할 수 있지만 직접 넣은 곳이라 그대로 넣었어요`);
  }

  // 2) 후보 품질 (2026-12-03): 캐시에 있는 구글 평점은 바로, 없는 상위 후보 몇 곳은 미리 조회 → 점수 → 칸별 shortlist
  //    구글 키가 없으면 캐시만 읽어요 (값이 없는 곳은 중간값이라 예전처럼 취향·동선으로 골라요)
  const scoreCtx: ScoreContext = {
    taste: req.taste,
    anchors: fixed.length ? fixed : center ? [center] : [],
    radius: searchRadiusMeters(ctx),
    avoidIds: opts.avoidIds,
  };
  const tQ = Date.now();
  // 행동 집계(3단계: 바꾸기·우승·인증·별점·최근 노출)는 구글 미리 조회와 함께 읽어요 (표가 없으면 빈 값)
  const [pre, feedback] = await Promise.all([
    prefetchPlaceStats(
      prefetchOrder(blueprint.slots, candidates, scoreCtx).map((k) => ({ id: k.id, name: k.name, address: k.address, x: k.x, y: k.y })),
      placesEnabled() ? {} : { maxCalls: 0 },
    ),
    readPlaceFeedback(candidates.map((k) => k.id)),
  ]);
  scoreCtx.stats = pre.stats;
  scoreCtx.feedback = feedback;
  const shortlists = buildShortlists(blueprint.slots, candidates, scoreCtx, rngFor(seed, "shortlist"));
  lap(
    `후보 품질 (캐시 ${pre.hits}곳 · 행동 기록 ${feedback.size}곳 · 미리 조회 ${pre.calls}곳${pre.late ? ` · 늦어서 못 씀 ${pre.late}곳` : ""} · 칸별 후보 ${shortlists.map((s) => s.places.length).join("/")})`,
    tQ,
  );

  // 3) AI는 칸별 후보의 id로 뼈대 칸을 채워요
  const tAi = Date.now();
  const ai = await askCourse(
    buildPrompt(
      req,
      fixed,
      candidates,
      blueprint,
      hhmm(ts.start),
      hhmm(ts.end),
      { ctx, maxHopMeters: maxHop, origin: center },
      hint,
      rngFor(seed, "prompt"),
      shortlists,
    ),
    t0 + AI_BUDGET_MS,
  );
  lap("AI 전체", tAi);

  // 4) 서버에서 id → 실제 데이터 매핑. 목록에 없는 id는 전부 버림 (가짜 매장 차단)
  const byId = new Map<string, KakaoPlace>([...fixed, ...candidates].map((p) => [p.id, p]));
  const fixedIds = new Set(fixed.map((f) => f.id));
  const norm = (v: unknown) => String(v ?? "").trim();
  const summaryMap = new Map(ai.summaries.map((s) => [norm(s.id), s]));
  const summaryOf = (k: KakaoPlace) => summaryMap.get(k.id);

  let unknownIds = 0;
  const used = new Set<string>();
  const stops: EditorStop[] = [];
  let repaired = 0;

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
    place.stayMinutes = aiStay;
    const wait = Number(s.waitMinutes);
    if (Number.isFinite(wait) && wait >= 0) place.waitMinutes = Math.min(90, Math.round(wait));
    const breakdown = norm(s.timeBreakdown);
    if (breakdown) place.timeBreakdown = breakdown.slice(0, 80);
    stops.push({
      key: a.id,
      options: [place],
      selected: 0,
      // 종류별 범위 맞추기는 fitSchedule이 해요
      duration: Math.round((aiStay ?? 60) / 10) * 10,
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
  // 1~2시간짜리 짧은 코스나 구성을 줄인 코스는 1곳이어도 괜찮아요
  const minStops = Math.min(2, Math.max(1, blueprint.slots.length));
  if (stops.filter((s) => !s.fixed).length < 1 || stops.length < minStops) {
    throw new CourseGenError(
      "AI_EMPTY_SELECTION",
      `AI가 실제 매장 목록에서 고른 장소가 너무 적어요${unknownIds ? ` (목록에 없는 id ${unknownIds}개를 버림)` : ""}. 다시 시도해 주세요`,
      502,
    );
  }

  // 5) 하드 가드레일 (AI가 어겨도 식사 4끼·카페 3곳·밥→밥·지그재그·어중간한 시각이 나오지 않게)
  // 교체 후보는 거리 다음으로 점수(품질·취향)를 봐요
  const scoreOf = new Map(candidates.map((k) => [k.id, scorePlace(k, scoreCtx).total]));
  const g: GuardContext = { pool: candidates, used, ctx, maxHop, summaryOf, byId, keepMeals: !!mix, preference: (k) => scoreOf.get(k.id) ?? 0.5 };
  const { startMin, fixes, notices: fitNotices } = applyGuards(stops, blueprint, ts.start, ts.end, g);
  if (fixes) console.warn(`[generate-course] 가드레일 보정 ${fixes}건`);
  notices.push(...fitNotices);

  // 6) Google 검증: 영업시간 + 평점·리뷰 기준 (코스 장소 + 예비 몇 곳만 동시에)
  if (placesEnabled()) {
    const tHours = Date.now();
    const v = await enforceQualityAndHours(stops, {
      day: req.day,
      startMin,
      pool: candidates,
      used,
      ratingMode: req.taste?.ratingMode,
      maxHop,
      summaryOf,
    });
    notices.push(...v.notices);
    lap(`구글 검증 (조회 ${v.calls}곳 · 캐시 ${v.cacheHits}곳, 교체 ${v.swaps}곳)`, tHours);
  }
  annotateStops(stops, startMin);
  fixReasons(stops);
  lap("코스 생성 전체", t0);

  const course: MyCourse = {
    id: `my-${Date.now()}`,
    title: req.title || `${req.region} ${req.day}요일 코스`,
    region: req.region,
    day: req.day,
    timeSlot: ts.label,
    startMin,
    profileId: req.profileId,
    pinned: false,
    isNew: true,
    createdAt: new Date().toISOString(),
    stops,
    summary: consistentSummary(ai.courseSummary, stops, req.region, ctx) || undefined,
    source: "ai",
  };
  return { course, notices };
}

/**
 * 가드레일을 정해진 순서로 적용해요 (테스트에서도 같은 함수를 써요).
 * 종류별 상한 → 점심·저녁 계열 → 식사 간격 → 거리 → 시간 맞추기 → 식사 시각·시간대 성격 → (바뀌었으면) 다시 시간 맞추기
 */
export function applyGuards(
  stops: EditorStop[],
  blueprint: ReturnType<typeof buildBlueprint>,
  start: number,
  end: number,
  g: GuardContext,
) {
  let fixes = 0;
  const fitOpts = {
    ...(blueprint.mix && !blueprint.mix.walk && !blueprint.mix.hobby ? { maxGap: OPEN_GAP } : {}),
    // 식사 횟수를 직접 정했으면 뼈대의 식사 시각을 목표로 (점심·저녁 시간대 밖이어도)
    ...(blueprint.mix ? { mealAt: blueprint.slots.filter((s) => s.type === "MEAL").map((s) => s.at) } : {}),
  };
  // 개수·순서·계열·거리 먼저 (시각과 상관없는 규칙)
  fixes += enforceCategoryQuotas(stops, blueprint.caps, start, g);
  // 사용자가 정한 식사·카페 횟수보다 적으면 채워요
  fixes += enforceMixMinimums(stops, blueprint, start, g);
  fixes += enforceMealFamilies(stops, g);
  fixes += enforceHopLimit(stops, g);
  // 시각 규칙은 시간을 맞춘 뒤에 봐야 해요 (맞추기 전 시각으로 보면 멀쩡한 점심을 지워 버려요)
  let fit = fitSchedule(stops, start, end, fitOpts);
  for (let round = 0; round < 3; round++) {
    const changed =
      enforceMealWindows(stops, fit.startMin, g) +
      enforceTimeOfDay(stops, fit.startMin, g) +
      enforceCategoryQuotas(stops, blueprint.caps, fit.startMin, g) +
      enforceMealSpacing(stops, fit.startMin, g);
    if (!changed) break;
    fixes += changed;
    fit = fitSchedule(stops, start, end, fitOpts);
  }
  return { startMin: fit.startMin, endMin: fit.endMin, notices: fit.notices, fixes };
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

/* ------------------------------ 설명 문구 맞추기 ------------------------------ */

const CAFE_SAYS = /카페(라|예요|이에요|로|입니다|라서)/;
const MEAL_SAYS = /(식당|맛집|밥집)(이라|이에요|으로|입니다|이라서)/;

/** 서버가 장소를 바꾸거나 AI가 착각해서, 중식당 이유에 "조용한 카페라 골랐어요" 같은 말이 남지 않게 */
function fixReasons(stops: EditorStop[]) {
  for (const s of stops) {
    const p = placeOf(s);
    if (!p.reason) continue;
    const slot = p.slotType;
    const wrong = (slot !== "CAFE" && CAFE_SAYS.test(p.reason)) || (slot === "CAFE" && MEAL_SAYS.test(p.reason));
    if (wrong) p.reason = `${categoryLabel(p.category)} 중에서 코스 동선과 취향에 맞는 곳으로 골랐어요`;
  }
}

/** 코스 한 줄 소개가 실제 장소와 어긋나면(카페가 없는데 "카페" 등) 실제 장소로 다시 써요 */
function consistentSummary(summary: string | undefined, stops: EditorStop[], region: string, ctx: MoveContext) {
  const slots = stops.map((s) => placeOf(s).slotType);
  const has = (t: string) => slots.includes(t as never);
  const text = summary?.trim() ?? "";
  const broken =
    !text ||
    (/카페/.test(text) && !has("CAFE")) ||
    (/(점심|저녁|식사|브런치|맛집)/.test(text) && !has("MEAL")) ||
    (/(술|와인|맥주|바에서)/.test(text) && !has("BAR"));
  if (!broken) return text;
  const parts = [...new Set(stops.map((s) => {
    const p = placeOf(s);
    return p.slotType === "MEAL" ? `${categoryLabel(p.category)} 식사` : p.slotType === "CAFE" ? "카페" : p.slotType === "BAR" ? "한잔" : categoryLabel(p.category);
  }))].slice(0, 4);
  const how = ctx.modes.includes("walk") && ctx.modes.length === 1 ? "걸어서 " : "";
  return `${region.split(",")[0].trim()} 일대에서 ${parts.join(", ")}까지 ${how}느긋하게 즐기는 코스예요.`;
}
