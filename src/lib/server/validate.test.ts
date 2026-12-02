/** 코스 저장 검사: 범위를 벗어난 값은 바로잡고, 구조가 깨진 것만 거절 */
import { describe, expect, it } from "vitest";
import { cleanStops } from "./validate";

const place = (id: string) => ({ id, name: `장소${id}`, category: "카페" });

describe("cleanStops", () => {
  it("머무는 시간·후보 수·여유 시간이 범위를 벗어나도 저장돼요", () => {
    const stops = cleanStops([
      { key: "a", options: Array.from({ length: 20 }, (_, i) => place(String(i))), selected: 15, duration: 720, gapBefore: 900, cost: 12000.5 },
      { key: "b", options: [place("x"), null], selected: 9, duration: null, seenIds: ["1", "1", 2] },
    ]);
    expect(stops).not.toBeNull();
    const [a, b] = stops!;
    expect(a.options[a.selected].id).toBe("15");
    expect(a.options.length).toBeLessThanOrEqual(12);
    expect(a.duration).toBe(720);
    expect(a.gapBefore).toBe(720);
    expect(a.cost).toBe(12001);
    expect(b.options).toHaveLength(1);
    expect(b.selected).toBe(0);
    expect(b.duration).toBe(60);
    expect(b.seenIds).toEqual(["1"]);
  });

  it("장소가 없거나 key가 없으면 거절", () => {
    expect(cleanStops([])).toBeNull();
    expect(cleanStops([{ options: [place("1")], selected: 0, duration: 60 }])).toBeNull();
    expect(cleanStops([{ key: "a", options: [], selected: 0, duration: 60 }])).toBeNull();
  });
});
