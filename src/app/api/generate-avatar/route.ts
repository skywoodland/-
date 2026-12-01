import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { AVATAR_PER_DAY, AVATAR_PER_PROFILE, AvatarError, avatarEnabled, generateAvatarImage } from "@/lib/server/avatar";
import { planCrew } from "@/lib/server/avatarCrew";
import { missingS3Env, putObject } from "@/lib/server/s3";
import { jsonError, withUser } from "@/lib/server/session";
import { readJson } from "@/lib/server/validate";
import { cleanTaste } from "@/lib/taste";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const validKey = (k: unknown): k is string => typeof k === "string" && /^[\w-]{6,40}$/.test(k);
const dayAgo = () => new Date(Date.now() - 24 * 3600 * 1000);

async function usage(userId: string, avatarKey: string) {
  const prisma = db();
  const [used, today] = await Promise.all([
    prisma.avatarGeneration.count({ where: { userId, avatarKey } }),
    prisma.avatarGeneration.count({ where: { userId, createdAt: { gte: dayAgo() } } }),
  ]);
  return { used, today };
}

function tableMissing(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return /AvatarGeneration|does not exist|P2021/.test(msg);
}
const TABLE_HINT = "AI 아바타 기록 표가 아직 DB에 없어요. Supabase SQL Editor에서 prisma/supabase-upgrade-6.sql을 실행해 주세요";

/** GET /api/generate-avatar?key=… → 이 프로필의 남은 횟수, 사용 가능 여부 */
export const GET = withUser(async (user, _ctx, req) => {
  const key = new URL(req.url).searchParams.get("key");
  if (!validKey(key)) return jsonError(400, "요청 형식이 올바르지 않아요");
  if (!avatarEnabled()) return NextResponse.json({ enabled: false, used: 0, limit: AVATAR_PER_PROFILE });
  try {
    const { used } = await usage(user.id, key);
    return NextResponse.json({ enabled: true, used, limit: AVATAR_PER_PROFILE });
  } catch (e) {
    if (tableMissing(e)) return NextResponse.json({ enabled: false, used: 0, limit: AVATAR_PER_PROFILE, reason: TABLE_HINT });
    throw e;
  }
});

/**
 * POST /api/generate-avatar { avatarKey, taste, excludeAnimals }
 * → { url } (S3에 저장됨) 또는 { dataUrl } (S3 설정 전: 임시 미리보기용) + { animal, title }
 * excludeAnimals: 이 프로필에서 이미 만든 동물 → 빼고 골라서 다시 만들면 무조건 다른 동물
 */
export const POST = withUser(async (user, _ctx, req) => {
  if (!avatarEnabled()) {
    return jsonError(500, "AI 아바타는 아직 준비 중이에요 (서버에 GEMINI_API_KEY나 OPENAI_API_KEY가 설정되지 않았어요)", "MISSING_KEYS");
  }
  const b = await readJson(req, 16 * 1024);
  if (!b || !validKey(b.avatarKey)) return jsonError(400, "요청 형식이 올바르지 않아요");
  const avatarKey = b.avatarKey;
  const prisma = db();

  // 비용 방어: 프로필당 2회 + 하루 횟수. 먼저 한 칸 '예약'하고, 실패하면 돌려놔요.
  let job: { id: string };
  try {
    const { used, today } = await usage(user.id, avatarKey);
    if (used >= AVATAR_PER_PROFILE) return jsonError(429, `AI 아바타는 프로필마다 ${AVATAR_PER_PROFILE}번까지 만들 수 있어요`, "LIMIT");
    if (today >= AVATAR_PER_DAY) return jsonError(429, "오늘은 AI 아바타를 충분히 만들었어요. 내일 다시 시도해 주세요", "LIMIT");
    job = await prisma.avatarGeneration.create({ data: { userId: user.id, avatarKey }, select: { id: true } });
  } catch (e) {
    if (tableMissing(e)) return jsonError(500, TABLE_HINT, "DB_ERROR");
    throw e;
  }

  try {
    const exclude = Array.isArray(b.excludeAnimals) ? b.excludeAnimals.filter((x): x is string => typeof x === "string").slice(0, 10) : [];
    const plan = planCrew(cleanTaste(b.taste), exclude);
    const img = await generateAvatarImage(plan.prompt);
    const meta = { animal: plan.animal, title: plan.title };
    const used = (await usage(user.id, avatarKey)).used;
    const ext = img.contentType.includes("webp") ? "webp" : img.contentType.includes("jpeg") ? "jpg" : "png";
    if (!missingS3Env().length) {
      try {
        const url = await putObject(`uploads/${user.id}/avatars/ai-${Date.now()}.${ext}`, img.bytes, img.contentType);
        return NextResponse.json({ url, ...meta, used, limit: AVATAR_PER_PROFILE });
      } catch (e) {
        console.error("[generate-avatar] S3 저장 실패 → 임시 미리보기로 돌려줘요", e);
      }
    }
    const dataUrl = `data:${img.contentType};base64,${Buffer.from(img.bytes).toString("base64")}`;
    return NextResponse.json({ dataUrl, ...meta, used, limit: AVATAR_PER_PROFILE });
  } catch (e) {
    await prisma.avatarGeneration.delete({ where: { id: job.id } }).catch(() => {});
    if (e instanceof AvatarError) return jsonError(e.status, e.message, "AI_ERROR");
    console.error("[generate-avatar]", e);
    return jsonError(500, "AI 아바타를 만드는 중 오류가 났어요");
  }
});
