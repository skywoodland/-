/**
 * 후보 다양성 1단계 (2026-12-03): 시드 난수 · 검색 계획 · 순위 가중 셔플 · 지난 코스 감점 · AI 목록 섞기 · 동의어
 * 네트워크 없음 (카카오 결과는 가짜 데이터)
 */
import { describe, expect, it } from "vitest";
import { emptyTaste, type TasteDetail } from "@/lib/taste";
import { buildBlueprint, queryPlanOf } from "./blueprint";
import { avoidLast, mergeCandidates, type KakaoPlace } from "./kakao";
import { promptOrder } from "./ai";
import { placeIdsOfSpots } from "./history";
import { courseSeed, hashSeed, mulberry32, rankWeight, rngFor, shuffle, weightedSample, weightedShuffle } from "./rng";
import { interleaveRanked, offsetPoint, planSearches } from "./searchPlan";
import { gateReason, tasteQueries, varyKeyword, type TasteQuery } from "./tasteRules";
import { haversineMeters } from "@/lib/itinerary";

let seq = 0;
function kp(name: string, bucket: KakaoPlace["bucket"] = "food", categoryName = "음식점 > 한식"): KakaoPlace {
  seq++;
  return {
    id: String(5000 + seq),
    name,
    categoryName,
    groupCode: bucket === "food" ? "FD6" : bucket === "cafe" ? "CE7" : "AT4",
    address: "",
    phone: "",
    x: 127.05 + seq * 0.0001,
    y: 37.54,
    url: "",
    bucket,
    slot: bucket === "food" ? "MEAL" : bucket === "cafe" ? "CAFE" : "ACTIVITY",
  };
}
const q = (bucket: TasteQuery["bucket"], keyword: string): TasteQuery => ({ label: bucket, bucket, keyword, size: 10 });

describe("시드 난수 (rng.ts)", () => {
  it("같은 시드는 같은 수열, 다른 시드는 다른 수열", () => {
    const a = rngFor("u1|2026-12-03|0", "search");
    const b = rngFor("u1|2026-12-03|0", "search");
    const c = rngFor("u1|2026-12-03|1", "search");
    const sa = Array.from({ length: 5 }, a);
    expect(Array.from({ length: 5 }, b)).toEqual(sa);
    expect(Array.from({ length: 5 }, c)).not.toEqual(sa);
    expect(sa.every((v) => v >= 0 && v < 1)).toBe(true);
  });

  it("단계 이름이 다르면 다른 수열 (한 단계가 난수를 더 써도 다른 단계는 그대로)", () => {
    expect(rngFor("s", "query")()).not.toBe(rngFor("s", "merge")());
    expect(hashSeed("abc")).toBe(hashSeed("abc"));
  });

  it("시드 모양: userId|날짜|횟수, 횟수가 없으면 무작위", () => {
    expect(courseSeed({ userId: "u1", date: "2026-12-03", attempt: 2 })).toBe("u1|2026-12-03|2");
    expect(courseSeed({ userId: "u1", date: "2026-12-03" })).toMatch(/^u1\|2026-12-03\|r[0-9a-z]+$/);
  });

  it("셔플은 원소를 잃지 않아요", () => {
    const list = Array.from({ length: 20 }, (_, i) => i);
    const s = shuffle(list, mulberry32(7));
    expect([...s].sort((x, y) => x - y)).toEqual(list);
    expect(s).not.toEqual(list);
  });

  it("순위 가중 셔플: 1위가 맨 앞에 오는 비율이 45위보다 훨씬 높지만 늘 같지는 않아요", () => {
    const list = Array.from({ length: 45 }, (_, i) => i);
    const rng = mulberry32(42);
    const firsts: number[] = [];
    for (let k = 0; k < 2000; k++) firsts.push(weightedShuffle(list, (_, i) => rankWeight(i), rng)[0]);
    const share = (v: number) => firsts.filter((f) => f === v).length / firsts.length;
    expect(share(0)).toBeGreaterThan(share(44) * 5);
    expect(share(0)).toBeLessThan(0.3);
    expect(new Set(firsts).size).toBeGreaterThan(20);
  });

  it("가중치 샘플링: k개, 중복 없음, 가중치 0은 뽑히지 않아요(자리가 남을 때만)", () => {
    const s = weightedSample(["a", "b", "c", "d"], 2, (x) => (x === "d" ? 0 : 1), mulberry32(3));
    expect(s.length).toBe(2);
    expect(new Set(s).size).toBe(2);
    expect(s).not.toContain("d");
  });
});

describe("검색 계획 (searchPlan.ts)", () => {
  const area = { x: 127.056, y: 37.544, radius: 1500 };
  const queries = [q("food", "성수동 파스타"), q("food", "성수동 국밥"), q("cafe", "성수동 카페"), q("play", "성수동 전시"), q("play", "성수동 소품샵")];

  it("기본 검색은 모두, 전체 호출은 상한 이하, 같은 시드면 같은 계획", () => {
    const a = planSearches([{ queries, area }], rngFor("s1", "search"), 20);
    const b = planSearches([{ queries, area }], rngFor("s1", "search"), 20);
    expect(a).toEqual(b);
    expect(a.length).toBeLessThanOrEqual(20);
    expect(a.filter((c) => c.source === "base").length).toBe(queries.length);
    expect(a.some((c) => c.source === "distance" && c.sort === "distance")).toBe(true);
    expect(a.some((c) => c.source === "grid")).toBe(true);
    expect(a.some((c) => c.source === "page" && c.page === 2)).toBe(true);
  });

  it("상한이 기본 검색어 수보다 작아도 기본 검색은 줄이지 않아요 (예전 동작)", () => {
    const a = planSearches([{ queries, area }], rngFor("s1", "search"), 3);
    expect(a.length).toBe(queries.length);
    expect(a.every((c) => c.source === "base")).toBe(true);
  });

  it("격자 지점 + 그 반경은 원래 검색 원 밖으로 나가지 않아요", () => {
    for (const seed of ["a", "b", "c", "d"]) {
      for (const c of planSearches([{ queries, area }], rngFor(seed, "search"), 40).filter((c) => c.source === "grid")) {
        expect(haversineMeters(area, c.area!) + c.area!.radius).toBeLessThanOrEqual(area.radius + 5);
      }
    }
    const p = offsetPoint(area, 1000, 90);
    expect(Math.round(haversineMeters(area, p))).toBeGreaterThan(990);
  });

  it("좌표가 없으면 거리 순·격자 없이 기본 + 뒷쪽만", () => {
    const a = planSearches([{ queries }], rngFor("s", "search"), 20);
    expect(a.some((c) => c.source === "distance" || c.source === "grid")).toBe(false);
  });

  it("결과 합치기: 정확도 순 2곳마다 거리 순·격자 1곳, 중복 없이", () => {
    const [a, b, c, d, e, f] = ["a", "b", "c", "d", "e", "f"].map((n) => kp(n));
    expect(interleaveRanked([a, b, c, d], [[e, a], [f]]).map((p) => p.name)).toEqual(["a", "b", "e", "c", "d", "f"]);
    expect(interleaveRanked([a, b], [[c, a], [d]]).map((p) => p.name)).toEqual(["a", "b", "c", "d"]);
    expect(interleaveRanked([a, b, c], [], 1).map((p) => p.name)).toEqual(["a", "b", "c"]);
  });
});

describe("후보 모으기 (mergeCandidates)", () => {
  const taste: TasteDetail = { ...emptyTaste(), excludeKinds: ["buffet"] };
  const plan = queryPlanOf(buildBlueprint(11 * 60, 20 * 60, taste));
  const foods = Array.from({ length: 40 }, (_, i) => kp(`식당${i}`));
  const cafes = Array.from({ length: 40 }, (_, i) => kp(`카페${i}`, "cafe", "음식점 > 카페"));
  const plays = Array.from({ length: 40 }, (_, i) => kp(`놀거리${i}`, "play", "문화,예술 > 전시관"));
  const buffet = kp("해산물뷔페", "food", "음식점 > 뷔페");
  const results = () => [
    { q: q("food", "f"), places: [buffet, ...foods] },
    { q: q("cafe", "c"), places: cafes },
    { q: q("play", "p"), places: plays },
  ];

  it("rng 없이는 예전처럼 검색 순위 그대로 (결정적)", () => {
    const a = mergeCandidates(results(), { taste, plan, seen: new Set(), target: 30 });
    const b = mergeCandidates(results(), { taste, plan, seen: new Set(), target: 30 });
    expect(a.candidates.map((c) => c.id)).toEqual(b.candidates.map((c) => c.id));
    expect(a.candidates.find((c) => c.bucket === "food")?.name).toBe("식당0");
    expect(a.candidates.filter((c) => c.bucket === "cafe").map((c) => c.name).slice(0, 3)).toEqual(["카페0", "카페1", "카페2"]);
  });

  it("같은 시드면 같은 후보, 다른 시드면 다른 후보 — 분류별 목표 수와 제외 규칙은 그대로", () => {
    const run = (s: string) => mergeCandidates(results(), { taste, plan, seen: new Set(), target: 30, rng: rngFor(s, "merge") });
    const a = run("u1|d|0");
    const b = run("u1|d|0");
    const c = run("u2|d|0");
    expect(a.candidates.map((x) => x.id)).toEqual(b.candidates.map((x) => x.id));
    expect(a.candidates.map((x) => x.id)).not.toEqual(c.candidates.map((x) => x.id));
    for (const r of [a, c]) {
      expect(r.candidates.some((x) => x.id === buffet.id)).toBe(false);
      expect(r.excluded).toBe(1);
      expect(r.candidates.every((x) => !gateReason(x, taste))).toBe(true);
      const n = (bk: string) => r.candidates.filter((x) => x.bucket === bk).length;
      expect(n("food")).toBeGreaterThanOrEqual(plan.targets.food);
      expect(n("cafe")).toBeGreaterThanOrEqual(plan.targets.cafe);
    }
  });

  it("여러 시드에 걸쳐 앞 순위가 더 자주 뽑히지만 뒤 순위도 나와요", () => {
    const hits = new Map<string, number>();
    for (let i = 0; i < 200; i++) {
      const r = mergeCandidates(results(), { taste, plan, seen: new Set(), target: 30, rng: rngFor(`s${i}`, "merge") });
      for (const x of r.candidates) hits.set(x.name, (hits.get(x.name) ?? 0) + 1);
    }
    expect(hits.get("식당0") ?? 0).toBeGreaterThan(hits.get("식당39") ?? 0);
    expect([...hits.keys()].filter((k) => k.startsWith("식당")).length).toBeGreaterThan(20);
  });

  it("지난 코스 장소는 뒤로 미루되, 후보가 모자라면 써요", () => {
    const avoid = new Set(foods.slice(0, 5).map((f) => f.id));
    const r = mergeCandidates(results(), { taste, plan, seen: new Set(), target: 30, avoid });
    expect(r.candidates.some((x) => avoid.has(x.id))).toBe(false);
    // 식당이 지난 코스 장소뿐이면 그래도 써요
    const only = [{ q: q("food", "f"), places: foods.slice(0, 5) }];
    const r2 = mergeCandidates(only, { taste, plan, seen: new Set(), target: 30, avoid });
    expect(r2.candidates.length).toBe(5);
    expect(avoidLast(foods.slice(0, 3), new Set([foods[0].id])).map((f) => f.name)).toEqual(["식당1", "식당2", "식당0"]);
  });
});

describe("AI 목록 섞기 · 검색어 동의어 · 지난 코스 id", () => {
  it("AI에 보여 줄 순서: 시드로 섞고, 같은 시드면 같은 순서, 원소는 그대로", () => {
    const list = Array.from({ length: 30 }, (_, i) => i);
    const a = promptOrder(list, rngFor("s", "prompt"));
    expect(a).toEqual(promptOrder(list, rngFor("s", "prompt")));
    expect(a).not.toEqual(list);
    expect([...a].sort((x, y) => x - y)).toEqual(list);
    expect(promptOrder(list)).toBe(list);
  });

  it("동의어: 시드로 다른 표현을 고르고, 제외 음식에 걸리는 표현은 고르지 않아요", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) seen.add(varyKeyword("성수동 파스타", rngFor(`v${i}`)));
    expect(seen.size).toBeGreaterThan(1);
    for (const k of seen) expect(k.startsWith("성수동 ")).toBe(true);
    for (let i = 0; i < 40; i++) expect(varyKeyword("성수동 파스타", rngFor(`v${i}`), (w) => !w.includes("와인"))).not.toContain("와인");
    expect(varyKeyword("성수동 비건 채식", rngFor("x"))).toBe("성수동 비건 채식");
  });

  it("시드를 주면 같은 취향이라도 검색어 표현이 달라지고, 같은 시드면 같아요", () => {
    const taste: TasteDetail = { ...emptyTaste(), likeFoods: ["western", "japanese"], hobbies: ["exhibit", "shop"] };
    const plan = queryPlanOf(buildBlueprint(11 * 60, 20 * 60, taste));
    const kw = (s: string) => tasteQueries("성수동", taste, plan, rngFor(s, "query")).map((x) => x.keyword).join(",");
    expect(kw("a")).toBe(kw("a"));
    const all = new Set(Array.from({ length: 12 }, (_, i) => kw(`s${i}`)));
    expect(all.size).toBeGreaterThan(3);
  });

  it("지난 코스 spots에서 고른 장소의 카카오 id만 뽑아요", () => {
    const spots = [
      { key: "111", options: [{ id: "kakao-111" }, { id: "kakao-222" }], selected: 1 },
      { key: "333", options: [{ id: "kakao-333" }], selected: 0 },
      { key: "gap", options: [{ id: "mock-1" }] },
    ];
    expect(placeIdsOfSpots(spots)).toEqual(["222", "333"]);
    expect(placeIdsOfSpots(null)).toEqual([]);
  });
});
