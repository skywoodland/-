/** 바꾸기 월드컵 후보 순서: 1순위 → 2순위 → 새 계열 → 또 새 계열 → 랜덤 */
import { describe, expect, it } from "vitest";
import { emptyTaste } from "@/lib/taste";
import type { SlotType } from "@/lib/itinerary";
import type { KakaoPlace } from "./kakao";
import { orderAlternatives, placeTheme } from "./alternatives";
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
    expect(out[0].main.tag).toBe("비슷한 곳 · 로스터리·커피");
    expect(out[1].main.tag.startsWith("다른 분위기")).toBe(true);
    expect(out.length).toBeGreaterThanOrEqual(4);
  });
});

describe("한식 자리의 새로운 맛", () => {
  it("1순위가 한식이면 새로운 맛은 고깃집·횟집 같은 한식 갈래 말고 다른 나라 음식부터", () => {
    const korean = [
      kp("국밥집2", "음식점 > 한식 > 국밥"),
      kp("고깃집", "음식점 > 한식 > 육류,고기"),
      kp("횟집", "음식점 > 한식 > 해물,생선"),
      kp("갈비집", "음식점 > 한식 > 육류,고기 > 갈비"),
      kp("곱창집", "음식점 > 한식 > 곱창,막창"),
      kp("피자집", "음식점 > 양식 > 피자"),
      kp("초밥집", "음식점 > 일식 > 초밥,롤"),
    ];
    const kStop = { place: { id: "kakao-k", name: "백반집", category: "한식", slotType: "MEAL" as const, kind: "food" as const, x: 127.05, y: 37.54 } };
    const out = orderAlternatives(kStop, korean, { ...emptyTaste(), likeFoods: ["korean"] }, () => 0);
    expect(out[0].main.tag).toBe("1순위 · 한식");
    const news = out.filter((o) => o.main.tag.startsWith("새로운 맛")).slice(0, 2).map((o) => foodFamily(o.main.k));
    expect(news.sort()).toEqual(["양식", "일식"]);
  });
});

describe("후보가 적을 때", () => {
  it("예비(쉬는 날 대신)로 빼 두지 않고 본 후보 5곳을 먼저 채워요", () => {
    const cafes = Array.from({ length: 6 }, (_, i) => kp(`카페${i}`, "음식점 > 카페 > 커피전문점", "CAFE", "cafe"));
    const cafeStop = { place: { id: "kakao-y", name: "어떤카페", category: "커피전문점", slotType: "CAFE" as const, kind: "cafe" as const, x: 127.05, y: 37.54 } };
    expect(orderAlternatives(cafeStop, cafes, emptyTaste(), () => 0)).toHaveLength(5);
  });
});

describe("놀거리·카페 테마 표시", () => {
  it("넓은 카카오 분류 대신 알아보기 쉬운 테마로", () => {
    expect(placeTheme({ name: "성수 아트스페이스", categoryName: "문화,예술 > 문화시설" }, "ACTIVITY")).toBe("미술관·전시");
    expect(placeTheme({ name: "향기 공방", categoryName: "문화,예술 > 문화시설" }, "ACTIVITY")).toBe("공방·체험");
    expect(placeTheme({ name: "서울숲", categoryName: "여행 > 공원 > 도시근린공원" }, "ACTIVITY")).toBe("공원·산책");
    expect(placeTheme({ name: "메이드파니", categoryName: "가정,생활 > 인테리어장식판매" }, "ACTIVITY")).toBe("소품샵");
    expect(placeTheme({ name: "무언가", categoryName: "여행" }, "ACTIVITY")).toBe("가볼 만한 곳");
    expect(placeTheme({ name: "빈티지애플스", categoryName: "가정,생활 > 중고판매" }, "ACTIVITY")).toBe("빈티지·패션");
    expect(placeTheme({ name: "어떤가게", categoryName: "가정,생활 > 중고판매" }, "ACTIVITY")).toBe("구경할 가게");
    expect(placeTheme({ name: "빵굽는집", categoryName: "음식점 > 간식 > 제과,베이커리" }, "CAFE")).toBe("베이커리");
    expect(placeTheme({ name: "어떤카페", categoryName: "음식점 > 카페" }, "CAFE")).toBe("카페");
  });

  it("놀거리 후보는 서로 다른 테마로", () => {
    const acts = [
      kp("소품샵A", "가정,생활 > 인테리어장식판매", "ACTIVITY", "play"),
      kp("소품샵B", "가정,생활 > 문구,팬시", "ACTIVITY", "play"),
      kp("아트스페이스", "문화,예술 > 문화시설 > 갤러리", "ACTIVITY", "play"),
      kp("향수 공방", "문화,예술 > 공방", "ACTIVITY", "play"),
      kp("작은 책방", "문화,예술 > 서점", "ACTIVITY", "play"),
      kp("동네 공원", "여행 > 공원", "ACTIVITY", "play"),
    ];
    const actStop = { place: { id: "kakao-a", name: "메이드파니", category: "인테리어장식판매", slotType: "ACTIVITY" as const, kind: "play" as const, x: 127.05, y: 37.54 } };
    const out = orderAlternatives(actStop, acts, emptyTaste(), () => 0);
    expect(out[0].main.tag).toBe("비슷한 곳 · 소품샵");
    const themes = out.slice(1, 4).map((o) => o.main.tag.replace("다른 분위기 · ", ""));
    expect(new Set(themes).size).toBe(themes.length);
    expect(themes).not.toContain("소품샵");
  });
});

describe("예비안 품질 동점 처리 (2026-12-03)", () => {
  it("거리가 비슷하면(150m 안) 품질 점수가 높은 곳이 먼저, 품질 정보가 없으면 거리 순 그대로", () => {
    // 둘 다 지금 장소에서 약 17~35m — 같은 거리 단위
    const near = kp("가까운 한식", "음식점 > 한식 > 백반");
    const better = kp("평점 좋은 한식", "음식점 > 한식 > 백반");
    const taste = { ...emptyTaste(), likeFoods: ["korean"] };
    const quality = (k: KakaoPlace) => (k.id === better.id ? 0.9 : 0.5);
    expect(orderAlternatives(stop, [near, better], taste, () => 0, quality)[0].main.k.id).toBe(better.id);
    expect(orderAlternatives(stop, [near, better], taste, () => 0)[0].main.k.id).toBe(near.id);
  });
});
