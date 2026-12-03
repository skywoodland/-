/**
 * 신고 (글당 한 번). 서로 다른 3명이 신고하면 숨기고 모아보기에서도 빼요
 * POST /api/office/posts/[id]/report { reason? } → { ok, hidden }
 */
import { after, NextResponse } from "next/server";
import { OFFICE_REPORT_REASONS } from "@/lib/office";
import { db } from "@/lib/server/db";
import { officeGuard, refreshOfficePlace } from "@/lib/server/office";
import { jsonError, withUser } from "@/lib/server/session";
import { readJson } from "@/lib/server/validate";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };
const HIDE_AT = 3;
const REASONS: readonly string[] = OFFICE_REPORT_REASONS;

export const POST = withUser<Ctx>(async (user, { params }, req) =>
  officeGuard(async () => {
    const { id } = await params;
    const prisma = db();
    const post = await prisma.officePost.findUnique({ where: { id }, select: { userId: true, placeId: true } });
    if (!post) return jsonError(404, "글을 찾을 수 없어요");
    if (post.userId === user.id) return jsonError(400, "내 글은 신고할 수 없어요");
    const b = await readJson(req, 1024);
    const reason = typeof b?.reason === "string" && REASONS.includes(b.reason) ? b.reason : null;
    try {
      await prisma.officeReport.create({ data: { userId: user.id, postId: id, reason } });
    } catch {
      return NextResponse.json({ ok: true, already: true });
    }
    const count = await prisma.officeReport.count({ where: { postId: id } });
    const hidden = count >= HIDE_AT;
    await prisma.officePost.update({ where: { id }, data: { reportsCount: count, ...(hidden ? { hidden: true } : {}) } });
    if (hidden) after(() => refreshOfficePlace(post.placeId));
    return NextResponse.json({ ok: true, hidden });
  }),
);
