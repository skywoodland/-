/**
 * 저장하기 (누를 때마다 켜고 끄기, [내 계정] > 저장한 점심에서 모아 봐요)
 * POST /api/office/posts/[id]/save → { saved, saves }
 */
import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { officeGuard } from "@/lib/server/office";
import { jsonError, withUser } from "@/lib/server/session";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export const POST = withUser<Ctx>(async (user, { params }) =>
  officeGuard(async () => {
    const { id } = await params;
    const prisma = db();
    const post = await prisma.officePost.findUnique({ where: { id }, select: { hidden: true } });
    if (!post || post.hidden) return jsonError(404, "글을 찾을 수 없어요");
    const existing = await prisma.officeSave.findUnique({ where: { userId_postId: { userId: user.id, postId: id } } });
    let saved: boolean;
    if (existing) {
      await prisma.officeSave.deleteMany({ where: { id: existing.id } });
      saved = false;
    } else {
      try {
        await prisma.officeSave.create({ data: { userId: user.id, postId: id } });
      } catch {
        // 두 번 빠르게 눌러 이미 들어갔으면 그대로
      }
      saved = true;
    }
    const saves = await prisma.officeSave.count({ where: { postId: id } });
    return NextResponse.json({ saved, saves });
  }),
);
