/** 바꾸기 월드컵 후보 순서: 1순위 → 2순위 → 새 계열 → 또 새 계열 → 랜덤 */
import { describe, expect, it } from "vitest";
import { emptyTaste } from "@/lib/taste";
import type { SlotType } from "@/lib/itinerary";
import type { KakaoPlace } from "./kakao";
import { orderAlternatives } from "./alternatives";
import { foodFamily } from "./tasteRules";

let seq = 0;
function kp(name: string, categoryName: string, slot: SlotType = "MEAL", bucket: KakaoPlace["bucket"] = "food"): KakaoPlace {
  seq++;
  return { id: String(seq), name, categoryName, groupCode: "FD6", address: "", phone: "", x: 127.05 + seq * 0.0002, y: 37.54, url: "", bucket, slot };
}

const pool = [
  kp("국밥집", "음식점 > 한식 > 국밥"),
  kp("칼국수집", "음식점 > 한식 > 국수"),
  kp("파스타집", "음식점 > 양식 > 이탈리안"),
  kp("비스트로", "음식점 > 양식"),
  kp("라멘집", "음식점 > 일식 > 라멘"),
  kp("딤섬집", "음식점 > 중식 > 딤섬"),
  kp("쌀국수집", "음식점 > 아시아음식 > 베트남음식"),
  kp("삼겹살집", "음식점 > 한식 > 육류,고기"),
];
const stop = { place: { id: "kakao-0", name: "짜장면집", category: "중식", slotType: "MEAL" as const, kind: "food" as const, x: 127.05, y: 37.54 } };

describe("식사 예비안 순서", () => {
  it("1순위 한식 → 2순위 양식 → 1·2순위가 아닌 새 계열 2개 → 랜덤", () => {
    const taste = { ...emptyTaste(), likeFoods: ["korean", "western"] };
    const out = orderAlternatives(stop, pool, taste, () => 0);
    expect(out).toHaveLength(5);
    expect(foodFamily(out[0].main.k)).toBe("한식");
    expect(out[0].main.tag).toBe("1순위 · 한식");
    expect(foodFamily(out[1].main.k)).toBe("양식");
    expect(out[1].main.tag).toBe("2순위 · 양식");
    const f3 = foodFamily(out[2].main.k);
    const f4 = foodFamily(out[3].main.k);
    expect(["한식", "양식"]).not.toContain(f3);
    expect(["한식", "양식", f3]).not.toContain(f4);
    expect(out[2].main.tag.startsWith("새로운 맛")).toBe(true);
    expect(out[4].main.tag.startsWith("랜덤")).toBe(true);
    // 같은 가게가 두 번 나오지 않아요
    const ids = out.flatMap((o) => [o.main.k.id, o.backup?.k.id].filter(Boolean));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("좋아하는 음식이 없으면 지금 가게와 비슷한 계열부터", () => {
    const out = orderAlternatives(stop, pool, emptyTaste(), () => 0);
    expect(foodFamily(out[0].main.k)).toBe("중식");
    expect(out[0].main.tag).toBe("비슷한 맛 · 중식");
  });
});

describe("카페 예비안 순서", () => {
  it("비슷한 곳 → 다른 분위기 → 랜덤", () => {
    const cafes = [
      kp("로스터리", "음식점 > 카페 > 커피전문점", "CAFE", "cafe"),
      kp("커피집", "음식점 > 카페 > 커피전문점", "CAFE", "cafe"),
      kp("케이크집", "음식점 > 카페 > 디저트카페", "CAFE", "cafe"),
      kp("빵집", "음식점 > 간식 > 제과,베이커리", "CAFE", "cafe"),
      kp("북카페", "음식점 > 카페 > 테마카페 > 북카페", "CAFE", "cafe"),
      kp("찻집", "음식점 > 카페 > 전통찻집", "CAFE", "cafe"),
    ];
    const cafeStop = { place: { id: "kakao-x", name: "어떤카페", category: "커피전문점", slotType: "CAFE" as const, kind: "cafe" as const, x: 127.05, y: 37.54 } };
    const out = orderAlternatives(cafeStop, cafes, emptyTaste(), () => 0);
    expect(out[0].main.tag).toBe("비슷한 곳 · 카페");
    expect(out[1].main.tag.startsWith("다른 분위기")).toBe(true);
    expect(out.length).toBeGreaterThanOrEqual(4);
  });
});
