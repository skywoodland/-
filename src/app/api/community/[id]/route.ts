import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { db, readPublishMeta } from "@/lib/server/db";
import { feedInclude, toDetail } from "@/lib/server/community";
import { dbErrorText, jsonError, missingAuthEnv } from "@/lib/server/session";
import { validShareToken } from "@/lib/server/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 코스 상세 (게시된 코스는 누구나, 비공개는 작성자 또는 카카오톡 공유 링크(?s=서명)로 연 사람) */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!process.env.DATABASE_URL) return jsonError(500, "서버에 DATABASE_URL이 설정되지 않았어요", "MISSING_KEYS");
  try {
    let me: string | null = null;
    if (!missingAuthEnv().length) me = (await auth().catch(() => null))?.user?.id ?? null;
    const prisma = db();
    const c = await prisma.course.findUnique({ where: { id }, include: { ...feedInclude, photos: true } });
    if (!c || (!c.isPublic && c.userId !== me && !validShareToken(id, new URL(req.url).searchParams.get("s")))) return jsonError(404, "코스를 찾을 수 없어요");
    const [like, comments, meta] = await Promise.all([
      me ? prisma.like.findUnique({ where: { userId_courseId: { userId: me, courseId: id } } }) : null,
      prisma.comment.findMany({ where: { courseId: id }, include: { user: { select: { nickname: true } } }, orderBy: { createdAt: "asc" }, take: 100 }),
      readPublishMeta(id),
    ]);
    return NextResponse.json({
      course: toDetail(c, {
        likedByMe: !!like,
        isMine: c.userId === me,
        meta,
        comments: comments.map((m) => ({
          id: m.id,
          nickname: m.user.nickname ?? "알 수 없음",
          text: m.text,
          createdAt: m.createdAt.toISOString(),
          mine: m.userId === me,
        })),
      }),
    });
  } catch (e) {
    console.error("[community/id]", e);
    return jsonError(500, dbErrorText(e), "DB_ERROR");
  }
}
