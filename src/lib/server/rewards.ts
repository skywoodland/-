/**
 * 발자국 보상. 같은 보상은 dedupeKey(유니크)로 한 번만 지급되고, 지급과 잔액 증가는 한 트랜잭션에서 처리해요.
 */
import type { Prisma } from "@/generated/prisma/client";
import { db } from "./db";

export const FREE_FOOTPRINT_DAYS = 60;
export const VERIFY_REWARD = 3;
export const INVITE_REWARD = 5;

type Tx = Prisma.TransactionClient;

/** 한국 시간 기준 날짜 (예: 2026-11-30) — 인증 보상 1일 1회 판단용 */
export function kstDate(d = new Date()) {
  return new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
}

/** 무료 발자국 지급. 이미 받은 보상(dedupeKey 중복)이면 0을 돌려줘요 */
export async function grantFree(tx: Tx, a: { userId: string; amount: number; reason: string; dedupeKey: string }) {
  const expiresAt = new Date(Date.now() + FREE_FOOTPRINT_DAYS * 86400_000);
  // ON CONFLICT DO NOTHING → 트랜잭션을 깨지 않고 중복만 건너뜀
  const { count } = await tx.footprintLog.createMany({
    data: [{ userId: a.userId, amount: a.amount, type: "free", reason: a.reason, expiresAt, dedupeKey: a.dedupeKey }],
    skipDuplicates: true,
  });
  if (!count) return 0;
  await tx.user.update({ where: { id: a.userId }, data: { freeFootprints: { increment: a.amount } } });
  return a.amount;
}

/** 코스 인증 보상: 하루(한국 시간) 한 번, 3개 */
export function grantVerifyReward(tx: Tx, userId: string, courseTitle: string) {
  return grantFree(tx, {
    userId,
    amount: VERIFY_REWARD,
    reason: `코스 인증 (${courseTitle.slice(0, 20)})`,
    dedupeKey: `verify:${userId}:${kstDate()}`,
  });
}

/**
 * 친구 초대 보상: 초대받아 가입한 친구가 첫 AI 코스를 만들면 친구·초대한 사람 각각 5개 (1단계만, 한 번만)
 * @returns 친구(나)가 받은 개수
 */
export async function grantInviteReward(tx: Tx, userId: string) {
  const me = await tx.user.findUnique({ where: { id: userId } });
  if (!me?.invitedBy || me.invitedBy === me.id) return 0;
  const inviter = await tx.user.findUnique({ where: { id: me.invitedBy } });
  if (!inviter) return 0;
  const got = await grantFree(tx, {
    userId: me.id,
    amount: INVITE_REWARD,
    reason: `친구 초대 보상 (${inviter.nickname ?? "친구"}님 초대로 가입 후 첫 코스)`,
    dedupeKey: `invite:${me.id}:invitee`,
  });
  await grantFree(tx, {
    userId: inviter.id,
    amount: INVITE_REWARD,
    reason: `친구 초대 보상 (${me.nickname ?? "친구"}님이 첫 코스를 만들었어요)`,
    dedupeKey: `invite:${me.id}:inviter`,
  });
  return got;
}

/** 지금 쓸 수 있는 발자국 = 유효기간이 남은 무료 발자국 + 사용 내역(음수) */
export async function footprintBalance(userId: string) {
  const now = new Date();
  const [free, used] = await Promise.all([
    db().footprintLog.aggregate({ where: { userId, type: "free", amount: { gt: 0 }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, _sum: { amount: true } }),
    db().footprintLog.aggregate({ where: { userId, amount: { lt: 0 } }, _sum: { amount: true } }),
  ]);
  return Math.max(0, (free._sum.amount ?? 0) + (used._sum.amount ?? 0));
}
