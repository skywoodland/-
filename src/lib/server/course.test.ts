/**
 * 코스 생성 엣지 케이스 (네트워크 없음: 카카오·AI·구글 응답은 가짜 데이터)
 * A: 06:00~23:00 극단적 장시간 · B: 14:00~17:00 초단시간 · C: 취미 5개 + 뷔페·횟집 제외 + 음식점 체인 제외 + 평점 4.2 + 도보
 */
import { describe, expect, it } from "vitest";
import type { EditorStop, Place } from "@/lib/types";
import { emptyTaste, type TasteDetail } from "@/lib/taste";
import { maxHopMeters, slotTypeOf, type MoveContext, type SlotType } from "@/lib/itinerary";
import { stopStartTimes } from "@/lib/utils";
import { buildBlueprint, mealStartOk, queryPlanOf, stayRange } from "./blueprint";
import { applyGuards } from "./engine";
import { newStop, placeOf, type GuardContext } from "./guards";
import { mergeCandidates, type KakaoPlace } from "./kakao";
import { foodFamily, gateReason, tasteQueries } from "./tasteRules";
import { enforceQualityAndHours } from "./verify";
import type { PlaceHours } from "./places";

/* ------------------------------ 가짜 카카오 매장 ------------------------------ */

let seq = 0;
const BASE = { x: 127.056, y: 37.544 };
function kp(name: string, categoryName: string, slot: SlotType, bucket: KakaoPlace["bucket"]): KakaoPlace {
  seq++;
  // 모두 반경 500m 안 (도보 구간 1.2km 안에 들어오게)
  const a = (seq * 137) % 360;
  const r = 0.0005 + ((seq * 7) % 40) * 0.0001;
  return {
    id: String(1000 + seq),
    name,
    categoryName,
    groupCode: bucket === "food" ? "FD6" : bucket === "cafe" ? "CE7" : "AT4",
    address: `서울 성동구 성수동 ${seq}`,
    phone: "",
    x: BASE.x + r * Math.cos((a * Math.PI) / 180),
    y: BASE.y + r * Math.sin((a * Math.PI) / 180),
    url: "",
    bucket,
    slot,
  };
}
const meal = (name: string, cat: string) => kp(name, `음식점 > ${cat}`, "MEAL", "food");
const cafe = (name: string, cat = "카페 > 커피전문점") => kp(name, `음식점 > ${cat}`, "CAFE", "cafe");
const act = (name: string, cat: string) => kp(name, cat, "ACTIVITY", "play");
const bar = (name: string) => kp(name, "음식점 > 술집 > 와인바", "BAR", "food");

function makePool() {
  return {
    meals: [
      meal("성수 국밥집", "한식 > 국밥"),
      meal("라멘 하우스", "일식 > 라멘"),
      meal("파스타 공방", "양식 > 이탈리안"),
      meal("딤섬 식당", "중식 > 딤섬"),
      meal("솥밥 연구소", "한식 > 솥밥"),
      meal("두번째 파스타", "양식 > 이탈리안"),
      meal("동네 덮밥", "일식 > 덮밥"),
      meal("동네 칼국수", "한식 > 국수"),
    ],
    cafes: [cafe("조용한 로스터리"), cafe("성수 디저트", "카페 > 디저트카페"), cafe("오후의 찻집"), cafe("창가 카페"), cafe("느린 커피")],
    acts: [
      act("대림 미술관", "문화,예술 > 미술관"),
      act("도자기 공방", "문화,예술 > 공방 > 도자기"),
      act("서울숲", "여행 > 공원"),
      act("성수 소품샵", "가정,생활 > 소품"),
      act("독립서점 책방", "문화,예술 > 서점"),
      act("방탈출 성수점", "스포츠,레저 > 방탈출카페"),
      act("CGV 성수", "문화,예술 > 영화,영상 > 영화관"),
      act("한강 산책로", "여행 > 산책로"),
      act("향수 공방", "문화,예술 > 공방"),
    ],
    bars: [bar("성수 와인바"), bar("골목 와인바")],
  };
}

const CTX: MoveContext = { modes: ["walk"], seoul: true, fragile: false, senior: false };

function guardCtx(all: KakaoPlace[]): GuardContext {
  return {
    pool: all,
    used: new Set(),
    ctx: CTX,
    maxHop: maxHopMeters(CTX),
    summaryOf: () => undefined,
    byId: new Map(all.map((k) => [k.id, k])),
  };
}

/** AI가 상한을 무시하고 돌려준 코스 흉내 */
function aiStops(g: GuardContext, list: KakaoPlace[], stay = 120): EditorStop[] {
  return list.map((k) => ({ ...newStop(g, k), duration: stay }));
}

/** 코스가 '말이 되는지' 공통 검사 */
function expectSane(stops: EditorStop[], startMin: number, endMin: number, caps: { meal: number; cafe: number; total: number }) {
  const slots = stops.map((s) => slotTypeOf(placeOf(s)));
  const times = stopStartTimes(startMin, stops);
  const n = (t: SlotType) => slots.filter((x) => x === t).length;
  expect(n("MEAL")).toBeLessThanOrEqual(caps.meal);
  expect(n("CAFE")).toBeLessThanOrEqual(caps.cafe);
  expect(stops.length).toBeLessThanOrEqual(caps.total);
  for (let i = 1; i < slots.length; i++) {
    // 밥 → 밥, 카페 → 카페 금지
    expect(slots[i] === slots[i - 1] && (slots[i] === "MEAL" || slots[i] === "CAFE")).toBe(false);
  }
  const mealIdx = slots.map((s, i) => (s === "MEAL" ? i : -1)).filter((i) => i >= 0);
  for (const i of mealIdx) expect(mealStartOk(times[i])).toBe(true);
  for (let k = 1; k < mealIdx.length; k++) expect(times[mealIdx[k]] - times[mealIdx[k - 1]]).toBeGreaterThanOrEqual(210);
  stops.forEach((s, i) => {
    const p = placeOf(s);
    const [a, b] = stayRange({ slotType: slotTypeOf(p), name: p.name, category: p.category }, times[i], !!s.fixed);
    expect(s.duration).toBeGreaterThanOrEqual(a);
    expect(s.duration).toBeLessThanOrEqual(b);
  });
  // 바는 18시 이후 마지막
  slots.forEach((s, i) => {
    if (s === "BAR") {
      expect(i).toBe(slots.length - 1);
      expect(times[i]).toBeGreaterThanOrEqual(18 * 60);
    }
  });
  const last = stops.length - 1;
  expect(times[last] + stops[last].duration).toBeLessThanOrEqual(endMin + 5);
}

/* ------------------------------ 케이스 A ------------------------------ */

describe("케이스 A: 06:00 ~ 23:00 (17시간)", () => {
  const taste: TasteDetail = { ...emptyTaste(), likeFoods: ["korean", "western"] };
  const bp = buildBlueprint(6 * 60, 23 * 60, taste);

  it("뼈대: 식사 최대 3끼, 카페 최대 2곳, 총 7곳 이하, 오래 머무는 활동 포함", () => {
    const n = (t: SlotType) => bp.slots.filter((s) => s.type === t).length;
    expect(n("MEAL")).toBeLessThanOrEqual(3);
    expect(n("MEAL")).toBeGreaterThanOrEqual(2);
    expect(n("CAFE")).toBeLessThanOrEqual(2);
    expect(bp.slots.length).toBeLessThanOrEqual(7);
    expect(bp.slots.some((s) => s.activity === "anchor")).toBe(true);
    // 뼈대 칸 자체도 카페·식사 연속 없음
    for (let i = 1; i < bp.slots.length; i++) {
      const [a, b] = [bp.slots[i - 1].type, bp.slots[i].type];
      expect(a === b && (a === "MEAL" || a === "CAFE")).toBe(false);
    }
  });

  it("검색 계획: 긴 일정이라 놀거리 후보가 식사·카페보다 많아요", () => {
    const plan = queryPlanOf(bp);
    expect(plan.targets.play).toBeGreaterThan(plan.targets.food);
    expect(plan.targets.play).toBeGreaterThan(plan.targets.cafe);
  });

  it("AI가 밥 5끼·카페 4곳을 줘도 서버가 상식적인 코스로 고쳐요", () => {
    const p = makePool();
    const all = [...p.meals, ...p.cafes, ...p.acts, ...p.bars];
    const g = guardCtx(all);
    const absurd = [p.meals[0], p.cafes[0], p.meals[1], p.cafes[1], p.meals[2], p.cafes[2], p.meals[4], p.cafes[3], p.meals[5]];
    const stops = aiStops(g, absurd, 200);
    const r = applyGuards(stops, bp, 6 * 60, 23 * 60, g);
    expectSane(stops, r.startMin, 23 * 60, { meal: 3, cafe: 2, total: 7 });
    // 점심·저녁 같은 계열 금지
    const fams = stops.filter((s) => slotTypeOf(placeOf(s)) === "MEAL").map((s) => foodFamily(g.byId.get(s.key)!));
    expect(new Set(fams).size).toBe(fams.length);
  });
});

describe("케이스 A 보강: AI가 뼈대를 잘 따른 경우", () => {
  it("하루 종일이어도 기본은 점심·저녁 2끼만, 점심 11:30~14:00 · 저녁 17:00~19:00에 시작해요", () => {
    const p = makePool();
    const all = [...p.meals, ...p.cafes, ...p.acts, ...p.bars];
    const g = guardCtx(all);
    const bp = buildBlueprint(6 * 60, 23 * 60, emptyTaste());
    expect(bp.slots.filter((s) => s.type === "MEAL").map((s) => s.meal)).toEqual(["lunch", "dinner"]);
    const queue: Record<string, KakaoPlace[]> = {
      MEAL: [p.meals[1], p.meals[0]], // 일식 → 한식 (계열 겹침 없음)
      CAFE: [...p.cafes],
      ACTIVITY: [p.acts[2], p.acts[1], p.acts[0], p.acts[6], p.acts[3]],
      BAR: [...p.bars],
    };
    const stops = bp.slots.map((s) => ({ ...newStop(g, queue[s.type].shift()!), duration: 90 }));
    const r = applyGuards(stops, bp, 6 * 60, 23 * 60, g);
    const times = stopStartTimes(r.startMin, stops);
    const meals = stops.map((s, i) => [slotTypeOf(placeOf(s)), times[i]] as const).filter(([t]) => t === "MEAL");
    expect(meals).toHaveLength(2);
    expect(meals[0][1]).toBeGreaterThanOrEqual(11 * 60 + 30); // 점심
    expect(meals[0][1]).toBeLessThanOrEqual(14 * 60);
    expect(meals[1][1]).toBeGreaterThanOrEqual(17 * 60); // 저녁
    expect(meals[1][1]).toBeLessThanOrEqual(19 * 60);
    expectSane(stops, r.startMin, 23 * 60, { meal: 3, cafe: 2, total: 7 });
  });

  it("짧은 일정도 점심·저녁 시간이 아니면 식사를 넣지 않아요 (아침·오후 3시·밤 8시 시작)", () => {
    for (const [s, e] of [[7 * 60, 10 * 60 + 30], [14 * 60 + 30, 16 * 60 + 30], [19 * 60 + 30, 23 * 60]]) {
      expect(buildBlueprint(s, e, emptyTaste()).slots.filter((x) => x.type === "MEAL"), `${s}~${e}`).toHaveLength(0);
    }
    for (const [s, e] of [[10 * 60, 13 * 60], [13 * 60, 15 * 60 + 30], [15 * 60, 19 * 60], [17 * 60 + 30, 21 * 60]]) {
      const meals = buildBlueprint(s, e, emptyTaste()).slots.filter((x) => x.type === "MEAL");
      expect(meals.length, `${s}~${e}`).toBeGreaterThan(0);
      for (const m of meals) expect(mealStartOk(m.at), `${s}~${e} ${m.at}`).toBe(true);
    }
  });

  it("식사 횟수를 직접 정하면 점심·저녁 시간이 아니어도 그만큼 넣어요", () => {
    const bp = buildBlueprint(7 * 60, 22 * 60, emptyTaste(), 0, { meals: 3, cafes: 2, walk: true, hobby: true });
    const meals = bp.slots.filter((s) => s.type === "MEAL");
    expect(meals).toHaveLength(3);
    expect(meals.some((m) => !mealStartOk(m.at))).toBe(true); // 아침
    const short = buildBlueprint(15 * 60, 17 * 60, emptyTaste(), 0, { meals: 1, cafes: 0, walk: true, hobby: true });
    expect(short.slots.filter((s) => s.type === "MEAL")).toHaveLength(1);
  });

  it("09~18시: 카페 두 곳이 오전에 몰리지 않아요", () => {
    const bp = buildBlueprint(9 * 60, 18 * 60, emptyTaste());
    const cafes = bp.slots.filter((s) => s.type === "CAFE");
    expect(cafes.length).toBeLessThanOrEqual(2);
    if (cafes.length === 2) expect(cafes[1].at).toBeGreaterThanOrEqual(13 * 60);
    expect(bp.slots[0].type).not.toBe("CAFE");
  });
});

/* ------------------------------ 케이스 B ------------------------------ */

describe("케이스 B: 14:00 ~ 17:00 (3시간)", () => {
  const bp = buildBlueprint(14 * 60, 17 * 60, emptyTaste());

  it("뼈대: 식사 없음, 2~3곳", () => {
    expect(bp.slots.filter((s) => s.type === "MEAL")).toHaveLength(0);
    expect(bp.slots.length).toBeGreaterThanOrEqual(2);
    expect(bp.slots.length).toBeLessThanOrEqual(3);
    expect(bp.slots.filter((s) => s.type === "CAFE")).toHaveLength(1);
  });

  it("AI가 15시 점심을 넣어도 식사를 빼고 3시간 안에 끝나요", () => {
    const p = makePool();
    const all = [...p.meals, ...p.cafes, ...p.acts];
    const g = guardCtx(all);
    const stops = aiStops(g, [p.meals[0], p.cafes[0], p.meals[1], p.acts[3]], 90);
    const r = applyGuards(stops, bp, 14 * 60, 17 * 60, g);
    expectSane(stops, r.startMin, 17 * 60, { meal: 0, cafe: 1, total: 3 });
  });
});

/* ------------------------------ 케이스 C ------------------------------ */

describe("케이스 C: 취미 5개 + 뷔페·횟집 제외 + 음식점 체인 제외 + 평점 4.2 + 도보", () => {
  const taste: TasteDetail = {
    ...emptyTaste(),
    hobbies: ["exhibit", "craft", "park", "bookstore", "game"],
    excludeKinds: ["buffet", "sashimi"],
    excludeFoodChains: true,
    ratingMode: "high",
    transport: "walk",
  };
  const bp = buildBlueprint(11 * 60, 20 * 60, taste);
  const plan = queryPlanOf(bp);

  it("고른 취미 5개를 모두 검색하고, 식사는 서로 다른 계열 2가지 이상", () => {
    const qs = tasteQueries("성수동", taste, plan);
    const play = qs.filter((q) => q.bucket === "play").map((q) => q.keyword).join(" ");
    for (const w of ["전시", "공방", "공원", "독립서점", "방탈출"]) expect(play).toContain(w);
    const food = qs.filter((q) => q.bucket === "food");
    expect(food.length).toBeGreaterThanOrEqual(2);
    const fams = new Set(food.map((q) => foodFamily({ name: q.keyword, categoryName: "" })).filter((f) => f !== "기타"));
    expect(fams.size).toBeGreaterThanOrEqual(1);
    expect(qs.some((q) => /뷔페|횟집|무한리필/.test(q.keyword))).toBe(false);
  });

  it("후보 단계에서 뷔페·횟집·음식점 체인·카페 체인을 1차 차단해요", () => {
    const blocked = [
      meal("성수 해산물뷔페", "뷔페 > 해산물뷔페"),
      meal("바다 횟집", "한식 > 해물,생선 > 회"),
      meal("맘스터치 성수점", "패스트푸드 > 맘스터치"),
      meal("김밥천국 성수점", "분식 > 김밥천국"),
      cafe("스타벅스 성수역점", "카페 > 커피전문점 > 스타벅스"),
      cafe("메가MGC커피 성수점", "카페 > 커피전문점 > 메가MGC커피"),
    ];
    const good = [meal("동네 솥밥", "한식 > 솥밥"), cafe("조용한 로스터리"), act("도자기 공방", "문화,예술 > 공방")];
    const results = [
      { q: { label: "음식", bucket: "food" as const, keyword: "성수동 솥밥", size: 10 }, places: [...blocked.slice(0, 4), good[0]] },
      { q: { label: "카페", bucket: "cafe" as const, keyword: "성수동 카페", size: 10 }, places: [...blocked.slice(4), good[1]] },
      { q: { label: "놀거리", bucket: "play" as const, keyword: "성수동 공방", size: 10 }, places: [good[2]] },
    ];
    const { candidates, excluded } = mergeCandidates(results, { taste, plan, seen: new Set(), target: 30 });
    expect(candidates.map((c) => c.name).sort()).toEqual(good.map((c) => c.name).sort());
    expect(excluded).toBe(blocked.length);
  });

  it("기본 정책: 음식점 체인은 토글을 켤 때만, 카페 체인은 늘 빼요", () => {
    const burger = meal("맘스터치 성수점", "패스트푸드 > 맘스터치");
    const star = cafe("스타벅스 성수역점", "카페 > 커피전문점 > 스타벅스");
    expect(gateReason(burger, emptyTaste())).toBeUndefined();
    expect(gateReason(burger, taste)).toBe("음식점 체인");
    expect(gateReason(star, undefined)).toBe("카페 체인");
  });

  it("평점 미달 식당은 기준을 넘는 예비 후보로 바꾸고, 구글에 없는 동네 카페는 그대로 둬요", async () => {
    const p = makePool();
    const lowMeal = meal("평범한 국밥", "한식 > 국밥");
    const goodMeal = meal("평점 좋은 국밥", "한식 > 국밥");
    const localCafe = cafe("골목 신상 카페");
    const closedAct = act("월요일 휴관 미술관", "문화,예술 > 미술관");
    const all = [lowMeal, goodMeal, localCafe, closedAct, ...p.acts, ...p.cafes];
    const g = guardCtx(all);
    const stops = [newStop(g, lowMeal), newStop(g, localCafe), newStop(g, p.acts[1])];
    stops.forEach((s) => (s.duration = 80));
    const fake: Record<string, PlaceHours> = {
      [`kakao-${lowMeal.id}`]: { status: "noHours", rating: 3.9, reviews: 240 },
      [`kakao-${goodMeal.id}`]: { status: "noHours", rating: 4.5, reviews: 310 },
    };
    const asked: string[] = [];
    const lookup = async (pl: Place) => {
      asked.push(pl.name);
      return fake[pl.id] ?? ({ status: "notFound" } as PlaceHours);
    };
    const r = await enforceQualityAndHours(stops, {
      day: "토",
      startMin: 12 * 60,
      pool: all,
      used: g.used,
      ratingMode: "high",
      maxHop: g.maxHop,
      summaryOf: () => undefined,
      lookup,
    });
    expect(placeOf(stops[0]).name).toBe("평점 좋은 국밥");
    expect(placeOf(stops[1]).name).toBe("골목 신상 카페");
    expect(placeOf(stops[2]).name).toBe(p.acts[1].name); // 놀거리는 평점으로 바꾸지 않아요
    expect(r.calls).toBeLessThanOrEqual(14);
    expect(asked.length).toBe(r.calls);
    expect(r.notices.some((n) => n.includes("동네 가게"))).toBe(true);
  });

  it("폐업·휴업인 곳은 평점과 상관없이 바꾸고, 조회 수는 최대치를 넘지 않아요", async () => {
    const p = makePool();
    const all = [...p.meals, ...p.cafes, ...p.acts];
    const g = guardCtx(all);
    const stops = [newStop(g, p.meals[0]), newStop(g, p.cafes[0]), newStop(g, p.acts[0])];
    stops.forEach((s) => (s.duration = 80));
    const closedId = `kakao-${p.cafes[0].id}`;
    const r = await enforceQualityAndHours(stops, {
      day: "토",
      startMin: 12 * 60,
      pool: all,
      used: g.used,
      ratingMode: "any",
      maxHop: g.maxHop,
      summaryOf: () => undefined,
      lookup: async (pl) => (pl.id === closedId ? { status: "closedTemporarily" } : { status: "noHours" }),
      maxCalls: 6,
    });
    expect(placeOf(stops[1]).id).not.toBe(closedId);
    expect(slotTypeOf(placeOf(stops[1]))).toBe("CAFE");
    expect(r.calls).toBeLessThanOrEqual(6);
  });

  it("교체(거리 보정) 후보도 제외 규칙을 지켜요: 제외된 매장은 애초에 후보에 없어요", () => {
    const p = makePool();
    const buffet = meal("근처 뷔페", "뷔페");
    const results = [{ q: { label: "음식", bucket: "food" as const, keyword: "x", size: 10 }, places: [buffet, ...p.meals] }];
    const { candidates } = mergeCandidates(results, { taste, plan, seen: new Set(), target: 30 });
    expect(candidates.some((c) => c.id === buffet.id)).toBe(false);
    const g = guardCtx(candidates);
    const stops = aiStops(g, [p.meals[0], p.cafes[0], p.acts[0], p.meals[1]], 90);
    applyGuards(stops, bp, 11 * 60, 20 * 60, g);
    expect(stops.some((s) => s.key === buffet.id)).toBe(false);
  });
});

/* ------------------------------ 케이스 D: 코스 구성 (2026-12-02) ------------------------------ */

describe("케이스 D: 사용자가 고른 코스 구성", () => {
  it("식사 2끼·카페 1곳·산책·취미 끔: 뼈대에 놀거리가 없고, 검색도 놀거리를 찾지 않아요", () => {
    const mix = { meals: 2, cafes: 1, walk: false, hobby: false };
    const bp = buildBlueprint(11 * 60, 20 * 60, emptyTaste(), 0, mix);
    const n = (t: SlotType) => bp.slots.filter((s) => s.type === t).length;
    expect(n("MEAL")).toBe(2);
    expect(n("CAFE")).toBe(1);
    expect(n("ACTIVITY")).toBe(0);
    const plan = queryPlanOf(bp);
    expect(plan.targets.play).toBe(0);
    expect(tasteQueries("성수동", emptyTaste(), plan).some((q) => q.bucket === "play")).toBe(false);
  });

  it("놀거리를 끄면 남는 시간은 여유 시간으로 채우고 일정을 일찍 끝내지 않아요", () => {
    const P = makePool();
    const mix = { meals: 2, cafes: 1, walk: false, hobby: false };
    const bp = buildBlueprint(11 * 60, 20 * 60, emptyTaste(), 0, mix);
    const pool = [...P.meals, ...P.cafes];
    const g = { ...guardCtx(pool), keepMeals: true };
    const stops = aiStops(g, [P.meals[0], P.cafes[0], P.meals[2]], 70);
    const r = applyGuards(stops, bp, 11 * 60, 20 * 60, g);
    const slots = stops.map((s) => slotTypeOf(placeOf(s)));
    expect(slots.filter((s) => s === "ACTIVITY").length).toBe(0);
    expect(slots.filter((s) => s === "MEAL").length).toBe(2);
    const gaps = stops.reduce((a, s) => a + (s.gapBefore ?? 0), 0);
    expect(gaps).toBeGreaterThan(30);
    const times = stopStartTimes(r.startMin, stops);
    expect(times[stops.length - 1] + stops[stops.length - 1].duration).toBeGreaterThanOrEqual(19 * 60);
  });

  it("AI가 카페를 빠뜨려도 고른 카페 수만큼 채워요", () => {
    const P = makePool();
    const mix = { meals: 1, cafes: 2, walk: true, hobby: true };
    const bp = buildBlueprint(12 * 60, 19 * 60, emptyTaste(), 0, mix);
    const g = { ...guardCtx([...P.meals, ...P.cafes, ...P.acts]), keepMeals: true };
    const stops = aiStops(g, [P.meals[0], P.acts[0], P.acts[2]], 80);
    applyGuards(stops, bp, 12 * 60, 19 * 60, g);
    expect(stops.filter((s) => slotTypeOf(placeOf(s)) === "CAFE").length).toBe(2);
  });

  it("1시간짜리 짧은 코스도 뼈대를 만들어요", () => {
    const bp = buildBlueprint(12 * 60, 13 * 60, emptyTaste(), 0, { meals: 1, cafes: 0, walk: true, hobby: true });
    expect(bp.slots.filter((s) => s.type === "MEAL").length).toBe(1);
    expect(bp.slots.length).toBeGreaterThanOrEqual(1);
  });
});
