/**
 * 행동 기반 보정 3단계 (2026-12-03): 행동 기록 비교 · 집계 증분 · 행동 점수 · 노출 패널티 (네트워크·DB 없음)
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SlotType } from "@/lib/itinerary";
import type { EditorStop, Place } from "@/lib/types";
import type { BlueprintSlot } from "./blueprint";
import type { KakaoPlace } from "./kakao";
import {
  applyDelta,
  decayRecent,
  dedupeEvents,
  deltasOf,
  diffCourseEvents,
  publishEvents,
  readPlaceFeedback,
  recordPlaceEvents,
  resetPlaceFeedbackMemory,
  shownEvents,
  RECENT_TAU_MS,
} from "./placeEvents";
import { rngFor } from "./rng";
import { BEHAVIOR, behaviorPart, buildShortlists, exposurePenalty, scorePlace, type FeedbackStat, type ScoreContext } from "./score";

/* ------------------------------ 코스 만들기 도우미 ------------------------------ */

const place = (n: number, extra: Partial<Place> = {}): Place =>
  ({ id: `kakao-${n}`, name: `장소${n}`, category: "음식점 > 한식", emoji: "", hue: 0, summary: ["", "", ""], menuTags: [], spotTags: [], ...extra }) as Place;
const stop = (key: string, ids: number[], selected = 0, extra: Partial<EditorStop> = {}): EditorStop => ({
  key,
  options: ids.map((n) => place(n)),
  selected,
  duration: 60,
  ...extra,
});
const types = (evs: { placeId: string; type: string }[]) => evs.map((e) => `${e.type}:${e.placeId}`).sort();

describe("행동 기록: 코스 비교", () => {
  it("새 코스는 필수 장소·카카오가 아닌 장소를 빼고 shown", () => {
    const evs = shownEvents([stop("a", [1]), stop("b", [2], 0, { fixed: true }), { ...stop("c", [3]), options: [place(3, { id: "mock-3" })] }]);
    expect(types(evs)).toEqual(["shown:1"]);
    expect(evs[0]).toMatchObject({ name: "장소1", category: "음식점 > 한식" });
  });

  it("바꾸기: 예전 곳 swapped_out, 새 곳 shown", () => {
    const prev = [stop("a", [1, 11, 12]), stop("b", [2])];
    const next = [stop("a", [1, 11, 12], 2), stop("b", [2])];
    expect(types(diffCourseEvents(prev, next))).toEqual(["shown:12", "swapped_out:1"]);
  });

  it("월드컵: 진 후보가 '이미 본 곳'에 늘면 우승한 곳 won (지금 장소가 이겨도 won)", () => {
    const prev = [stop("a", [1, 11, 12])];
    const challenger = [stop("a", [11, 12], 0, { seenIds: ["kakao-13"] })];
    expect(types(diffCourseEvents(prev, challenger))).toEqual(["shown:11", "swapped_out:1", "won:11"]);
    const defended = [stop("a", [1, 12], 0, { seenIds: ["kakao-11"] })];
    expect(types(diffCourseEvents(prev, defended))).toEqual(["won:1"]);
  });

  it("빼기는 removed, 다시 짜기(새 자리가 함께 생김)는 swapped_out, 순서만 바뀌면 기록 없음", () => {
    const prev = [stop("a", [1]), stop("b", [2]), stop("c", [3])];
    expect(types(diffCourseEvents(prev, [stop("a", [1]), stop("c", [3])]))).toEqual(["removed:2"]);
    expect(types(diffCourseEvents(prev, [stop("a", [1]), stop("x", [9]), stop("c", [3])]))).toEqual(["shown:9", "swapped_out:2"]);
    expect(diffCourseEvents(prev, [stop("c", [3]), stop("a", [1]), stop("b", [2])])).toEqual([]);
    // 다시 짜기로 자리 key가 모두 바뀌어도 그대로 남은 장소는 기록 없음
    expect(types(diffCourseEvents(prev, [stop("p", [1]), stop("q", [7])]))).toEqual(["shown:7", "swapped_out:2", "swapped_out:3"]);
  });

  it("장소 넣기는 shown, 필수 장소는 바뀌어도 기록 없음", () => {
    const prev = [stop("a", [1]), stop("f", [5], 0, { fixed: true })];
    expect(types(diffCourseEvents(prev, [...prev, stop("add-1", [8])]))).toEqual(["shown:8"]);
    expect(diffCourseEvents(prev, [stop("a", [1])])).toEqual([]);
  });

  it("게시: 남은 곳 kept, 사진 올린 곳 verified, 별점은 값과 함께 rated", () => {
    const evs = publishEvents([stop("a", [1]), stop("b", [2]), stop("f", [5], 0, { fixed: true })], [0, 2], { 1: 4, 2: 5 });
    expect(types(evs)).toEqual(["kept:1", "kept:2", "rated:2", "verified:1"]);
    expect(evs.find((e) => e.type === "rated")?.value).toBe(4);
  });

  it("같은 코스에서 같은 (장소, 종류)는 한 번만", () => {
    const evs = [...shownEvents([stop("a", [1])]), ...shownEvents([stop("a", [1])]), ...shownEvents([stop("b", [2])])];
    expect(types(dedupeEvents(evs, [{ placeId: "2", type: "shown" }]))).toEqual(["shown:1"]);
  });
});

describe("집계 증분", () => {
  it("기록 묶음 → 장소별 증분, 최근 노출은 감쇠한 뒤 더해요", () => {
    const d = deltasOf([
      { placeId: "1", type: "shown" },
      { placeId: "1", type: "swapped_out" },
      { placeId: "1", type: "rated", value: 5 },
      { placeId: "2", type: "won" },
    ]);
    expect(d.get("1")).toMatchObject({ shown: 1, swapped: 1, ratingSum: 5, ratingCount: 1, recentShown7d: 1 });
    expect(d.get("2")).toMatchObject({ won: 1, shown: 0 });
    const t0 = 1_000_000_000_000;
    const a = applyDelta(undefined, d.get("1")!, t0);
    const b = applyDelta(a, d.get("1")!, t0 + RECENT_TAU_MS);
    expect(b.shown).toBe(2);
    expect(b.recentShown7d).toBeCloseTo(Math.exp(-1) + 1, 5);
    expect(decayRecent(7, t0, t0)).toBe(7);
  });

  describe("DB 없이 (메모리 저장소)", () => {
    const url = process.env.DATABASE_URL;
    beforeEach(() => {
      delete process.env.DATABASE_URL;
      resetPlaceFeedbackMemory();
    });
    afterEach(() => {
      if (url) process.env.DATABASE_URL = url;
      delete process.env.PLACE_FEEDBACK;
    });

    it("기록하면 집계를 읽을 수 있고, 같은 코스 중복은 세지 않아요", async () => {
      expect(await recordPlaceEvents(shownEvents([stop("a", [1]), stop("b", [2])]), { courseId: "c1" })).toBe(2);
      expect(await recordPlaceEvents(shownEvents([stop("a", [1])]), { courseId: "c1" })).toBe(0);
      await recordPlaceEvents(shownEvents([stop("a", [1])]), { courseId: "c2" });
      const fb = await readPlaceFeedback(["1", "2", "3"]);
      expect(fb.get("1")?.shown).toBe(2);
      expect(fb.get("2")?.shown).toBe(1);
      expect(fb.has("3")).toBe(false);
    });

    it("PLACE_FEEDBACK=off면 집계를 읽지 않아요 (점수 영향 없음)", async () => {
      await recordPlaceEvents(shownEvents([stop("a", [1])]), { courseId: "c1" });
      process.env.PLACE_FEEDBACK = "off";
      expect((await readPlaceFeedback(["1"])).size).toBe(0);
    });
  });
});

/* ------------------------------ 점수 반영 ------------------------------ */

const fb = (over: Partial<FeedbackStat> = {}): FeedbackStat => ({
  shown: 0,
  kept: 0,
  swapped: 0,
  removed: 0,
  won: 0,
  verified: 0,
  ratingSum: 0,
  ratingCount: 0,
  recentShown7d: 0,
  ...over,
});

let seq = 0;
function kp(name: string, slot: SlotType = "MEAL"): KakaoPlace {
  seq++;
  return {
    id: String(7000 + seq),
    name,
    categoryName: slot === "CAFE" ? "음식점 > 카페" : "음식점 > 한식",
    groupCode: slot === "CAFE" ? "CE7" : "FD6",
    address: "",
    phone: "",
    x: 127.056,
    y: 37.544,
    url: "",
    bucket: slot === "CAFE" ? "cafe" : "food",
    slot,
  };
}
const ctxOf = (feedback?: Map<string, FeedbackStat>): ScoreContext => ({ anchors: [{ x: 127.056, y: 37.544 }], radius: 1500, feedback });

describe("행동 점수", () => {
  it("기록이 없으면 0 (예전 점수 그대로)", () => {
    expect(behaviorPart(undefined)).toBe(0);
    expect(behaviorPart(fb())).toBe(0);
    const k = kp("가게");
    expect(scorePlace(k, ctxOf()).total).toBe(scorePlace(k, ctxOf(new Map())).total);
  });

  it("바꾸기 비율이 높으면 감점, 남김·우승·인증·좋은 별점은 가점", () => {
    expect(behaviorPart(fb({ shown: 40, swapped: 30 }))).toBeLessThan(-0.04);
    expect(behaviorPart(fb({ shown: 40, kept: 30, won: 10, verified: 10, ratingSum: 20 * 5, ratingCount: 20 }))).toBeGreaterThan(0.05);
    // 낮은 별점은 감점
    expect(behaviorPart(fb({ ratingSum: 10 * 2, ratingCount: 10 }))).toBeLessThan(0);
  });

  it("표본이 적으면 영향이 작아요 (같은 비율이어도)", () => {
    const small = behaviorPart(fb({ shown: 2, swapped: 2 }));
    const big = behaviorPart(fb({ shown: 100, swapped: 100 }));
    expect(small).toBeLessThan(0);
    expect(Math.abs(small)).toBeLessThan(Math.abs(big) / 3);
  });

  it("빼기는 바꾸기의 절반 무게, 합은 ±cap 안", () => {
    const swapped = behaviorPart(fb({ shown: 50, swapped: 25 }));
    const removed = behaviorPart(fb({ shown: 50, removed: 25 }));
    expect(removed).toBeGreaterThan(swapped);
    expect(removed).toBeLessThan(0);
    expect(behaviorPart(fb({ shown: 1000, swapped: 1000, ratingSum: 1000, ratingCount: 1000 }))).toBeGreaterThanOrEqual(-BEHAVIOR.cap);
    expect(behaviorPart(fb({ shown: 1000, kept: 1000, won: 1000, verified: 1000, ratingSum: 5000, ratingCount: 1000 }))).toBeLessThanOrEqual(BEHAVIOR.cap);
  });
});

describe("노출 패널티", () => {
  it("최근 노출이 적으면 0, 많을수록 커지지만 상한이 있어요", () => {
    expect(exposurePenalty(undefined)).toBe(0);
    expect(exposurePenalty(fb({ recentShown7d: BEHAVIOR.exposureFree }))).toBe(0);
    const a = exposurePenalty(fb({ recentShown7d: 8 }));
    const b = exposurePenalty(fb({ recentShown7d: 12 }));
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(exposurePenalty(fb({ recentShown7d: 10_000 }))).toBe(BEHAVIOR.exposureMax);
  });

  it("scorePlace에 행동 점수와 노출 패널티가 더해져요", () => {
    const k = kp("인기 가게");
    const base = scorePlace(k, ctxOf()).total;
    const s = scorePlace(k, ctxOf(new Map([[k.id, fb({ shown: 60, swapped: 40, recentShown7d: 30 })]])));
    expect(s.behavior).toBeLessThan(0);
    expect(s.exposure).toBe(BEHAVIOR.exposureMax);
    expect(s.total).toBeCloseTo(base + s.behavior - s.exposure, 10);
  });

  it("shortlist: 노출이 몰린 곳은 덜 뽑혀요 (그래도 빠지지는 않음)", () => {
    const pool = Array.from({ length: 8 }, (_, i) => kp(`카페${i}`, "CAFE"));
    const slots: BlueprintSlot[] = [{ type: "CAFE", at: 900 }];
    const hot = pool[0];
    const count = (feedback?: Map<string, FeedbackStat>) => {
      let n = 0;
      for (let i = 0; i < 300; i++) {
        const [s] = buildShortlists(slots, pool, ctxOf(feedback), rngFor(`seed-${i}`, "shortlist"), { size: 3 });
        if (s.places.some((p) => p.id === hot.id)) n++;
      }
      return n;
    };
    const before = count();
    const after = count(new Map([[hot.id, fb({ shown: 50, recentShown7d: 50 })]]));
    expect(after).toBeLessThan(before);
    expect(after).toBeGreaterThan(0);
  });
});
