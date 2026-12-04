import { NextResponse, after } from "next/server";
import type { EditorStop } from "@/lib/types";
import { diffCourseEvents, recordPlaceEvents } from "@/lib/server/placeEvents";
import { db } from "@/lib/server/db";
import { toMyCourse } from "@/lib/server/mappers";
import { jsonError, withUser } from "@/lib/server/session";
import { cleanStops, readJson, validDay } from "@/lib/server/validate";
import { canEditCourse, courseAccess, describeEdit, logActivity, sharedSummaries } from "@/lib/server/collab";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** GET: 코스 다시 읽기 (함께 편집하는 코스를 다른 사람이 고쳤을 때) — 주인·함께 보는 사람만 */
export const GET = withUser<Ctx>(async (user, { params }) => {
  const { id } = await params;
  const prisma = db();
  const row = await prisma.course.findUnique({ where: { id } });
  if (!row) return jsonError(404, "코스를 찾을 수 없어요");
  const { role } = await courseAccess(row, user.id);
  if (!role || role === "link") return jsonError(404, "코스를 찾을 수 없어요");
  const sum = (await sharedSummaries(user.id, row.userId === user.id ? [id] : [])).get(id);
  const owner = role === "owner" ? null : await prisma.user.findUnique({ where: { id: row.userId }, select: { nickname: true } });
  const shared = sum || role !== "owner" ? { role, ownerNickname: owner?.nickname ?? undefined, members: sum?.members ?? 0, unread: sum?.unread ?? 0, notify: sum?.notify ?? true } : undefined;
  return NextResponse.json({ course: toMyCourse(row, shared), updatedAt: row.updatedAt.toISOString() });
});

/**
 * 코스 수정: 📌 고정, 장소 교체·순서·머무는 시간(spots), 제목, 시작 시각, 요일.
 * 주인 또는 '함께 편집' 공유 링크로 들어온 사람이 고칠 수 있어요 (상단 고정은 주인만).
 */
export const PATCH = withUser<Ctx>(async (user, { params }, req) => {
  const { id } = await params;
  const b = await readJson(req);
  if (!b) return jsonError(400, "요청 형식이 올바르지 않아요");
  const data: { isPinned?: boolean; spots?: object[]; title?: string; startMin?: number; dayOfWeek?: string } = {};
  if (typeof b.pinned === "boolean") data.isPinned = b.pinned;
  if (b.stops !== undefined) {
    const stops = cleanStops(b.stops);
    if (!stops) {
      console.warn("[course PATCH] 장소 데이터 거절", JSON.stringify(b.stops)?.slice(0, 500));
      return jsonError(400, "코스 장소 데이터가 올바르지 않아요");
    }
    data.spots = stops as unknown as object[];
  }
  if (typeof b.title === "string" && b.title.trim()) data.title = b.title.trim().slice(0, 40);
  if (validDay(b.day)) data.dayOfWeek = b.day;
  if (Number.isInteger(b.startMin) && (b.startMin as number) >= 0 && (b.startMin as number) < 24 * 60) data.startMin = b.startMin as number;
  const prisma = db();
  const can = await canEditCourse(id, user.id);
  if (!can) {
    const exists = await prisma.course.findUnique({ where: { id }, select: { userId: true } });
    // 함께 보는 사람인데 편집 권한이 없으면 알아볼 수 있게
    if (exists && (await courseAccess({ id, userId: exists.userId }, user.id)).role === "view")
      return jsonError(403, "코스 주인이 '보기만'으로 공유했어요. 투표로 의견을 남겨 주세요", "VIEW_ONLY");
    return jsonError(404, "코스를 찾을 수 없어요");
  }
  const own = can.course;
  // 상단 고정은 주인 목록에서만 쓰는 값이라 함께 편집하는 사람은 바꾸지 않아요
  if (can.role !== "owner") delete data.isPinned;
  if (!Object.keys(data).length) return NextResponse.json({ ok: true });
  const row = await prisma.course.update({ where: { id }, data });
  const prev = (Array.isArray(own.spots) ? own.spots : []) as unknown as EditorStop[];
  // 행동 기록: 이전 장소 목록과 비교해 바뀜·빠짐·월드컵 우승·새로 들어감 (응답 뒤에, 실패해도 저장에는 영향 없음)
  if (data.spots) {
    const events = diffCourseEvents(prev, data.spots as unknown as EditorStop[]);
    if (events.length) after(() => recordPlaceEvents(events, { courseId: id, userId: user.id, region: own.region }));
  }
  // 함께 보는 코스면 활동 알림 (고정 표시만 바꾼 건 빼요)
  if (data.spots || data.title || data.dayOfWeek || data.startMin !== undefined) {
    const other = { title: data.title !== own.title ? data.title : undefined, day: data.dayOfWeek, startMin: data.startMin };
    const text = data.spots ? describeEdit(prev, data.spots as unknown as EditorStop[], other) : describeEdit(null, null, other);
    after(() => logActivity(id, user.id, "edit", text));
  }
  return NextResponse.json({ course: toMyCourse(row), updatedAt: row.updatedAt.toISOString() });
});

/** 주인은 코스 삭제, 함께 보는 사람은 '함께 보기에서 나가기'(내 목록에서만 빠져요) */
export const DELETE = withUser<Ctx>(async (user, { params }) => {
  const { id } = await params;
  const prisma = db();
  const { count } = await prisma.course.deleteMany({ where: { id, userId: user.id } });
  if (count) return NextResponse.json({ ok: true });
  const left = await prisma.courseMember.deleteMany({ where: { courseId: id, userId: user.id } }).catch(() => ({ count: 0 }));
  if (!left.count) return jsonError(404, "코스를 찾을 수 없어요");
  return NextResponse.json({ ok: true, left: true });
});

/** 창을 닫을 때 navigator.sendBeacon(POST)으로 보낸 마지막 변경 */
export const POST = PATCH;
