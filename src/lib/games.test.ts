import { describe, expect, it } from "vitest";
import { MENU_CARDS, SLOT_MOODS, WORLDCUP_SIZE, buildDeck, buildLadder, isSlotCombo, ladderResults, pickWeighted, roundName, slotDraft, slotMix, slotNote, spinSlot, traceLadder } from "./games";
import { MIX_NOTE_MAX } from "./courseMix";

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

describe("코스 슬롯머신", () => {
  it("돌리면 늘 올바른 조합이고, 고정한 칸은 그대로예요", () => {
    const rnd = seeded(7);
    let c = spinSlot(null, [], rnd);
    for (let i = 0; i < 200; i++) {
      expect(isSlotCombo(c)).toBe(true);
      const next = spinSlot(c, [true, false, false], rnd);
      expect(next[0]).toBe(c[0]);
      expect(next[1]).not.toBe(c[1]);
      c = next;
    }
  });
  it("메모는 100자 안이고, 분위기·할 것에 맞게 코스 구성을 켜요", () => {
    for (const m of SLOT_MOODS) {
      const note = slotNote(["성수동", m.id, "exhibit"]);
      expect(note.length).toBeLessThanOrEqual(MIX_NOTE_MAX);
      expect(note).toContain("전시·미술관도");
    }
    // 11:30~13:00은 기본이면 카페가 없지만 감성 카페가 나오면 1곳 넣어요
    expect(slotMix(["성수동", "mood:A", "park"], 690, 780).cafes).toBe(0);
    expect(slotMix(["성수동", "cafe:A", "park"], 690, 780)).toMatchObject({ cafes: 1, walk: true });
    expect(slotMix(["성수동", "meal:A", "exhibit"], 900, 1020).meals).toBe(1);
  });
  it("임시 저장은 프로필·날짜·시간대를 이어 쓰고 지역·메모를 조합으로 바꿔요", () => {
    const d = slotDraft({ profileId: "p1", date: "2026-12-05", startMin: 720, endMin: 1080, title: "예전 제목", picked: ["강릉"], mustVisit: ["안목"] }, ["연남동", "mood:A", "craft"]);
    expect(d).toMatchObject({ profileId: "p1", date: "2026-12-05", startMin: 720, endMin: 1080, title: "", picked: ["연남동"], mustVisit: [], noteOn: true });
    expect((d.centers as Record<string, unknown>)["연남동"]).toBeTruthy();
    expect(isSlotCombo(["없는 동네", "mood:A", "craft"])).toBe(false);
  });
});
