import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { toMe, toMyCourse, toProfile } from "@/lib/server/mappers";
import { configuredProviders, currentUser, dbErrorText, jsonError, missingAuthEnv, withUser } from "@/lib/server/session";
import { nicknameRuleError } from "@/lib/nickname";
import { footprintBalance } from "@/lib/server/rewards";
import { sharedSummaries } from "@/lib/server/collab";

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
    const [profiles, courses, joined, footprints, balance] = await Promise.all([
      prisma.profile.findMany({ where: { userId: user.id }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
      prisma.course.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }),
      // 공유 링크로 함께 보기에 들어간 코스 (13단계 DB 전이면 빈 목록)
      prisma.course
        .findMany({ where: { members: { some: { userId: user.id } } }, include: { user: { select: { nickname: true } }, share: { select: { linkRole: true } } }, orderBy: { updatedAt: "desc" } })
        .catch(() => []),
      prisma.footprintLog.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 20 }),
      footprintBalance(user.id),
    ]);
    return NextResponse.json({
      configured: true,
      missing: [],
      providers,
      user: { ...toMe(user), freeFootprints: balance },
      profiles: profiles.map(toProfile),
      courses: await withShared(user.id, courses, joined),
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
    return NextResponse.json({ user: { ...toMe(updated), freeFootprints: await footprintBalance(user.id) } });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return jsonError(409, "이미 사용 중인 닉네임이에요", "NICKNAME_TAKEN");
    throw e;
  }
});

type CourseRow = Awaited<ReturnType<ReturnType<typeof db>["course"]["findMany"]>>[number];

/** 내 코스 + 함께 보는 코스 (함께 보는 사람 수·안 읽은 활동 수) */
async function withShared(userId: string, own: CourseRow[], joined: (CourseRow & { user: { nickname: string | null }; share: { linkRole: string } | null })[]) {
  const sum = await sharedSummaries(userId, own.map((c) => c.id));
  return [
    ...own.map((c) => {
      const s = sum.get(c.id);
      return toMyCourse(c, s && s.members > 0 ? { role: "owner", ...s } : undefined);
    }),
    ...joined.map(({ user, share, ...c }) => {
      const s = sum.get(c.id);
      // 권한은 지금 링크 설정을 따라요
      return toMyCourse(c, { role: share?.linkRole === "edit" ? "edit" : "view", ownerNickname: user.nickname ?? undefined, members: s?.members ?? 0, unread: s?.unread ?? 0, notify: s?.notify ?? true });
    }),
  ];
}
