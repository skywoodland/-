import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { jsonError, withUser } from "@/lib/server/session";
import { readJson } from "@/lib/server/validate";

export const runtime = "nodejs";

/** 프로필 순서 바꾸기: { ids: [첫째, 둘째, …] } */
export const PUT = withUser(async (user, _ctx, req) => {
  const b = await readJson(req);
  const ids = Array.isArray(b?.ids) ? (b!.ids as unknown[]).map(String) : null;
  if (!ids) return jsonError(400, "요청 형식이 올바르지 않아요");
  const prisma = db();
  const mine = await prisma.profile.findMany({ where: { userId: user.id }, select: { id: true } });
  const set = new Set(mine.map((p) => p.id));
  if (ids.length !== set.size || !ids.every((id) => set.has(id))) {
    return jsonError(400, "프로필 목록이 바뀌었어요. 새로고침 후 다시 시도해 주세요");
  }
  await prisma.$transaction(ids.map((id, i) => prisma.profile.update({ where: { id }, data: { sortOrder: i } })));
  return NextResponse.json({ ok: true });
});
