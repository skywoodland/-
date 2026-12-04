import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { jsonError, withUser } from "@/lib/server/session";
import { collabReady, courseAccess, markSeen, readActivity, readMembers, readVotes } from "@/lib/server/collab";
import { readJson } from "@/lib/server/validate";
import type { CollabRole, CollabState } from "@/lib/types";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

async function load(id: string, userId: string) {
  const course = await db().course.findUnique({ where: { id }, select: { id: true, userId: true, updatedAt: true } });
  if (!course) return null;
  const access = await courseAccess(course, userId);
  if (!access.role || access.role === "link") return null;
  return { course, access, role: access.role as CollabRole };
}

async function state(id: string, userId: string): Promise<CollabState | null> {
  const r = await load(id, userId);
  if (!r) return null;
  const ready = await collabReady();
  const { course, access, role } = r;
  const seenAt = role === "owner" ? access.settings.ownerSeenAt : (access.member?.seenAt ?? new Date(0));
  const [members, activity, votes] = await Promise.all([
    ready ? readMembers(course) : [],
    ready ? readActivity(id, userId, seenAt) : [],
    ready ? readVotes(id, userId) : {},
  ]);
  return {
    ready,
    myRole: role,
    linkRole: access.settings.linkRole,
    allowVotes: access.settings.allowVotes,
    notify: role === "owner" ? access.settings.ownerNotify : (access.member?.notify ?? true),
    members,
    activity,
    votes,
    updatedAt: course.updatedAt.toISOString(),
  };
}

/** GET: 함께 보기 설정·사람·활동·투표 (?seen=1이면 활동을 읽음으로) */
export const GET = withUser<Ctx>(async (user, { params }, req) => {
  const { id } = await params;
  const s = await state(id, user.id);
  if (!s) return jsonError(404, "코스를 찾을 수 없어요");
  if (new URL(req.url).searchParams.get("seen") === "1" && s.ready) await markSeen(id, user.id, s.myRole);
  return NextResponse.json(s);
});

/**
 * PATCH: 주인은 링크 권한(linkRole)·투표 허용(allowVotes)·사람 내보내기(removeUserId),
 * 누구나 자기 알림 받기(notify)
 */
export const PATCH = withUser<Ctx>(async (user, { params }, req) => {
  const { id } = await params;
  const b = await readJson(req);
  if (!b) return jsonError(400, "요청 형식이 올바르지 않아요");
  if (!(await collabReady())) return jsonError(503, "함께 보기는 준비 중이에요 (DB 13단계 업그레이드 필요)", "COLLAB_NOT_READY");
  const r = await load(id, user.id);
  if (!r) return jsonError(404, "코스를 찾을 수 없어요");
  const prisma = db();
  if (r.role === "owner") {
    const data: { linkRole?: string; allowVotes?: boolean; ownerNotify?: boolean; updatedAt: Date } = { updatedAt: new Date() };
    if (b.linkRole === "view" || b.linkRole === "edit") data.linkRole = b.linkRole;
    if (typeof b.allowVotes === "boolean") data.allowVotes = b.allowVotes;
    if (typeof b.notify === "boolean") data.ownerNotify = b.notify;
    await prisma.courseShare.upsert({ where: { courseId: id }, create: { courseId: id, ...data }, update: data });
    if (data.linkRole) await prisma.courseMember.updateMany({ where: { courseId: id }, data: { role: data.linkRole } });
    if (typeof b.removeUserId === "string") await prisma.courseMember.deleteMany({ where: { courseId: id, userId: b.removeUserId } });
  } else {
    if (b.linkRole !== undefined || b.allowVotes !== undefined || b.removeUserId !== undefined)
      return jsonError(403, "공유 설정은 코스를 만든 사람만 바꿀 수 있어요", "NOT_OWNER");
    if (typeof b.notify === "boolean")
      await prisma.courseMember.update({ where: { courseId_userId: { courseId: id, userId: user.id } }, data: { notify: b.notify } });
  }
  return NextResponse.json(await state(id, user.id));
});
