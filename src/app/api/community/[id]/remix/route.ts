import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { toMyCourse } from "@/lib/server/mappers";
import { jsonError, withUser } from "@/lib/server/session";
import { courseAccess } from "@/lib/server/collab";
import { readJson } from "@/lib/server/validate";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/**
 * 내 코스로 담기(복사): 코스를 내 보관함으로 복사 (장소·예비안·시간 그대로, 원본과 따로 자유롭게 수정).
 * 게시된 코스는 누구나, 게시 전 코스는 공유 링크(body.s 서명)로 열었거나 함께 보는 사람만 담을 수 있어요.
 */
export const POST = withUser<Ctx>(async (user, { params }, req) => {
  const { id } = await params;
  const b = (await readJson(req)) ?? {};
  const prisma = db();
  const src = await prisma.course.findUnique({ where: { id } });
  if (!src) return jsonError(404, "코스를 찾을 수 없어요");
  if (!src.isPublic) {
    const { role } = await courseAccess(src, user.id, typeof b.s === "string" ? b.s : null);
    if (!role) return jsonError(404, "코스를 찾을 수 없어요");
  }
  const [copy] = await prisma.$transaction([
    prisma.course.create({
      data: {
        userId: user.id,
        title: src.title,
        region: src.region,
        dayOfWeek: src.dayOfWeek,
        timeSlot: src.timeSlot,
        startMin: src.startMin,
        spots: src.spots ?? [],
        summary: src.summary,
        // 운영 코스를 담아도 내 코스는 '맘대로 에디터' 표시가 붙지 않게
        source: src.source === "official" ? null : src.source,
        remixedFromId: src.id,
      },
    }),
    // 게시된 코스만 '담기' 수를 세요 (내 코스면 그대로)
    prisma.course.update({ where: { id }, data: { savesCount: { increment: src.userId === user.id || !src.isPublic ? 0 : 1 } } }),
  ]);
  return NextResponse.json({ course: toMyCourse(copy) });
});
