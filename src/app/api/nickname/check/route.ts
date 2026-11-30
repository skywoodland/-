import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { nicknameRuleError } from "@/lib/nickname";
import { withUser } from "@/lib/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 닉네임 실시간 확인: GET /api/nickname/check?value=… → { available, reason? } */
export const GET = withUser(async (user, _ctx, req) => {
  const v = (new URL(req.url).searchParams.get("value") ?? "").trim();
  const err = nicknameRuleError(v);
  if (err) return NextResponse.json({ available: false, reason: err });
  if (v === user.nickname) return NextResponse.json({ available: true, mine: true });
  const taken = await db().user.findUnique({ where: { nickname: v }, select: { id: true } });
  return NextResponse.json(taken ? { available: false, reason: "이미 사용 중인 닉네임이에요" } : { available: true });
});
