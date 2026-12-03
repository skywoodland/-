/**
 * 나도 추천 (누를 때마다 켜고 끄기)
 * POST /api/office/posts/[id]/like → { liked, likes }
 */
import { after, NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { officeGuard, refreshOfficePlace } from "@/lib/server/office";
import { jsonError, withUser } from "@/lib/server/session";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export const POST = withUser<Ctx>(async (user, { params }) =>
  officeGuard(async () => {
    const { id } = await params;
    const prisma = db();
    const post = await prisma.officePost.findUnique({ where: { id }, select: { id: true, hidden: true, placeId: true } });
    if (!post || post.hidden) return jsonError(404, "글을 찾을 수 없어요");
    const existing = await prisma.officePostLike.findUnique({ where: { userId_postId: { userId: user.id, postId: id } } });
    let liked: boolean;
    if (existing) {
      await prisma.$transaction([
        prisma.officePostLike.delete({ where: { id: existing.id } }),
        prisma.officePost.update({ where: { id }, data: { likesCount: { decrement: 1 } } }),
      ]);
      liked = false;
    } else {
      try {
        await prisma.$transaction([
          prisma.officePostLike.create({ data: { userId: user.id, postId: id } }),
          prisma.officePost.update({ where: { id }, data: { likesCount: { increment: 1 } } }),
        ]);
      } catch {
        // 두 번 빠르게 눌러 이미 들어갔으면 그대로
      }
      liked = true;
    }
    const { likesCount } = await prisma.officePost.findUniqueOrThrow({ where: { id }, select: { likesCount: true } });
    after(() => refreshOfficePlace(post.placeId));
    return NextResponse.json({ liked, likes: Math.max(0, likesCount) });
  }),
);
