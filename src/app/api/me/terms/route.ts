import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { toMe } from "@/lib/server/mappers";
import { footprintBalance } from "@/lib/server/rewards";
import { jsonError, withUser } from "@/lib/server/session";

export const runtime = "nodejs";

/** 약관 동의: 필수(서비스 이용약관·개인정보 수집·이용·만 14세 이상) + 선택(마케팅 수신) */
export const POST = withUser(async (user, _ctx, req) => {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (b.service !== true || b.privacy !== true || b.age14 !== true) {
    return jsonError(400, "필수 약관에 모두 동의해 주세요", "TERMS_REQUIRED");
  }
  const updated = await db().user.update({
    where: { id: user.id },
    data: { termsAgreedAt: user.termsAgreedAt ?? new Date(), marketingAgreed: b.marketing === true },
  });
  return NextResponse.json({ user: { ...toMe(updated), freeFootprints: await footprintBalance(user.id) } });
});
