import { NextResponse } from "next/server";
import { DAYS, TIME_SLOTS } from "@/lib/mock";
import type { GenerateCourseRequest, GenerateCourseResponse } from "@/lib/types";
import { CourseGenError } from "@/lib/server/errors";
import { generateRealCourse } from "@/lib/server/engine";
import { currentUser, missingAuthEnv } from "@/lib/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60; // Vercel 함수 최대 실행 시간(초)

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const strList = (v: unknown, maxItems: number, maxLen: number) =>
  Array.isArray(v) ? v.map((x) => str(x, maxLen)).filter(Boolean).slice(0, maxItems) : [];

function validate(body: unknown): GenerateCourseRequest | string {
  const b = (body ?? {}) as Record<string, unknown>;
  const req: GenerateCourseRequest = {
    profileName: str(b.profileName, 20),
    tasteCards: strList(b.tasteCards, 12, 20),
    title: str(b.title, 30),
    region: str(b.region, 30),
    day: str(b.day, 1),
    timeSlot: str(b.timeSlot, 10),
    mustVisit: strList(b.mustVisit, 3, 40),
    profileId: str(b.profileId, 40) || undefined,
  };
  if (!req.region) return "지역을 입력해 주세요";
  if (!DAYS.includes(req.day)) return "요일이 올바르지 않아요";
  if (!TIME_SLOTS.some((t) => t.label === req.timeSlot)) return "시간대가 올바르지 않아요";
  if (!req.title) return "코스 제목을 입력해 주세요";
  return req;
}

export async function POST(request: Request) {
  // 코스 만들기는 로그인한 회원만 (AI·지도 API 비용 보호)
  const miss = missingAuthEnv();
  if (miss.length) {
    return NextResponse.json({ error: `서버에 ${miss.join(", ")}이(가) 설정되지 않았어요`, code: "MISSING_KEYS" }, { status: 500 });
  }
  try {
    if (!(await currentUser())) return NextResponse.json({ error: "로그인이 필요해요", code: "UNAUTHORIZED" }, { status: 401 });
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

  try {
    const { course, notices } = await generateRealCourse(req);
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
