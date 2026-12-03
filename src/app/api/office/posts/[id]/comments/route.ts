/**
 * 추천 글 댓글
 * GET    /api/office/posts/[id]/comments → { comments } (로그인 없이)
 * POST   /api/office/posts/[id]/comments { text } → { comment } (로그인)
 * DELETE /api/office/posts/[id]/comments?commentId= (내 댓글만)
 * 12단계 SQL 전이면 "준비 중" (officeGuard)
 */
import { NextResponse } from "next/server";
import { authorLabel, OFFICE_COMMENT_MAX, type OfficeCommentDto } from "@/lib/office";
import { db } from "@/lib/server/db";
import { officeGuard } from "@/lib/server/office";
import { dbErrorText, jsonError, withUser } from "@/lib/server/session";
import { viewerIdOf } from "@/lib/server/viewer";
import { readJson } from "@/lib/server/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const LIMIT = 200;
/** 한 사람이 1분에 남길 수 있는 댓글 수 (도배 막기) */
const PER_MINUTE = 5;

const include = { user: { select: { nickname: true, workplace: { select: { showCompany: true, companyName: true, areaName: true } } } } } as const;

function toDto(
  c: { id: string; userId: string; text: string; createdAt: Date; user: { nickname: string | null; workplace: { showCompany: boolean; companyName: string; areaName: string } | null } },
  me: string | null,
): OfficeCommentDto {
  return {
    id: c.id,
    nickname: c.user.nickname ?? "직장인",
    label: authorLabel(c.user.workplace),
    text: c.text,
    createdAt: c.createdAt.toISOString(),
    mine: !!me && c.userId === me,
  };
}

async function visiblePost(id: string) {
  const post = await db().officePost.findUnique({ where: { id }, select: { hidden: true } });
  return !!post && !post.hidden;
}

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  try {
    return await officeGuard(async () => {
      if (!(await visiblePost(id))) return jsonError(404, "글을 찾을 수 없어요");
      const [rows, me] = await Promise.all([
        db().officeComment.findMany({ where: { postId: id }, include, orderBy: { createdAt: "asc" }, take: LIMIT }),
        viewerIdOf(),
      ]);
      return NextResponse.json({ comments: rows.map((r) => toDto(r, me)) });
    });
  } catch (e) {
    return jsonError(500, dbErrorText(e), "DB_ERROR");
  }
}

export const POST = withUser<Ctx>(async (user, { params }, req) =>
  officeGuard(async () => {
    const { id } = await params;
    if (!(await visiblePost(id))) return jsonError(404, "글을 찾을 수 없어요");
    const b = await readJson(req, 4 * 1024);
    const text = typeof b?.text === "string" ? b.text.replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, OFFICE_COMMENT_MAX) : "";
    if (!text) return jsonError(400, "댓글을 입력해 주세요");
    const prisma = db();
    const recent = await prisma.officeComment.count({ where: { userId: user.id, createdAt: { gte: new Date(Date.now() - 60_000) } } });
    if (recent >= PER_MINUTE) return jsonError(429, "댓글을 너무 빨리 남기고 있어요. 잠시 뒤 다시 남겨 주세요");
    const row = await prisma.officeComment.create({ data: { userId: user.id, postId: id, text }, include });
    return NextResponse.json({ comment: toDto(row, user.id) });
  }),
);

export const DELETE = withUser<Ctx>(async (user, { params }, req) =>
  officeGuard(async () => {
    const { id } = await params;
    const cid = new URL(req.url).searchParams.get("commentId") ?? "";
    const r = await db().officeComment.deleteMany({ where: { id: cid, postId: id, userId: user.id } });
    if (!r.count) return jsonError(404, "댓글을 찾을 수 없어요");
    return NextResponse.json({ ok: true });
  }),
);
