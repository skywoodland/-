import { NextResponse, after } from "next/server";
import { db } from "@/lib/server/db";
import { toMyCourse } from "@/lib/server/mappers";
import { jsonError, withUser } from "@/lib/server/session";
import { cleanStops, readJson, validDay } from "@/lib/server/validate";
import { grantInviteReward } from "@/lib/server/rewards";
import { recordPlaceEvents, shownEvents } from "@/lib/server/placeEvents";

export const runtime = "nodejs";

/** 코스 저장 (AI로 만든 코스, 커뮤니티에서 담은 코스) → DB id가 붙은 코스를 돌려줘요 */
export const POST = withUser(async (user, _ctx, req) => {
  const b = await readJson(req);
  const c = b?.course as Record<string, unknown> | undefined;
  if (!c) return jsonError(400, "요청 형식이 올바르지 않아요");
  const title = String(c.title ?? "")
    .trim()
    .slice(0, 40);
  // 지역은 최대 2곳 ("성수동, 강남역")
  const region = String(c.region ?? "")
    .trim()
    .slice(0, 62);
  const stops = cleanStops(c.stops);
  if (
    !title ||
    !region ||
    !validDay(c.day) ||
    typeof c.timeSlot !== "string" ||
    !stops
  ) {
    return jsonError(400, "코스 데이터가 올바르지 않아요");
  }
  const prisma = db();
  let profileId: string | null = null;
  if (typeof c.profileId === "string") {
    profileId =
      (
        await prisma.profile.findFirst({
          where: { id: c.profileId, userId: user.id },
          select: { id: true },
        })
      )?.id ?? null;
  }
  const source = c.source === "ai" || c.source === "mock" ? c.source : null;
  // 코스 저장과 (첫 AI 코스라면) 친구 초대 보상을 한 트랜잭션으로
  const { row, inviteReward } = await prisma.$transaction(async (tx) => {
    const row = await tx.course.create({
      data: {
        userId: user.id,
        profileId,
        title,
        region,
        dayOfWeek: c.day as string,
        timeSlot: (c.timeSlot as string).slice(0, 20),
        startMin: Number.isInteger(c.startMin) ? (c.startMin as number) : 600,
        spots: stops as unknown as object[],
        summary: typeof c.summary === "string" ? c.summary.slice(0, 300) : null,
        source,
        notices: Array.isArray(c.notices)
          ? c.notices.map(String).slice(0, 10)
          : undefined,
        isPinned: c.pinned === true,
      },
    });
    const inviteReward =
      source === "ai" ? await grantInviteReward(tx, user.id) : 0;
    return { row, inviteReward };
  });
  // 행동 기록: 방금 AI가 만든 코스(id "my-…")만 shown. 복제·담기는 같은 추천을 다시 센 것이라 빼요. 응답 뒤에 돌고 실패해도 저장에는 영향 없음
  if (source === "ai" && typeof c.id === "string" && c.id.startsWith("my-")) {
    after(() => recordPlaceEvents(shownEvents(stops), { courseId: row.id, userId: user.id, region }));
  }
  return NextResponse.json({ course: toMyCourse(row), inviteReward });
});
