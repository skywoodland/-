/**
 * 저장한 점심 (내가 저장한 추천 글, 최근 저장 순)
 * GET /api/office/saved?cursor=0 → { posts, nextCursor } (로그인)
 */
import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { officeGuard, postInclude, toPostDtos } from "@/lib/server/office";
import { withUser } from "@/lib/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE = 20;

export const GET = withUser<unknown>(async (user, _ctx, req) =>
  officeGuard(async () => {
    const skip = Math.max(0, Number(new URL(req.url).searchParams.get("cursor")) || 0);
    const rows = await db().officeSave.findMany({
      where: { userId: user.id, post: { hidden: false } },
      include: { post: { include: postInclude } },
      orderBy: { createdAt: "desc" },
      skip,
      take: PAGE + 1,
    });
    const posts = await toPostDtos(
      rows.slice(0, PAGE).map((r) => r.post),
      user.id,
    );
    return NextResponse.json({ posts, nextCursor: rows.length > PAGE ? skip + PAGE : null });
  }),
);
