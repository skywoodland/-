/**
 * 내 추천 글 하나
 * GET    /api/office/posts/[id] → { post } (로그인 없이, 숨긴 글은 글쓴이만)
 * PATCH  /api/office/posts/[id] { tags, tip, photos } (글쓴이만)
 * DELETE /api/office/posts/[id] (글쓴이만)
 */
import { after, NextResponse } from "next/server";
import { OFFICE_PHOTO_MAX, OFFICE_TIP_MAX, cleanOfficeTags, type OfficeKind } from "@/lib/office";
import { db } from "@/lib/server/db";
import { officeGuard, postInclude, refreshOfficePlace, toPostDto } from "@/lib/server/office";
import { isOwnUploadUrl } from "@/lib/server/s3";
import { dbErrorText, jsonError, withUser } from "@/lib/server/session";
import { viewerIdOf } from "@/lib/server/viewer";
import { readJson } from "@/lib/server/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  try {
    return await officeGuard(async () => {
      const me = await viewerIdOf();
      const row = await db().officePost.findUnique({ where: { id }, include: postInclude });
      if (!row || (row.hidden && row.userId !== me)) return jsonError(404, "글을 찾을 수 없어요");
      const liked = me ? !!(await db().officePostLike.findUnique({ where: { userId_postId: { userId: me, postId: id } } })) : false;
      return NextResponse.json({ post: toPostDto(row, me, liked ? new Set([id]) : new Set()) });
    });
  } catch (e) {
    return jsonError(500, dbErrorText(e), "DB_ERROR");
  }
}

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export const PATCH = withUser<Ctx>(async (user, { params }, req) =>
  officeGuard(async () => {
    const { id } = await params;
    const prisma = db();
    const own = await prisma.officePost.findFirst({ where: { id, userId: user.id }, select: { placeKind: true, placeId: true } });
    if (!own) return jsonError(404, "글을 찾을 수 없어요");
    const b = await readJson(req, 16 * 1024);
    const tags = cleanOfficeTags(own.placeKind as OfficeKind, b?.tags);
    if (!tags.length) return jsonError(400, "칩을 1개 이상 골라 주세요");
    const photos = (Array.isArray(b?.photos) ? b.photos : []).filter((u): u is string => isOwnUploadUrl(u, user.id)).slice(0, OFFICE_PHOTO_MAX);
    const row = await prisma.officePost.update({
      where: { id },
      data: { tags, tip: clean(b?.tip, OFFICE_TIP_MAX) || null, photos },
      include: postInclude,
    });
    after(() => refreshOfficePlace(own.placeId));
    return NextResponse.json({ post: toPostDto(row, user.id, new Set()) });
  }),
);

export const DELETE = withUser<Ctx>(async (user, { params }) =>
  officeGuard(async () => {
    const { id } = await params;
    const prisma = db();
    const own = await prisma.officePost.findFirst({ where: { id, userId: user.id }, select: { placeId: true } });
    if (!own) return jsonError(404, "글을 찾을 수 없어요");
    await prisma.officePost.delete({ where: { id } });
    after(() => refreshOfficePlace(own.placeId));
    return NextResponse.json({ ok: true });
  }),
);
