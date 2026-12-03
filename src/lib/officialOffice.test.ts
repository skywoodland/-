import { describe, expect, it } from "vitest";
import { OFFICIAL_LUNCH, officialLunchOf } from "./officialOffice";
import { OFFICE_TIP_MAX, OFFICE_TITLE_MAX, cleanOfficeMeta, cleanOfficeTags } from "./office";

describe("운영팀 직장인 점심 글 정의", () => {
  it("slug가 겹치지 않아요", () => {
    const slugs = OFFICIAL_LUNCH.map((d) => d.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("칩·제목·소개글이 글쓰기 규칙 안에 있어요", () => {
    for (const d of OFFICIAL_LUNCH) {
      const asRestaurant = cleanOfficeTags("restaurant", d.tags);
      const asCafe = cleanOfficeTags("cafe", d.tags);
      // 식당이든 카페든 정의한 칩이 하나도 빠지지 않아야 해요
      expect(Math.max(asRestaurant.length, asCafe.length), d.slug).toBe(d.tags.length);
      expect(d.tags.length, d.slug).toBeGreaterThan(0);
      expect(d.tags.length, d.slug).toBeLessThanOrEqual(5);
      expect(d.title.length, d.slug).toBeLessThanOrEqual(OFFICE_TITLE_MAX);
      expect(d.body.length, d.slug).toBeLessThanOrEqual(OFFICE_TIP_MAX);
      const meta = cleanOfficeMeta({ title: d.title, menus: d.menus, situations: d.situations, hashtags: d.hashtags });
      expect(meta.title, d.slug).toBe(d.title);
      expect(meta.situations?.length ?? 0, d.slug).toBe(d.situations?.length ?? 0);
      expect(meta.hashtags?.length ?? 0, d.slug).toBe(d.hashtags?.length ?? 0);
    }
  });

  it("글 id로 정의를 찾아요", () => {
    const d = OFFICIAL_LUNCH[0];
    expect(officialLunchOf(`official-${d.slug}`)).toBe(d);
    expect(officialLunchOf("ckxyz")).toBeUndefined();
  });
});

describe("cleanOfficeMeta 한 줄 정리", () => {
  it("영어 s를 지우지 않고 공백만 한 칸으로", () => {
    expect(cleanOfficeMeta({ title: "pass  lunch\n spot" }).title).toBe("pass lunch spot");
  });
});
