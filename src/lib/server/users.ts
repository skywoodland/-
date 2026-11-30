import { cookies } from "next/headers";
import { db } from "./db";

export const INVITE_COOKIE = "mdr_invite";
export const INVITE_REWARD = 5;
export const FREE_FOOTPRINT_DAYS = 60;

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 헷갈리는 0/O, 1/I 제외
function randomCode(len = 6) {
  let s = "";
  for (let i = 0; i < len; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return s;
}

/** 소셜 로그인 직후: 같은 소셜 계정이면 기존 회원, 처음이면 새 회원 (닉네임·약관은 온보딩에서) */
export async function upsertSocialUser(a: { provider: string; providerAccountId: string; email: string | null; image: string | null }) {
  const prisma = db();
  const found = await prisma.user.findUnique({
    where: { authProvider_authProviderId: { authProvider: a.provider, authProviderId: a.providerAccountId } },
  });
  if (found) {
    if ((a.email && a.email !== found.email) || (a.image && a.image !== found.image)) {
      return prisma.user.update({ where: { id: found.id }, data: { email: a.email ?? found.email, image: a.image ?? found.image } });
    }
    return found;
  }

  // 초대 링크로 들어왔으면 초대한 사람 기록
  let invitedBy: string | null = null;
  try {
    const code = (await cookies()).get(INVITE_COOKIE)?.value;
    if (code) invitedBy = (await prisma.user.findUnique({ where: { inviteCode: code }, select: { id: true } }))?.id ?? null;
  } catch {}

  for (let i = 0; ; i++) {
    try {
      return await prisma.user.create({
        data: {
          authProvider: a.provider,
          authProviderId: a.providerAccountId,
          email: a.email,
          image: a.image,
          inviteCode: randomCode(),
          invitedBy,
        },
      });
    } catch (e) {
      // 초대 코드가 우연히 겹치면 다시 (P2002 = unique 위반)
      if ((e as { code?: string }).code === "P2002" && i < 5) continue;
      throw e;
    }
  }
}

/**
 * 가입 완료(닉네임 처음 설정) 시 초대 보상: 초대한 사람·받은 사람 모두 무료 발자국 5개 (60일)
 */
export async function grantInviteReward(userId: string) {
  const prisma = db();
  const me = await prisma.user.findUnique({ where: { id: userId } });
  if (!me?.invitedBy || me.invitedBy === me.id) return;
  const already = await prisma.footprintLog.findFirst({ where: { userId, reason: { startsWith: "친구 초대" } } });
  if (already) return;
  const inviter = await prisma.user.findUnique({ where: { id: me.invitedBy } });
  if (!inviter) return;
  const expiresAt = new Date(Date.now() + FREE_FOOTPRINT_DAYS * 86400000);
  await prisma.$transaction([
    prisma.user.update({ where: { id: me.id }, data: { freeFootprints: { increment: INVITE_REWARD } } }),
    prisma.footprintLog.create({
      data: { userId: me.id, amount: INVITE_REWARD, type: "free", reason: `친구 초대 (${inviter.nickname ?? "친구"}님 링크로 가입)`, expiresAt },
    }),
    prisma.user.update({ where: { id: inviter.id }, data: { freeFootprints: { increment: INVITE_REWARD } } }),
    prisma.footprintLog.create({
      data: { userId: inviter.id, amount: INVITE_REWARD, type: "free", reason: `친구 초대 (${me.nickname}님 가입)`, expiresAt },
    }),
  ]);
}
