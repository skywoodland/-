import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { toProfile } from "@/lib/server/mappers";
import { jsonError, withUser } from "@/lib/server/session";
import { parseProfileInput, readJson } from "@/lib/server/validate";

export const runtime = "nodejs";
const MAX_PROFILES = 20;

/** 프로필 추가 (맨 뒤에 붙음) */
export const POST = withUser(async (user, _ctx, req) => {
  const b = await readJson(req, 300 * 1024);
  if (!b) return jsonError(400, "요청 형식이 올바르지 않아요");
  const input = parseProfileInput(b, user.id);
  if (typeof input === "string") return jsonError(400, input);
  const prisma = db();
  const count = await prisma.profile.count({ where: { userId: user.id } });
  if (count >= MAX_PROFILES) return jsonError(400, `프로필은 ${MAX_PROFILES}개까지 만들 수 있어요`);
  const last = await prisma.profile.findFirst({ where: { userId: user.id }, orderBy: { sortOrder: "desc" } });
  const p = await prisma.profile.create({
    data: { userId: user.id, name: input.name, emoji: input.emoji, tasteCards: JSON.parse(JSON.stringify(input.tasteCards)), sortOrder: (last?.sortOrder ?? -1) + 1 },
  });
  return NextResponse.json({ profile: toProfile(p) });
});
