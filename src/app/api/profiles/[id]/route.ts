import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { toProfile } from "@/lib/server/mappers";
import { jsonError, withUser } from "@/lib/server/session";
import { parseProfileInput, readJson } from "@/lib/server/validate";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** 프로필 편집 (취향 카드·이름·이모지) */
export const PATCH = withUser<Ctx>(async (user, { params }, req) => {
  const { id } = await params;
  const b = await readJson(req, 300 * 1024);
  if (!b) return jsonError(400, "요청 형식이 올바르지 않아요");
  const input = parseProfileInput(b, user.id);
  if (typeof input === "string") return jsonError(400, input);
  const prisma = db();
  const own = await prisma.profile.findFirst({ where: { id, userId: user.id } });
  if (!own) return jsonError(404, "프로필을 찾을 수 없어요");
  const p = await prisma.profile.update({ where: { id }, data: { ...input, tasteCards: JSON.parse(JSON.stringify(input.tasteCards)) } });
  return NextResponse.json({ profile: toProfile(p) });
});

/** 프로필 삭제 (마지막 하나는 남겨 둬요. 이 프로필로 만든 코스는 그대로 남고 프로필 연결만 풀려요) */
export const DELETE = withUser<Ctx>(async (user, { params }) => {
  const { id } = await params;
  const prisma = db();
  const own = await prisma.profile.findFirst({ where: { id, userId: user.id } });
  if (!own) return jsonError(404, "프로필을 찾을 수 없어요");
  if ((await prisma.profile.count({ where: { userId: user.id } })) <= 1) {
    return jsonError(400, "프로필은 하나 이상 있어야 해요");
  }
  await prisma.profile.delete({ where: { id } });
  return NextResponse.json({ ok: true });
});
