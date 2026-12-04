import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { toMyCourse } from "@/lib/server/mappers";
import { jsonError, withUser } from "@/lib/server/session";
import { collabReady, courseAccess, logActivity, MAX_MEMBERS } from "@/lib/server/collab";
import { readJson } from "@/lib/server/validate";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/**
 * 함께 보기: 공유 링크(body.s 서명)로 연 코스를 원본 그대로 내 코스 목록에 넣어요 (복사 아님).
 * 주인이 '함께 편집'으로 열어 두었으면 같이 고칠 수 있고, '보기만'이면 보고 투표만 해요.
 */
export const POST = withUser<Ctx>(async (user, { params }, req) => {
  const { id } = await params;
  const b = (await readJson(req)) ?? {};
  const prisma = db();
  if (!(await collabReady())) return jsonError(503, "함께 보기는 준비 중이에요. 지금은 [복사해서 담기]를 써 주세요", "COLLAB_NOT_READY");
  const course = await prisma.course.findUnique({ where: { id } });
  if (!course) return jsonError(404, "코스를 찾을 수 없어요");
  const access = await courseAccess(course, user.id, typeof b.s === "string" ? b.s : null);
  if (access.role === "owner") return jsonError(400, "내가 만든 코스예요", "OWNER");
  if (!access.role) return jsonError(403, "공유 링크로 연 코스만 함께 볼 수 있어요", "NO_ACCESS");
  if (!access.member) {
    const count = await prisma.courseMember.count({ where: { courseId: id } });
    if (count >= MAX_MEMBERS) return jsonError(400, `함께 보는 사람은 ${MAX_MEMBERS}명까지예요`, "TOO_MANY");
    await prisma.courseMember.upsert({
      where: { courseId_userId: { courseId: id, userId: user.id } },
      create: { courseId: id, userId: user.id, role: access.settings.linkRole },
      update: {},
    });
    await logActivity(id, user.id, "join", access.settings.linkRole === "edit" ? "함께 편집에 들어왔어요" : "함께 보기에 들어왔어요");
  }
  const [owner, members] = await Promise.all([
    prisma.user.findUnique({ where: { id: course.userId }, select: { nickname: true } }),
    prisma.courseMember.count({ where: { courseId: id } }),
  ]);
  return NextResponse.json({
    course: toMyCourse(course, {
      role: access.settings.linkRole,
      ownerNickname: owner?.nickname ?? undefined,
      members,
      unread: 0,
      notify: access.member?.notify ?? true,
    }),
  });
});
