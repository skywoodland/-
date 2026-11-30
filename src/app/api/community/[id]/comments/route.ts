import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { jsonError, withUser } from "@/lib/server/session";
import { readJson } from "@/lib/server/validate";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** 댓글 쓰기 { text } (최대 300자) */
export const POST = withUser<Ctx>(async (user, { params }, req) => {
  const { id } = await params;
  const b = await readJson(req, 4096);
  const text = String(b?.text ?? "").trim();
  if (!text) return jsonError(400, "댓글 내용을 입력해 주세요");
  if (text.length > 300) return jsonError(400, "댓글은 300자까지 쓸 수 있어요");
  if (!user.nickname) return jsonError(400, "닉네임을 먼저 정해 주세요");
  const prisma = db();
  const course = await prisma.course.findFirst({ where: { id, isPublic: true }, select: { id: true } });
  if (!course) return jsonError(404, "코스를 찾을 수 없어요");
  const [comment] = await prisma.$transaction([
    prisma.comment.create({ data: { courseId: id, userId: user.id, text } }),
    prisma.course.update({ where: { id }, data: { commentsCount: { increment: 1 } } }),
  ]);
  return NextResponse.json({
    comment: { id: comment.id, nickname: user.nickname, text, createdAt: comment.createdAt.toISOString(), mine: true },
  });
});

/** 내 댓글 삭제 ?commentId= */
export const DELETE = withUser<Ctx>(async (user, { params }, req) => {
  const { id } = await params;
  const commentId = new URL(req.url).searchParams.get("commentId") ?? "";
  const prisma = db();
  const result = await prisma.$transaction(async (tx) => {
    const { count } = await tx.comment.deleteMany({ where: { id: commentId, courseId: id, userId: user.id } });
    if (count) await tx.course.update({ where: { id }, data: { commentsCount: { decrement: count } } });
    return count;
  });
  if (!result) return jsonError(404, "댓글을 찾을 수 없어요");
  return NextResponse.json({ ok: true });
});
