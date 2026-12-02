import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { toMyCourse } from "@/lib/server/mappers";
import { jsonError, withUser } from "@/lib/server/session";
import { cleanStops, readJson, validDay } from "@/lib/server/validate";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** 코스 수정: 📌 고정, 장소 교체·순서·머무는 시간(spots), 제목, 시작 시각, 요일 */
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
  const own = await prisma.course.findFirst({ where: { id, userId: user.id }, select: { id: true } });
  if (!own) return jsonError(404, "코스를 찾을 수 없어요");
  const row = await prisma.course.update({ where: { id }, data });
  return NextResponse.json({ course: toMyCourse(row) });
});

export const DELETE = withUser<Ctx>(async (user, { params }) => {
  const { id } = await params;
  const { count } = await db().course.deleteMany({ where: { id, userId: user.id } });
  if (!count) return jsonError(404, "코스를 찾을 수 없어요");
  return NextResponse.json({ ok: true });
});

/** 창을 닫을 때 navigator.sendBeacon(POST)으로 보낸 마지막 변경 */
export const POST = PATCH;
