import { NextResponse, after } from "next/server";
import { db } from "@/lib/server/db";
import { jsonError, withUser } from "@/lib/server/session";
import { collabReady, courseAccess, logActivity, MAX_MEMBERS, readVotes } from "@/lib/server/collab";
import { readJson } from "@/lib/server/validate";
import type { EditorStop } from "@/lib/types";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/**
 * 장소별 동의(1)·반대(-1)·취소(0). 주인·함께 보는 사람·공유 링크(body.s)로 연 사람만.
 * 링크로만 열고 아직 함께 보기에 안 들어온 사람은 투표하면서 함께 보기에 들어가요 (활동 알림을 주고받으려고).
 */
export const POST = withUser<Ctx>(async (user, { params }, req) => {
  const { id } = await params;
  const b = (await readJson(req)) ?? {};
  const stopKey = typeof b.stopKey === "string" ? b.stopKey.slice(0, 80) : "";
  const value = b.value === 1 ? 1 : b.value === -1 ? -1 : 0;
  if (!stopKey) return jsonError(400, "어느 장소인지 알려 주세요");
  if (!(await collabReady())) return jsonError(503, "투표는 준비 중이에요", "COLLAB_NOT_READY");
  const prisma = db();
  const course = await prisma.course.findUnique({ where: { id }, select: { id: true, userId: true, spots: true } });
  if (!course) return jsonError(404, "코스를 찾을 수 없어요");
  const access = await courseAccess(course, user.id, typeof b.s === "string" ? b.s : null);
  if (!access.role) return jsonError(403, "공유 받은 사람만 투표할 수 있어요", "NO_ACCESS");
  if (!access.settings.allowVotes) return jsonError(400, "이 코스는 투표를 받지 않아요", "VOTES_OFF");
  const stops = (Array.isArray(course.spots) ? course.spots : []) as unknown as EditorStop[];
  const stop = stops.find((s) => s.key === stopKey);
  if (!stop) return jsonError(404, "코스에 없는 장소예요. 새로고침해 주세요", "STOP_GONE");

  let joined = false;
  if (access.role === "link") {
    const count = await prisma.courseMember.count({ where: { courseId: id } });
    if (count < MAX_MEMBERS) {
      await prisma.courseMember.upsert({
        where: { courseId_userId: { courseId: id, userId: user.id } },
        create: { courseId: id, userId: user.id, role: access.settings.linkRole },
        update: {},
      });
      joined = true;
    }
  }
  if (value === 0) await prisma.courseVote.deleteMany({ where: { courseId: id, stopKey, userId: user.id } });
  else
    await prisma.courseVote.upsert({
      where: { courseId_stopKey_userId: { courseId: id, stopKey, userId: user.id } },
      create: { courseId: id, stopKey, userId: user.id, value },
      update: { value, updatedAt: new Date() },
    });

  const name = stop.options?.[stop.selected]?.name ?? "장소";
  if (value) after(() => logActivity(id, user.id, "vote", `'${name}'에 ${value > 0 ? "👍 동의" : "👎 반대"}했어요`));
  const votes = await readVotes(id, user.id);
  return NextResponse.json({ votes, joined });
});
