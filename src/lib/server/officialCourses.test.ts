import { describe, expect, it, vi } from "vitest";
import { OFFICIAL_COURSES } from "@/lib/officialCourses";
import { REGION_COORDS } from "@/lib/regions";
import { parseTimeRange } from "@/lib/timeRange";
import { AUDIENCES } from "@/lib/types";
import { courseLegs, slotTypeOf } from "@/lib/itinerary";
import type { EditorStop } from "@/lib/types";
import { stopStartTimes } from "@/lib/utils";
import { mealStartOk } from "./blueprint";

// 카카오 검색: 검색어 이름 그대로인 장소를 중심 근처에 하나 돌려줘요 ('없는곳'은 결과 없음)
// 분류는 실제 카카오 분류처럼: 식당 이름이면 음식점, 카페면 카페, 나머지는 관광명소
const FOOD = /하카타|옥동식|툭툭|먼지막|돼지불백|진주집|정인면옥|감자탕|족발|우래옥|육회|토속촌|수제비|덤플링|몽탄|순대타운/;
const CAFE = /리브레|대림창고|어니언|커피한약방|대오서점/;
vi.mock("./kakao", () => ({
  isNotDestination: () => false,
  // 대체 장소 검색 (기본은 결과 없음, 테스트마다 바꿔요)
  category: vi.fn(async () => []),
  keyword: vi.fn(async (_key: string, q: string, o: { x: number; y: number }) => {
    if (q.includes("없는곳")) return [];
    let h = 0;
    for (const ch of q) h = (h * 31 + ch.charCodeAt(0)) % 100000;
    const kind = FOOD.test(q)
      ? { categoryName: "음식점 > 한식", groupCode: "FD6", bucket: "food", slot: "MEAL" }
      : CAFE.test(q)
        ? { categoryName: "음식점 > 카페", groupCode: "CE7", bucket: "cafe", slot: "CAFE" }
        : { categoryName: "여행 > 관광,명소", groupCode: "AT4", bucket: "play", slot: "ACTIVITY" };
    return [
      { id: String(h), name: `${q} 본점`, ...kind, address: "서울 마포구 어딘가 1", phone: "", x: o.x + (h % 10) / 1000, y: o.y, url: "", },
    ];
  }),
}));
vi.mock("./placePhoto", () => ({ placePhotos: vi.fn(async (ids: string[]) => Object.fromEntries(ids.map((id, i) => [id, i === 0 ? null : `https://t1.kakaocdn.net/${id}.jpg`]))) }));
vi.mock("./db", () => ({ db: () => ({}), writePublishMeta: async () => true }));

const { alignOfficialMeals, buildCourse, pickMatch } = await import("./officialCourses");
const kakao = await import("./kakao");
const photo = await import("./placePhoto");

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
  it("장소 뒤에 붙은 화장실·입구·인수처·온천, 휴관 중인 곳은 고르지 않는다", () => {
    expect(pickMatch([kp("도산공원 개방화장실")], "도산공원", true)).toBeNull();
    expect(pickMatch([kp("봉은사 입구"), kp("봉은사 템플스테이")], "봉은사")?.name).toBe("봉은사 템플스테이");
    expect(pickMatch([kp("태종대온천")], "태종대", true)).toBeNull();
    expect(pickMatch([kp("이중섭미술관 (휴관중)")], "이중섭미술관", true)).toBeNull();
    expect(pickMatch([kp("교보문고 광화문점 인수처"), kp("교보문고 광화문점")], "교보문고")?.name).toBe("교보문고 광화문점");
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

  it("모든 운영 코스: 점심은 11:30~14:00, 저녁은 17:00~19:00에 시작하고 식사 3번·카페 2번을 넘지 않는다", async () => {
    for (const d of OFFICIAL_COURSES) {
      const built = await buildCourse("k", d);
      // 가짜 검색이 이름 조건(match)을 못 맞춰 장소가 모자란 코스는 건너뛰어요
      if (!built) continue;
      const times = stopStartTimes(built.startMin, built.stops);
      const slots = built.stops.map((s) => slotTypeOf(s.options[s.selected]));
      expect(slots.filter((x) => x === "MEAL").length, d.slug).toBeLessThanOrEqual(3);
      expect(slots.filter((x) => x === "CAFE").length, d.slug).toBeLessThanOrEqual(2);
      slots.forEach((x, i) => {
        if (x === "MEAL") expect(mealStartOk(times[i]), `${d.slug} ${built.stops[i].options[0].name} ${times[i]}`).toBe(true);
      });
    }
  });

  it("식사 시각 맞추기: 이르면 앞 장소를 더 머물게·쉬는 시간, 늦으면 줄이거나 시작을 당긴다", () => {
    const mk = (slotType: "MEAL" | "ACTIVITY", duration: number) =>
      ({ key: String(Math.random()), options: [{ slotType, name: "x" }], selected: 0, duration }) as never as EditorStop;
    // 10:00 시작 활동 60분 + 이동 → 점심 11:10쯤 → 11:30 이후로
    const early = [mk("ACTIVITY", 60), mk("MEAL", 60)];
    const a = alignOfficialMeals(early, 600);
    expect(mealStartOk(stopStartTimes(a.startMin, early)[1])).toBe(true);
    expect(a.misses).toBe(0);
    // 11:00 시작 활동 150분 + 활동 50분 → 점심이 14시 넘음 → 앞을 줄여요
    const late = [mk("ACTIVITY", 150), mk("ACTIVITY", 50), mk("MEAL", 80)];
    const b = alignOfficialMeals(late, 660);
    expect(mealStartOk(stopStartTimes(b.startMin, late)[2])).toBe(true);
    // 점심 12:00 → 저녁이 15시 → 17시 이후로 (앞 활동을 늘리고 남으면 쉬는 시간)
    const two = [mk("MEAL", 60), mk("ACTIVITY", 60), mk("ACTIVITY", 60), mk("MEAL", 60)];
    const c = alignOfficialMeals(two, 720);
    const t = stopStartTimes(c.startMin, two);
    expect(t[0]).toBe(720);
    expect(mealStartOk(t[3]) && t[3] >= 17 * 60).toBe(true);
    // 첫 식사가 15시 반쯤이면 점심으로 당기지 않고 저녁으로 (시작 시각은 그대로)
    const mid = [mk("ACTIVITY", 30), mk("ACTIVITY", 30), mk("MEAL", 60)];
    const e = alignOfficialMeals(mid, 14 * 60 + 45);
    expect(e.startMin).toBe(14 * 60 + 45);
    expect(stopStartTimes(e.startMin, mid)[2]).toBeGreaterThanOrEqual(17 * 60);
  });

  it("못 찾은 장소는 빼고, 3곳 미만이면 올리지 않는다", async () => {
    const base = OFFICIAL_COURSES[0];
    const some = { ...base, stops: [...base.stops.slice(0, 3), { ...base.stops[0], q: "없는곳" }] };
    expect((await buildCourse("k", some))!.stops).toHaveLength(3);
    const few = { ...base, stops: [base.stops[0], { ...base.stops[1], q: "없는곳" }, { ...base.stops[2], q: "없는곳" }] };
    expect(await buildCourse("k", few)).toBeNull();
  });
});

describe("대체 장소", () => {
  const cand = (id: string, name: string, slot: "MEAL" | "CAFE" | "ACTIVITY", extra: Record<string, unknown> = {}) =>
    ({ id, name, categoryName: slot === "CAFE" ? "음식점 > 카페" : slot === "MEAL" ? "음식점 > 한식 > 국수" : "여행 > 관광,명소", groupCode: "", address: "서울 어딘가", phone: "", x: 127, y: 37.5, url: "", bucket: slot === "CAFE" ? "cafe" : slot === "MEAL" ? "food" : "play", slot, ...extra }) as never;
  const base = OFFICIAL_COURSES.find((x) => x.slug === "yeouido-thehyundai-picnic")!;

  it("못 찾은 장소는 근처의 같은 종류 · 사진 있는 곳으로 바꾸고, 체인·시설은 고르지 않는다", async () => {
    vi.mocked(kakao.category).mockImplementation(async (_k, code) =>
      code === "FD6" ? [cand("901", "김밥천국 여의도점", "MEAL"), cand("902", "여의도 주차장 입구", "MEAL"), cand("903", "사진없는국수", "MEAL"), cand("904", "동네국수", "MEAL")] : [],
    );
    vi.mocked(photo.placePhotos).mockImplementation(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, id === "903" ? null : `https://t1.kakaocdn.net/${id}.jpg`])));
    const d = { ...base, stops: [{ ...base.stops[0], q: "없는곳", slot: "MEAL" as const }, ...base.stops.slice(1)] };
    const built = (await buildCourse("k", d))!;
    const first = built.stops[0].options[0];
    expect(first.id).toBe("kakao-904");
    expect(first.reason).toContain("식당");
    expect(built.stops[0].cost).toBeUndefined();
    vi.mocked(kakao.category).mockReset().mockResolvedValue([]);
  });

  it("사진이 없는 장소는 사진 있는 대체 장소로, 대체가 없으면 그대로 둔다", async () => {
    vi.mocked(photo.placePhotos).mockImplementation(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, id.startsWith("8") || id === "777" ? null : `https://t1.kakaocdn.net/${id}.jpg`])));
    // 첫 장소(진주집)만 사진 없음: 대체 후보가 없으면 그대로
    vi.mocked(kakao.keyword).mockImplementationOnce(async () => [cand("777", "진주집", "MEAL")]);
    let built = (await buildCourse("k", base))!;
    expect(built.stops[0].options[0].name).toBe("진주집");
    // 대체 후보가 있으면 사진 있는 곳으로
    vi.mocked(kakao.keyword).mockImplementationOnce(async () => [cand("777", "진주집", "MEAL")]);
    vi.mocked(kakao.category).mockImplementation(async (_k, code) => (code === "FD6" ? [cand("801", "사진없는집", "MEAL"), cand("905", "옆집칼국수", "MEAL")] : []));
    built = (await buildCourse("k", base))!;
    expect(built.stops[0].options[0].name).toBe("옆집칼국수");
    vi.mocked(kakao.category).mockReset().mockResolvedValue([]);
  });

  it("사진 서비스가 아무 사진도 주지 않으면 사진 때문에 바꾸지 않는다", async () => {
    vi.mocked(photo.placePhotos).mockImplementation(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, null])));
    vi.mocked(kakao.category).mockImplementation(async () => [cand("906", "아무식당", "MEAL")]);
    const built = (await buildCourse("k", base))!;
    expect(built.stops.map((s) => s.options[0].id)).not.toContain("kakao-906");
    vi.mocked(kakao.category).mockReset().mockResolvedValue([]);
  });
});
