import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { jsonError, withUser } from "@/lib/server/session";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** 좋아요 토글 → { liked, likes } */
export const POST = withUser<Ctx>(async (user, { params }) => {
  const { id } = await params;
  const prisma = db();
  const course = await prisma.course.findFirst({ where: { id, isPublic: true }, select: { id: true } });
  if (!course) return jsonError(404, "코스를 찾을 수 없어요");
  const result = await prisma.$transaction(async (tx) => {
    const removed = await tx.like.deleteMany({ where: { userId: user.id, courseId: id } });
    if (removed.count) {
      const c = await tx.course.update({ where: { id }, data: { likesCount: { decrement: removed.count } } });
      return { liked: false, likes: Math.max(0, c.likesCount) };
    }
    const { count } = await tx.like.createMany({ data: [{ userId: user.id, courseId: id }], skipDuplicates: true });
    const c = await tx.course.update({ where: { id }, data: { likesCount: { increment: count } } });
    return { liked: true, likes: c.likesCount };
  });
  return NextResponse.json(result);
});
