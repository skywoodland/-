import { describe, expect, it } from "vitest";
import { MENU_CARDS, WORLDCUP_SIZE, buildDeck, buildLadder, ladderResults, pickWeighted, roundName, traceLadder } from "./games";

const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

describe("사다리", () => {
  it("결과가 겹치지 않고 모두 다른 칸으로 가요", () => {
    for (let s = 1; s < 200; s++) {
      const cols = 2 + (s % 5);
      const rungs = buildLadder(cols, 9, seeded(s));
      const ends = Array.from({ length: cols }, (_, i) => traceLadder(rungs, i).end);
      expect(new Set(ends).size).toBe(cols);
    }
  });
  it("같은 높이에 붙은 가로줄이 없고, 이웃한 세로줄 사이마다 가로줄이 있어요", () => {
    for (let s = 1; s < 200; s++) {
      const cols = 2 + (s % 5);
      const rungs = buildLadder(cols, 9, seeded(s));
      for (const row of rungs) row.forEach((on, c) => on && expect(row[c + 1]).not.toBe(true));
      for (let c = 0; c < cols - 1; c++) expect(rungs.some((row) => row[c])).toBe(true);
    }
  });
});

describe("메뉴 카드", () => {
  it("32장, 중복 없이", () => {
    const deck = buildDeck([], seeded(3));
    expect(deck).toHaveLength(WORLDCUP_SIZE);
    expect(new Set(deck.map((d) => d.id)).size).toBe(WORLDCUP_SIZE);
    expect(MENU_CARDS.length).toBeGreaterThanOrEqual(WORLDCUP_SIZE);
  });
  it("제외 음식에 걸리는 메뉴는 모자랄 때만 들어가요", () => {
    const deck = buildDeck(["raw"], seeded(5));
    expect(deck.some((d) => d.id === "sushi")).toBe(false);
    const many = buildDeck(["spicy", "meat", "seafood", "greasy"], seeded(5));
    expect(many).toHaveLength(WORLDCUP_SIZE);
  });
  it("라운드 이름", () => {
    expect([16, 8, 4, 2].map(roundName)).toEqual(["16강", "8강", "4강", "결승"]);
  });
});

describe("무게대로 뽑기", () => {
  it("무게가 큰 쪽이 더 자주 나와요", () => {
    const rnd = seeded(9);
    let big = 0;
    for (let i = 0; i < 2000; i++) if (pickWeighted([{ w: 1 }, { w: 4 }], (t) => t.w, rnd)?.w === 4) big++;
    expect(big / 2000).toBeGreaterThan(0.72);
    expect(big / 2000).toBeLessThan(0.88);
  });
});

describe("사다리 모드 결과", () => {
  it("당첨 모드는 당첨 수만큼, 나머지는 통과 (최소 1명은 통과)", () => {
    expect(ladderResults("coffee", 4, 1)).toEqual(["커피 쏘기", "통과", "통과", "통과"]);
    expect(ladderResults("pay", 3, 5)).toEqual(["밥값 쏘기", "밥값 쏘기", "통과"]);
  });
  it("역할·순서·직접 쓰기는 인원만큼", () => {
    expect(ladderResults("roles", 3)).toHaveLength(3);
    expect(ladderResults("order", 4)).toEqual(["1번째", "2번째", "3번째", "4번째"]);
    expect(ladderResults("custom", 3, 1, ["  아이스 아메리카노 ", ""])).toEqual(["아이스 아메리카노", "통과", "통과"]);
  });
});
