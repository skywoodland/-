import { NextResponse } from "next/server";
import { DAYS } from "@/lib/mock";
import { parseTimeRange } from "@/lib/timeRange";
import type { GenerateCourseRequest, GenerateCourseResponse, MustPlace } from "@/lib/types";
import { CourseGenError } from "@/lib/server/errors";
import { generateRealCourse } from "@/lib/server/engine";
import { currentUser, missingAuthEnv } from "@/lib/server/session";
import { db } from "@/lib/server/db";
import { chipLabels, readStoredTaste, tasteChipIds } from "@/lib/taste";
import { cleanMoveModes } from "@/lib/itinerary";
import { cleanMix } from "@/lib/courseMix";
import { courseSeed } from "@/lib/server/rng";
import { pastPlaceIds } from "@/lib/server/history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60; // Vercel 함수 최대 실행 시간(초)

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const strList = (v: unknown, maxItems: number, maxLen: number) =>
  Array.isArray(v) ? v.map((x) => str(x, maxLen)).filter(Boolean).slice(0, maxItems) : [];

/** 필수 장소 id·좌표 (한국 범위 밖 좌표나 이상한 값은 버려요) */
function mustPlacesOf(v: unknown): MustPlace[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const num = (x: unknown, lo: number, hi: number) => (typeof x === "number" && x >= lo && x <= hi ? x : undefined);
  return v.slice(0, 3).map((m) => {
    const o = (m ?? {}) as Record<string, unknown>;
    const x = num(o.x, 124, 132);
    const y = num(o.y, 33, 39);
    return {
      name: str(o.name, 40),
      ...(typeof o.id === "string" && /^(kakao-)?\d{1,20}$/.test(o.id) ? { id: o.id } : {}),
      ...(x && y ? { x, y } : {}),
    };
  });
}

/** 지역 중심 좌표 (한국 범위 밖이거나 이상한 값은 null) */
function regionCoordsOf(v: unknown): ({ x: number; y: number } | null)[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.slice(0, 2).map((c) => {
    const o = (c ?? {}) as Record<string, unknown>;
    const x = typeof o.x === "number" && o.x >= 124 && o.x <= 132 ? o.x : undefined;
    const y = typeof o.y === "number" && o.y >= 33 && o.y <= 39 ? o.y : undefined;
    return x && y ? { x, y } : null;
  });
}

function validate(body: unknown): GenerateCourseRequest | string {
  const b = (body ?? {}) as Record<string, unknown>;
  const req: GenerateCourseRequest = {
    profileName: str(b.profileName, 20),
    tasteCards: strList(b.tasteCards, 12, 20),
    title: str(b.title, 30),
    regions: strList(b.regions, 2, 30),
    regionCoords: regionCoordsOf(b.regionCoords),
    region: "",
    day: str(b.day, 1),
    timeSlot: str(b.timeSlot, 20),
    mustVisit: strList(b.mustVisit, 3, 40),
    mustPlaces: mustPlacesOf(b.mustPlaces),
    profileId: str(b.profileId, 40) || undefined,
    // 주 이동 수단 (최대 2개, 알 수 없는 값은 버림). 비어 있으면 프로필 이동 수단을 써요
    transportModes: cleanMoveModes(b.transportModes),
    // 코스 구성 (식사·카페 횟수, 산책·취미, 직접 입력). 없으면 시간대로 자동
    mix: cleanMix(b.mix),
  };
  // 지역은 최대 2곳. 예전 화면처럼 region 하나만 보내도 돼요
  if (!req.regions?.length) req.regions = str(b.region, 30) ? [str(b.region, 30)] : [];
  // 좌표는 지역 이름과 짝이 맞을 때만 써요 (같은 지역이 두 번 오면 짝이 어긋나니 버려요)
  if (req.regionCoords && (req.regionCoords.length !== req.regions.length || new Set(req.regions).size !== req.regions.length)) req.regionCoords = undefined;
  req.regions = [...new Set(req.regions)];
  req.region = req.regions.join(", ");
  if (!req.region) return "지역을 입력해 주세요";
  if (!DAYS.includes(req.day)) return "요일이 올바르지 않아요";
  if (!parseTimeRange(req.timeSlot)) return "시간대가 올바르지 않아요";
  if (!req.title) return "코스 제목을 입력해 주세요";
  return req;
}

export async function POST(request: Request) {
  // 코스 만들기는 로그인한 회원만 (AI·지도 API 비용 보호)
  const miss = missingAuthEnv();
  if (miss.length) {
    return NextResponse.json({ error: `서버에 ${miss.join(", ")}이(가) 설정되지 않았어요`, code: "MISSING_KEYS" }, { status: 500 });
  }
  let userId: string;
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "로그인이 필요해요", code: "UNAUTHORIZED" }, { status: 401 });
    userId = user.id;
  } catch (e) {
    console.error("[generate-course] auth", e);
    return NextResponse.json({ error: "로그인 정보를 확인하지 못했어요 (DB 연결을 확인해 주세요)", code: "DB_ERROR" }, { status: 500 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "요청 형식이 올바르지 않아요" }, { status: 400 });
  }
  const req = validate(body);
  if (typeof req === "string") return NextResponse.json({ error: req }, { status: 400 });

  // 상세 취향은 화면이 보낸 값이 아니라 DB에 저장된 내 프로필에서 읽어요
  if (req.profileId) {
    const profile = await db()
      .profile.findFirst({ where: { id: req.profileId, userId } })
      .catch(() => null);
    if (profile) {
      const st = readStoredTaste(profile.tasteCards);
      req.taste = st.taste;
      req.profileName = profile.name.slice(0, 20);
      req.tasteCards = chipLabels(st.legacyCards ?? tasteChipIds(st.taste)).slice(0, 20);
    }
  }

  // 시드 = userId + 오늘 날짜 + 다시 만들기 횟수(화면이 보내면). 없으면 무작위 — 어느 쪽이든 로그에 남아 재현돼요
  const b = (body ?? {}) as Record<string, unknown>;
  const attempt = typeof b.attempt === "number" && Number.isInteger(b.attempt) && b.attempt >= 0 && b.attempt < 1000 ? b.attempt : undefined;
  const seed = courseSeed({ userId, attempt });
  // 지난 코스에 들어간 곳은 후보 순서에서 뒤로
  const avoidIds = await pastPlaceIds(userId);

  try {
    const { course, notices } = await generateRealCourse(req, { seed, avoidIds });
    if (notices.length) course.notices = notices;
    const res: GenerateCourseResponse = { course, source: "ai" };
    return NextResponse.json(res);
  } catch (e) {
    // 목업으로 몰래 대체하지 않고, 무엇이 문제인지 그대로 알려 줍니다
    if (e instanceof CourseGenError) {
      console.error(`[generate-course] ${e.code}: ${e.message}`, e.detail ?? "");
      // AI_BUSY: 잠깐 붐빈 것 → 화면이 알아서 기다렸다가 다시 요청합니다
      return NextResponse.json({ error: e.message, code: e.code, retryable: e.code === "AI_BUSY" }, { status: e.status });
    }
    console.error("[generate-course] 예상치 못한 오류:", e);
    return NextResponse.json(
      { error: `코스를 만드는 중 예상치 못한 오류가 났어요: ${e instanceof Error ? e.message : String(e)}`, code: "UNKNOWN" },
      { status: 500 },
    );
  }
}
