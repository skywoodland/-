import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { jsonError, withUser } from "@/lib/server/session";
import { shareToken, siteOrigin } from "@/lib/server/share";
import { courseAccess } from "@/lib/server/collab";
import type { ShareInfo } from "@/lib/kakaoShare";
import type { EditorStop } from "@/lib/types";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** POST: 내 코스(또는 함께 보는 코스)의 카카오톡 공유 정보 */
export const POST = withUser<Ctx>(async (user, { params }, req) => {
  const { id } = await params;
  const prisma = db();
  const course = await prisma.course.findUnique({ where: { id } });
  const role = course ? (await courseAccess(course, user.id)).role : null;
  if (!course || !role || role === "link") return jsonError(404, "코스를 찾을 수 없어요");

  const stops = (Array.isArray(course.spots) ? course.spots : []) as unknown as EditorStop[];
  const names = stops.map((s) => s.options[s.selected]?.name).filter(Boolean);
  const token = shareToken(id);
  const origin = siteOrigin(req);

  // 그림 지도(있으면) → 인증 사진 → 동선 그림 순서로 카드 그림을 골라요
  let imageUrl = `${origin}/api/share-image/${id}?s=${token}`;
  const art = await prisma.routeArt
    .findFirst({ where: { courseId: id, imageUrl: { not: null } }, orderBy: { createdAt: "desc" }, select: { imageUrl: true } })
    .catch(() => null); // 그림 지도 표가 아직 없으면 건너뛰어요
  if (art?.imageUrl?.startsWith("https://")) imageUrl = art.imageUrl;
  else if (course.coverPhotoUrl?.startsWith("https://")) imageUrl = course.coverPhotoUrl;

  const info: ShareInfo = {
    url: `${origin}/community/${id}?s=${token}`,
    title: course.title,
    description: `${course.region} · ${names.length}곳 | ${names.slice(0, 4).join(" → ")}${names.length > 4 ? " …" : ""}`,
    imageUrl,
  };
  return NextResponse.json(info);
});
