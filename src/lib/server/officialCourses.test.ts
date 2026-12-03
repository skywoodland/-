import { describe, expect, it, vi } from "vitest";
import { OFFICIAL_COURSES } from "@/lib/officialCourses";
import { REGION_COORDS } from "@/lib/regions";
import { parseTimeRange } from "@/lib/timeRange";
import { AUDIENCES } from "@/lib/types";
import { courseLegs } from "@/lib/itinerary";

// 카카오 검색: 검색어 이름 그대로인 장소를 중심 근처에 하나 돌려줘요 ('없는곳'은 결과 없음)
vi.mock("./kakao", () => ({
  isNotDestination: () => false,
  keyword: vi.fn(async (_key: string, q: string, o: { x: number; y: number }) => {
    if (q.includes("없는곳")) return [];
    let h = 0;
    for (const ch of q) h = (h * 31 + ch.charCodeAt(0)) % 100000;
    return [
      { id: String(h), name: `${q} 본점`, categoryName: "음식점 > 한식", groupCode: "FD6", address: "서울 마포구 어딘가 1", phone: "", x: o.x + (h % 10) / 1000, y: o.y, url: "", bucket: "food", slot: "MEAL" },
    ];
  }),
}));
vi.mock("./placePhoto", () => ({ placePhotos: vi.fn(async (ids: string[]) => Object.fromEntries(ids.map((id, i) => [id, i === 0 ? null : `https://t1.kakaocdn.net/${id}.jpg`]))) }));
vi.mock("./db", () => ({ db: () => ({}), writePublishMeta: async () => true }));

const { buildCourse, pickMatch } = await import("./officialCourses");

const kp = (name: string, groupCode = "AT4", categoryName = "여행 > 관광,명소") =>
  ({ id: name, name, categoryName, groupCode, address: "", phone: "", x: 127, y: 37.5, url: "", bucket: "play", slot: "ACTIVITY" }) as never;

describe("장소 이름 맞추기", () => {
  it("이름이 똑같은 곳 → 그 말로 시작하는 곳 → 들어간 곳 순으로 고른다", () => {
    expect(pickMatch([kp("서울집시 서순라길점"), kp("서순라길")], "서순라길")?.name).toBe("서순라길");
    expect(pickMatch([kp("무신사 스탠다드 롯데월드몰 잠실점"), kp("롯데월드몰 푸드코트"), kp("롯데월드몰")], "롯데월드몰")?.name).toBe("롯데월드몰");
    expect(pickMatch([kp("옥동식 서교점")], "옥동식")?.name).toBe("옥동식 서교점");
  });
  it("strict면 이름 중간에만 들어간 곳은 고르지 않는다", () => {
    expect(pickMatch([kp("서울집시 서순라길점")], "서순라길", true)).toBeNull();
  });
});

describe("운영 코스 정의", () => {
  it("slug가 겹치지 않고, 지역 좌표·시작 시각·추천 대상이 올바르다", () => {
    const slugs = OFFICIAL_COURSES.map((d) => d.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    const audienceIds = new Set<string>(AUDIENCES.map((a) => a.id));
    for (const d of OFFICIAL_COURSES) {
      expect(d.center ?? REGION_COORDS[d.region], d.slug).toBeTruthy();
      expect(d.start, d.slug).toMatch(/^\d{2}:\d{2}$/);
      expect(d.stops.length, d.slug).toBeGreaterThanOrEqual(3);
      expect(d.title.length, d.slug).toBeLessThanOrEqual(30);
      expect(d.intro.length, d.slug).toBeLessThanOrEqual(300);
      expect(d.hashtags.length, d.slug).toBeLessThanOrEqual(8);
      for (const a of d.audience) expect(audienceIds.has(a), `${d.slug} ${a}`).toBe(true);
      for (const s of d.stops) expect(s.tip.length).toBeLessThanOrEqual(200);
    }
  });

  it("지역마다 코스가 있다 (서울 대표 지역)", () => {
    const regions = new Set(OFFICIAL_COURSES.map((d) => d.region));
    for (const r of ["홍대", "영등포", "문래동", "성수동", "여의도", "신림"]) expect(regions.has(r), r).toBe(true);
  });
});

describe("운영 코스 만들기", () => {
  it("실제 장소·구간·시간대·커버 사진을 채운다", async () => {
    const d = OFFICIAL_COURSES.find((x) => x.slug === "yeouido-thehyundai-picnic")!;
    const built = (await buildCourse("k", d))!;
    expect(built.stops).toHaveLength(d.stops.length);
    expect(built.stops[0].options[0].id).toMatch(/^kakao-\d+$/);
    expect(built.stops[0].options[0].reason).toBe(d.stops[0].why);
    expect(courseLegs(built.stops).every(Boolean)).toBe(true);
    expect(parseTimeRange(built.timeSlot)).not.toBeNull();
    expect(built.timeSlot.startsWith("11:30~")).toBe(true);
    // 첫 장소는 사진이 없어서 두 번째 장소 사진이 커버
    expect(built.cover).toContain("kakaocdn");
  });

  it("못 찾은 장소는 빼고, 3곳 미만이면 올리지 않는다", async () => {
    const base = OFFICIAL_COURSES[0];
    const some = { ...base, stops: [...base.stops.slice(0, 3), { ...base.stops[0], q: "없는곳" }] };
    expect((await buildCourse("k", some))!.stops).toHaveLength(3);
    const few = { ...base, stops: [base.stops[0], { ...base.stops[1], q: "없는곳" }, { ...base.stops[2], q: "없는곳" }] };
    expect(await buildCourse("k", few)).toBeNull();
  });
});
