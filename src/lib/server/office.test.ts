import { describe, expect, it } from "vitest";
import { MAX_OFFICE_TAGS, authorLabel, cleanOfficeTags, officeCategoryOf, officeKindOf } from "@/lib/office";
import { cleanDongName } from "./here";
import { boxWhere, fallbackSummary, needsSummary, topTagsOf } from "./office";

describe("식당·카페만", () => {
  it("음식점·카페는 받고 술집·그 밖의 곳은 빼요", () => {
    expect(officeKindOf("FD6", "음식점 > 한식 > 국밥")).toBe("restaurant");
    expect(officeKindOf("CE7", "음식점 > 카페")).toBe("cafe");
    expect(officeKindOf("FD6", "음식점 > 간식 > 제과,베이커리")).toBe("cafe");
    expect(officeKindOf("FD6", "음식점 > 술집 > 호프,요리주점")).toBeNull();
    expect(officeKindOf("AT4", "여행 > 관광,명소")).toBeNull();
    expect(officeKindOf("SW8", "교통,수송 > 지하철역")).toBeNull();
  });
  it("분류를 묶어요", () => {
    expect(officeCategoryOf("restaurant", "음식점 > 아시아음식 > 베트남음식")).toBe("아시안");
    expect(officeCategoryOf("restaurant", "음식점 > 분식")).toBe("분식·간편");
    expect(officeCategoryOf("restaurant", "음식점 > 패스트푸드 > 맥도날드")).toBe("분식·간편");
    expect(officeCategoryOf("restaurant", "음식점 > 뷔페")).toBe("기타");
    expect(officeCategoryOf("cafe", "음식점 > 카페")).toBe("카페");
  });
});

describe("칩", () => {
  it("모르는 키·중복을 빼고 최대 5개", () => {
    expect(cleanOfficeTags("restaurant", ["fast", "fast", "nope", "solo"])).toEqual(["fast", "solo"]);
    expect(cleanOfficeTags("restaurant", ["tasty", "generous", "variety", "hangover", "fast", "nowait"])).toHaveLength(MAX_OFFICE_TAGS);
    // 카페 전용 칩은 식당에 못 써요
    expect(cleanOfficeTags("restaurant", ["work", "fast"])).toEqual(["fast"]);
    expect(cleanOfficeTags("cafe", "fast")).toEqual([]);
  });
  it("많이 받은 칩 순서, 다른 종류 칩은 빼요", () => {
    expect(topTagsOf({ fast: 3, solo: 5, work: 9, x: 1 }, "restaurant")).toEqual([
      ["solo", 5],
      ["fast", 3],
    ]);
    expect(fallbackSummary("restaurant", [["solo", 5]], 6)).toBe("직장인 6명이 추천했어요. 혼밥하기 좋아요");
  });
});

describe("AI 요약 다시 쓰기", () => {
  const now = Date.now();
  it("추천 2개 미만이면 안 써요", () => {
    expect(needsSummary({ postCount: 1, summaryPosts: 0, summaryAt: null, aiSummary: null }, now)).toBe(false);
  });
  it("처음이거나 3개 늘었거나 6시간 지나고 늘었을 때", () => {
    expect(needsSummary({ postCount: 2, summaryPosts: 0, summaryAt: null, aiSummary: null }, now)).toBe(true);
    const at = new Date(now - 3600_000);
    expect(needsSummary({ postCount: 4, summaryPosts: 3, summaryAt: at, aiSummary: "a" }, now)).toBe(false);
    expect(needsSummary({ postCount: 6, summaryPosts: 3, summaryAt: at, aiSummary: "a" }, now)).toBe(true);
    expect(needsSummary({ postCount: 4, summaryPosts: 3, summaryAt: new Date(now - 7 * 3600_000), aiSummary: "a" }, now)).toBe(true);
    expect(needsSummary({ postCount: 3, summaryPosts: 3, summaryAt: new Date(now - 70 * 3600_000), aiSummary: "a" }, now)).toBe(false);
  });
});

describe("표시·위치", () => {
  it("회사 이름 공개 여부", () => {
    expect(authorLabel({ showCompany: false, companyName: "맘대로", areaName: "판교역" })).toBe("판교역 근처 직장인");
    expect(authorLabel({ showCompany: true, companyName: "맘대로", areaName: "판교역" })).toBe("맘대로 · 판교역 근처");
    expect(authorLabel(null)).toBe("직장인");
  });
  it("동네 이름 다듬기", () => {
    expect(cleanDongName("성수동2가")).toBe("성수동");
    expect(cleanDongName("역삼1동")).toBe("역삼동");
    expect(cleanDongName("서교동")).toBe("서교동");
  });
  it("반경 상자는 중심을 감싸요", () => {
    const b = boxWhere(127.1, 37.4, 1000);
    expect(b.lat.gte).toBeLessThan(37.4);
    expect(b.lat.lte).toBeGreaterThan(37.4);
    expect(b.lng.lte - b.lng.gte).toBeGreaterThan(b.lat.lte - b.lat.gte);
  });
});
