import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { toMe, toMyCourse, toProfile } from "@/lib/server/mappers";
import { configuredProviders, currentUser, dbErrorText, jsonError, missingAuthEnv, withUser } from "@/lib/server/session";
import { nicknameRuleError } from "@/lib/nickname";
import { grantInviteReward } from "@/lib/server/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 앱 시작 시 한 번: 로그인 상태 + 내 프로필·코스·발자국 */
export async function GET() {
  const missing = missingAuthEnv();
  const providers = configuredProviders();
  if (missing.length) return NextResponse.json({ configured: false, missing, providers, user: null });
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ configured: true, missing: [], providers, user: null });
    const prisma = db();
    const [profiles, courses, footprints] = await Promise.all([
      prisma.profile.findMany({ where: { userId: user.id }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
      prisma.course.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }),
      prisma.footprintLog.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 20 }),
    ]);
    return NextResponse.json({
      configured: true,
      missing: [],
      providers,
      user: toMe(user),
      profiles: profiles.map(toProfile),
      courses: courses.map(toMyCourse),
      footprints: footprints.map((f) => ({
        id: f.id,
        amount: f.amount,
        type: f.type,
        reason: f.reason,
        expiresAt: f.expiresAt?.toISOString() ?? null,
        createdAt: f.createdAt.toISOString(),
      })),
    });
  } catch (e) {
    console.error("[api/me]", e);
    return jsonError(500, dbErrorText(e), "DB_ERROR");
  }
}

/** 닉네임 설정·변경, 마케팅 수신 동의 변경 */
export const PATCH = withUser(async (user, _ctx, req) => {
  const body = (await req.json().catch(() => ({}))) as { nickname?: unknown; marketingAgreed?: unknown };
  const data: { nickname?: string; marketingAgreed?: boolean } = {};
  if (body.nickname !== undefined) {
    const v = String(body.nickname).trim();
    const err = nicknameRuleError(v);
    if (err) return jsonError(400, err, "NICKNAME_INVALID");
    if (!user.termsAgreedAt) return jsonError(400, "약관 동의를 먼저 해 주세요", "TERMS_REQUIRED");
    data.nickname = v;
  }
  if (typeof body.marketingAgreed === "boolean") data.marketingAgreed = body.marketingAgreed;
  try {
    const updated = await db().user.update({ where: { id: user.id }, data });
    // 닉네임을 처음 정한 순간 = 가입 완료 → 초대 보상
    if (!user.nickname && updated.nickname) await grantInviteReward(user.id).catch((e) => console.error("[invite]", e));
    const fresh = await db().user.findUniqueOrThrow({ where: { id: user.id } });
    return NextResponse.json({ user: toMe(fresh) });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return jsonError(409, "이미 사용 중인 닉네임이에요", "NICKNAME_TAKEN");
    throw e;
  }
});
