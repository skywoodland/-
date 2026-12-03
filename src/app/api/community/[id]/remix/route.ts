import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { toMyCourse } from "@/lib/server/mappers";
import { jsonError, withUser } from "@/lib/server/session";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** 내 코스로 담기: 게시된 코스를 내 보관함으로 복사 (장소·예비안 B~E·시간 그대로, 자유롭게 수정 가능) */
export const POST = withUser<Ctx>(async (user, { params }) => {
  const { id } = await params;
  const prisma = db();
  const src = await prisma.course.findFirst({ where: { id, isPublic: true } });
  if (!src) return jsonError(404, "코스를 찾을 수 없어요");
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
    prisma.course.update({ where: { id }, data: { savesCount: { increment: src.userId === user.id ? 0 : 1 } } }),
  ]);
  return NextResponse.json({ course: toMyCourse(copy) });
});
