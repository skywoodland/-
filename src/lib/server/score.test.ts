/**
 * 후보 품질 2단계 (2026-12-03): 점수 함수 · 칸별 shortlist · PlaceStat 캐시 연결 (네트워크·DB 없음)
 */
import { beforeEach, describe, expect, it } from "vitest";
import { emptyTaste, type TasteDetail } from "@/lib/taste";
import type { Place } from "@/lib/types";
import type { SlotType } from "@/lib/itinerary";
import type { BlueprintSlot } from "./blueprint";
import type { KakaoPlace } from "./kakao";
import type { PlaceHours } from "./places";
import { prefetchPlaceStats, resetPlaceStatMemory, type PlaceStatValue, type StatCache } from "./placeStats";
import { rngFor } from "./rng";
import {
  HISTORY_PENALTY,
  NEUTRAL,
  bayesianRating,
  buildShortlists,
  buzzPart,
  prefetchOrder,
  qualityPart,
  routePart,
  scorePlace,
  softmaxSample,
  tastePart,
  type QualityStat,
  type ScoreContext,
} from "./score";
import { enforceQualityAndHours } from "./verify";
import { toPlace } from "./toPlace";

/* ------------------------------ 가짜 매장 ------------------------------ */

let seq = 0;
const CENTER = { x: 127.056, y: 37.544 };
function kp(name: string, categoryName: string, slot: SlotType, meters = 300): KakaoPlace {
  seq++;
  const a = (seq * 137) % 360;
  const deg = meters / 111320;
  return {
    id: String(5000 + seq),
    name,
    categoryName,
    groupCode: slot === "CAFE" ? "CE7" : slot === "ACTIVITY" ? "AT4" : "FD6",
    address: `서울 성동구 성수동 ${seq}`,
    phone: "",
    // 경도 1도는 위도에 따라 짧아져요 (방향과 상관없이 같은 거리가 되게)
    x: CENTER.x + (deg * Math.cos((a * Math.PI) / 180)) / Math.cos((CENTER.y * Math.PI) / 180),
    y: CENTER.y + deg * Math.sin((a * Math.PI) / 180),
    url: "",
    bucket: slot === "CAFE" ? "cafe" : slot === "ACTIVITY" ? "play" : "food",
    slot,
  };
}
const meal = (name: string, cat: string, m?: number) => kp(name, `음식점 > ${cat}`, "MEAL", m);
const cafe = (name: string, cat = "카페 > 커피전문점", m?: number) => kp(name, `음식점 > ${cat}`, "CAFE", m);
const act = (name: string, cat: string, m?: number) => kp(name, cat, "ACTIVITY", m);

const taste = (over: Partial<TasteDetail> = {}): TasteDetail => ({ ...emptyTaste(), ...over });
const ctxOf = (over: Partial<ScoreContext> = {}): ScoreContext => ({ anchors: [CENTER], radius: 1500, ...over });

/* ------------------------------ 품질 ------------------------------ */

describe("품질 점수", () => {
  it("베이지안 평균: 리뷰가 적을수록 전체 평균(C) 쪽으로 당겨요", () => {
    expect(bayesianRating(5, 0)).toBe(4);
    expect(bayesianRating(5, 2)).toBeCloseTo((2 * 5 + 20 * 4) / 22);
    expect(bayesianRating(4.6, 2000)).toBeGreaterThan(4.55);
    // 리뷰 2개 5.0점 < 리뷰 500개 4.6점
    expect(bayesianRating(5, 2)).toBeLessThan(bayesianRating(4.6, 500));
  });

  it("값이 없는 곳(구글에 없음·리뷰 5개 미만)은 중간값이라 동네 가게가 불리하지 않아요", () => {
    expect(qualityPart(undefined)).toBe(NEUTRAL);
    expect(qualityPart({ status: "notFound" })).toBe(NEUTRAL);
    expect(qualityPart({ status: "ok", rating: 4.9, reviews: 3 })).toBe(NEUTRAL);
    // 평범한 곳(4.1점 · 리뷰 100)과 비슷한 자리
    expect(Math.abs(qualityPart({ status: "ok", rating: 4.15, reviews: 100 }) - NEUTRAL)).toBeLessThan(0.1);
    // 확실히 나쁜 곳보다는 위, 확실히 좋은 곳보다는 아래
    expect(qualityPart({ status: "ok", rating: 3.5, reviews: 200 })).toBeLessThan(NEUTRAL);
    expect(qualityPart({ status: "ok", rating: 4.7, reviews: 300 })).toBeGreaterThan(NEUTRAL);
  });

  it("리뷰 2개 5.0점이 리뷰 많은 4.6점을 이기지 못해요", () => {
    const few = qualityPart({ rating: 5, reviews: 6 });
    const many = qualityPart({ rating: 4.6, reviews: 800 });
    expect(many).toBeGreaterThan(few);
  });

  it("'숨은 로컬'은 리뷰가 많은 곳을 감점하고, '검증된 인기'는 리뷰가 많은 곳을 더 쳐줘요", () => {
    const famous: QualityStat = { rating: 4.6, reviews: 3000 };
    const local: QualityStat = { rating: 4.6, reviews: 120 };
    expect(qualityPart(local, "hidden")).toBeGreaterThan(qualityPart(famous, "hidden"));
    expect(qualityPart(famous, "proven")).toBeGreaterThan(qualityPart(local, "proven"));
    // 300개까지는 감점 없음
    expect(qualityPart({ rating: 4.6, reviews: 300 }, "hidden")).toBeGreaterThanOrEqual(qualityPart({ rating: 4.6, reviews: 120 }, "hidden"));
  });

  it("화제성(네이버 블로그 글 수)은 없으면 중간값, 숨은 로컬은 거꾸로", () => {
    expect(buzzPart(undefined)).toBe(NEUTRAL);
    expect(buzzPart({ naverBlogCount: 3000 })).toBeGreaterThan(buzzPart({ naverBlogCount: 10 }));
    expect(buzzPart({ naverBlogCount: 3000 }, "hidden")).toBeLessThan(buzzPart({ naverBlogCount: 10 }, "hidden"));
  });
});

/* ------------------------------ 취향·동선 ------------------------------ */

describe("취향 적합도 · 동선", () => {
  it("식사: 1순위 계열 > 2순위 계열 > 다른 계열, 좋아하는 음식이 없으면 중간값", () => {
    const t = taste({ likeFoods: ["japanese", "western"] });
    const ramen = meal("라멘집", "일식 > 라멘");
    const pasta = meal("파스타집", "양식 > 이탈리안");
    const gukbap = meal("국밥집", "한식 > 국밥");
    expect(tastePart(ramen, t)).toBeGreaterThan(tastePart(pasta, t));
    expect(tastePart(pasta, t)).toBeGreaterThan(tastePart(gukbap, t));
    expect(tastePart(gukbap, taste())).toBe(NEUTRAL);
    // 한식을 좋아하면 고깃집도 어느 정도 맞아요
    expect(tastePart(meal("고깃집", "한식 > 육류,고기"), taste({ likeFoods: ["korean"] }))).toBeGreaterThan(tastePart(pasta, taste({ likeFoods: ["korean"] })));
  });

  it("놀거리: 고른 취미와 맞으면 높고, 칸 성격(오래 머무는 활동·산책)도 봐요", () => {
    const t = taste({ hobbies: ["exhibit"] });
    const museum = act("미술관", "문화,예술 > 미술관");
    const shop = act("소품샵", "가정,생활 > 소품");
    expect(tastePart(museum, t)).toBeGreaterThan(tastePart(shop, t));
    const walkSlot: BlueprintSlot = { type: "ACTIVITY", activity: "walk", at: 600 };
    const park = act("공원", "여행 > 공원");
    expect(tastePart(park, taste(), walkSlot)).toBeGreaterThan(tastePart(museum, taste(), walkSlot));
  });

  it("동선: 기준점에서 가까울수록 높고, 반경 밖이면 0", () => {
    const near = meal("가까운 집", "한식", 100);
    const far = meal("먼 집", "한식", 3000);
    expect(routePart(near, [CENTER], 1500)).toBeGreaterThan(0.9);
    expect(routePart(far, [CENTER], 1500)).toBe(0);
    // 필수 장소가 여러 곳이면 가장 가까운 곳 기준
    expect(routePart(far, [CENTER, { x: far.x, y: far.y }], 1500)).toBeCloseTo(1);
    expect(routePart(near, [], 1500)).toBe(NEUTRAL);
  });
});

/* ------------------------------ 합치기 ------------------------------ */

describe("scorePlace", () => {
  it("지난 코스에 들어간 곳은 감점, 폐업·휴업은 -1", () => {
    const a = meal("단골집", "한식");
    const base = scorePlace(a, ctxOf()).total;
    expect(scorePlace(a, ctxOf({ avoidIds: new Set([a.id]) })).total).toBeCloseTo(base - HISTORY_PENALTY);
    const stats = new Map<string, QualityStat>([[a.id, { status: "closedPermanently", rating: 4.8, reviews: 900 }]]);
    const s = scorePlace(a, ctxOf({ stats }));
    expect(s.closed).toBe(true);
    expect(s.total).toBe(-1);
  });

  it("평점 기준을 고르면 품질 차이가 점수에 더 크게 반영돼요", () => {
    const good = meal("좋은 집", "한식", 300);
    const bad = meal("아쉬운 집", "한식", 300);
    const stats = new Map<string, QualityStat>([
      [good.id, { status: "ok", rating: 4.7, reviews: 400 }],
      [bad.id, { status: "ok", rating: 3.6, reviews: 400 }],
    ]);
    const gap = (mode: TasteDetail["ratingMode"]) => {
      const c = ctxOf({ stats, taste: taste({ ratingMode: mode }) });
      return scorePlace(good, c).total - scorePlace(bad, c).total;
    };
    expect(gap("any")).toBeGreaterThan(0);
    expect(gap("high")).toBeGreaterThan(gap("any"));
  });

  it("놀거리는 평점 가중치가 절반이에요", () => {
    const park = act("공원", "여행 > 공원");
    const park2 = act("다른 공원", "여행 > 공원");
    const food = meal("식당", "한식");
    const food2 = meal("다른 식당", "한식");
    const stats = new Map<string, QualityStat>([
      [park.id, { rating: 4.8, reviews: 500 }],
      [park2.id, { rating: 3.6, reviews: 500 }],
      [food.id, { rating: 4.8, reviews: 500 }],
      [food2.id, { rating: 3.6, reviews: 500 }],
    ]);
    const c = ctxOf({ stats });
    const actGap = scorePlace(park, c).quality - scorePlace(park2, c).quality;
    const mealGap = scorePlace(food, c).quality - scorePlace(food2, c).quality;
    expect(actGap).toBeCloseTo(mealGap); // 품질 부분은 같고
    const totalAct = scorePlace(park, c).total - scorePlace(park2, c).total;
    const totalMeal = scorePlace(food, c).total - scorePlace(food2, c).total;
    expect(totalAct).toBeCloseTo(totalMeal / 2); // 합계에는 절반만
  });

  it("직접 입력 요청으로 찾은 곳은 가산", () => {
    const a = meal("요청 식당", "한식");
    expect(scorePlace({ ...a, requested: true }, ctxOf()).total).toBeGreaterThan(scorePlace(a, ctxOf()).total);
  });
});

/* ------------------------------ 소프트맥스 · shortlist ------------------------------ */

describe("소프트맥스 샘플링", () => {
  const items = ["a", "b", "c", "d", "e"].map((item, i) => ({ item, score: 1 - i * 0.1 }));

  it("같은 시드면 같은 결과, 비복원", () => {
    const x = softmaxSample(items, 3, 0.08, rngFor("s", "t"));
    expect(x).toEqual(softmaxSample(items, 3, 0.08, rngFor("s", "t")));
    expect(new Set(x).size).toBe(3);
  });

  it("온도가 낮으면 1등 위주, 높으면 고르게", () => {
    const firstPick = (T: number) => {
      let top = 0;
      for (let i = 0; i < 300; i++) if (softmaxSample(items, 1, T, rngFor(`seed${i}`))[0] === "a") top++;
      return top / 300;
    };
    expect(firstPick(0.01)).toBeGreaterThan(0.95);
    expect(firstPick(1)).toBeLessThan(0.4);
  });

  it("penalize로 같은 종류가 한 칸에 몰리지 않게", () => {
    const same = [
      { item: "일식1", score: 1 },
      { item: "일식2", score: 0.99 },
      { item: "한식1", score: 0.95 },
    ];
    let mixed = 0;
    for (let i = 0; i < 200; i++) {
      const two = softmaxSample(same, 2, 0.05, rngFor(`p${i}`), (a, b) => (a.slice(0, 2) === b.slice(0, 2) ? 0.05 : 1));
      if (two.some((x) => x.startsWith("한식"))) mixed++;
    }
    expect(mixed / 200).toBeGreaterThan(0.8);
  });
});

describe("칸별 shortlist", () => {
  const slots: BlueprintSlot[] = [
    { type: "MEAL", meal: "lunch", at: 12 * 60 },
    { type: "CAFE", at: 13 * 60 + 30 },
    { type: "ACTIVITY", activity: "anchor", at: 15 * 60 },
    { type: "MEAL", meal: "dinner", at: 18 * 60 },
  ];
  const pool = () => [
    ...["국밥", "라멘", "파스타", "딤섬", "솥밥", "덮밥", "칼국수", "피자", "스시", "쌀국수"].map((n, i) =>
      meal(`${n}집`, ["한식 > 국밥", "일식 > 라멘", "양식 > 이탈리안", "중식 > 딤섬", "한식 > 솥밥", "일식 > 덮밥", "한식 > 국수", "양식 > 피자", "일식 > 초밥", "아시아음식 > 베트남음식"][i]),
    ),
    ...["로스터리", "디저트", "찻집", "창가", "느린"].map((n) => cafe(`${n} 카페`)),
    act("미술관", "문화,예술 > 미술관"),
    act("도자기 공방", "문화,예술 > 공방"),
    act("방탈출", "스포츠,레저 > 방탈출카페"),
    act("영화관", "문화,예술 > 영화관"),
    act("공원", "여행 > 공원"),
    act("소품샵", "가정,생활 > 소품"),
  ];

  it("칸마다 같은 종류 3~5곳, 칸끼리 겹치지 않고, 시드가 같으면 같아요", () => {
    const p = pool();
    const a = buildShortlists(slots, p, ctxOf({ taste: taste() }), rngFor("x", "shortlist"));
    const b = buildShortlists(slots, p, ctxOf({ taste: taste() }), rngFor("x", "shortlist"));
    expect(a.map((s) => s.places.map((k) => k.id))).toEqual(b.map((s) => s.places.map((k) => k.id)));
    a.forEach((s) => {
      expect(s.places.length).toBeGreaterThanOrEqual(3);
      expect(s.places.length).toBeLessThanOrEqual(5);
      expect(s.places.every((k) => k.slot === s.slot.type)).toBe(true);
    });
    const ids = a.flatMap((s) => s.places.map((k) => k.id));
    expect(new Set(ids).size).toBe(ids.length);
    // '오래 머무는 활동' 칸은 그 성격 후보로
    expect(a[2].places.every((k) => !/공원|소품/.test(k.name))).toBe(true);
  });

  it("폐업으로 알려진 곳은 빼고, 평점 좋은 곳이 더 자주 뽑혀요 (그래도 늘 같은 곳만은 아님)", () => {
    const p = pool();
    const meals = p.filter((k) => k.slot === "MEAL");
    const stats = new Map<string, QualityStat>(meals.map((k, i) => [k.id, { status: "ok", rating: i < 3 ? 4.8 : 3.7, reviews: 400 }]));
    stats.set(meals[0].id, { status: "closedPermanently", rating: 4.9, reviews: 900 });
    const c = ctxOf({ stats, taste: taste({ ratingMode: "high" }) });
    let good = 0;
    let total = 0;
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const s = buildShortlists(slots.slice(0, 1), p, c, rngFor(`q${i}`));
      expect(s[0].places.some((k) => k.id === meals[0].id)).toBe(false);
      for (const k of s[0].places) {
        total++;
        if (k.id === meals[1].id || k.id === meals[2].id) good++;
        seen.add(k.id);
      }
    }
    // 좋은 2곳은 전체 9곳 중 22%지만 훨씬 자주
    expect(good / total).toBeGreaterThan(0.35);
    expect(seen.size).toBeGreaterThan(4);
  });

  it("미리 조회 순서: 칸마다 돌아가며 그 종류의 상위 후보부터", () => {
    const p = pool();
    const order = prefetchOrder(slots, p, ctxOf({ taste: taste({ likeFoods: ["japanese"] }) }));
    expect(order).toHaveLength(p.length);
    expect(order.slice(0, 4).map((k) => k.slot)).toEqual(["MEAL", "CAFE", "ACTIVITY", "MEAL"]);
    // 1순위 음식(일식)이 먼저
    expect(/라멘|덮밥|스시/.test(order[0].name)).toBe(true);
  });
});

/* ------------------------------ PlaceStat 캐시 연결 ------------------------------ */

function memCache(init: [string, PlaceHours][] = []) {
  const store = new Map<string, PlaceStatValue>(init.map(([id, h]) => [id, { ...h, fetchedAt: Date.now() }]));
  const writes: string[] = [];
  const cache: StatCache = {
    async read(ids) {
      return new Map(ids.filter((id) => store.has(id)).map((id) => [id, store.get(id)!]));
    },
    async write(entries) {
      for (const [id, h] of entries) {
        writes.push(id);
        store.set(id, { ...h, fetchedAt: Date.now() });
      }
    },
  };
  return { cache, store, writes };
}

describe("PlaceStat 캐시", () => {
  beforeEach(() => resetPlaceStatMemory());

  it("미리 조회: 캐시에 있는 곳은 조회하지 않고, 상한까지만 새로 조회해 저장해요 (실패는 저장 안 함)", async () => {
    const places = Array.from({ length: 8 }, (_, i) => meal(`식당${i}`, "한식"));
    const { cache, writes } = memCache([[places[0].id, { status: "ok", rating: 4.5, reviews: 100 }]]);
    const asked: string[] = [];
    const r = await prefetchPlaceStats(places, {
      cache,
      maxCalls: 3,
      lookup: async (p) => {
        asked.push(p.id);
        if (p.id === places[2].id) throw new Error("네트워크");
        return { status: "ok", rating: 4.1, reviews: 50 };
      },
    });
    expect(r.hits).toBe(1);
    expect(r.calls).toBe(3);
    expect(asked).toEqual([places[1].id, places[2].id, places[3].id]);
    expect(writes.sort()).toEqual([places[1].id, places[3].id].sort());
    expect(r.stats.has(places[0].id) && r.stats.has(places[1].id) && !r.stats.has(places[2].id)).toBe(true);
  });

  it("미리 조회가 늦으면 기다리지 않고 온 것만 써요 (늦게 온 것도 캐시에는 저장)", async () => {
    const places = [meal("빠른 집", "한식"), meal("느린 집", "한식")];
    const { cache, store } = memCache();
    const r = await prefetchPlaceStats(places, {
      cache,
      maxCalls: 2,
      timeoutMs: 30,
      lookup: (p) => new Promise((ok) => setTimeout(() => ok({ status: "ok", rating: 4.2, reviews: 30 }), p.name === "빠른 집" ? 1 : 120)),
    });
    expect(r.stats.has(places[0].id)).toBe(true);
    expect(r.stats.has(places[1].id)).toBe(false);
    expect(r.late).toBe(1);
    await new Promise((ok) => setTimeout(ok, 200));
    expect(store.has(places[1].id)).toBe(true);
  });

  it("구글 검증: 캐시에 있는 곳은 조회 수를 쓰지 않고, 새로 조회한 결과는 캐시에 저장해요", async () => {
    const lunch = meal("점심집", "한식 > 국밥");
    const cafeA = cafe("카페 A");
    const park = act("공원", "여행 > 공원");
    const pool = [lunch, cafeA, park, meal("예비 식당", "일식 > 라멘"), cafe("예비 카페")];
    const { cache, writes } = memCache([
      [lunch.id, { status: "ok", rating: 4.5, reviews: 200 }],
      [cafeA.id, { status: "noHours", rating: 4.3, reviews: 80 }],
    ]);
    const stops = [lunch, cafeA, park].map((k) => ({ key: k.id, options: [toPlace(k)], selected: 0, duration: 80 }));
    const asked: string[] = [];
    const r = await enforceQualityAndHours(stops, {
      day: "토",
      startMin: 12 * 60,
      pool,
      used: new Set(stops.map((s) => s.key)),
      ratingMode: "any",
      maxHop: 1200,
      summaryOf: () => undefined,
      lookup: async (p: Place) => {
        asked.push(p.name);
        return { status: "noHours" };
      },
      cache,
    });
    expect(asked).toEqual(["공원"]);
    expect(r.calls).toBe(1);
    expect(r.cacheHits).toBe(2);
    expect(writes).toEqual([park.id]);
    expect(stops[0].options[0].googleRating).toBe(4.5);
  });

  it("캐시에 폐업으로 남은 곳은 조회 없이 바꿔요", async () => {
    const closed = cafe("문 닫은 카페");
    const other = cafe("열린 카페");
    const { cache } = memCache([
      [closed.id, { status: "closedPermanently" }],
      [other.id, { status: "noHours", rating: 4.4, reviews: 60 }],
    ]);
    const stops = [{ key: closed.id, options: [toPlace(closed)], selected: 0, duration: 60 }];
    const r = await enforceQualityAndHours(stops, {
      day: "토",
      startMin: 14 * 60,
      pool: [closed, other],
      used: new Set([closed.id]),
      ratingMode: "any",
      maxHop: 1200,
      summaryOf: () => undefined,
      lookup: async () => {
        throw new Error("조회하면 안 돼요");
      },
      cache,
    });
    expect(stops[0].options[0].name).toBe("열린 카페");
    expect(r.calls).toBe(0);
  });
});
