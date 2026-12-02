import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/server/db";
import { AvatarError, avatarEnabled, generateAvatarImage } from "@/lib/server/avatar";
import { animalEnglish } from "@/lib/server/avatarCrew";
import { buildRouteArtPrompt, loadStyleReference } from "@/lib/server/routeArt";
import { missingS3Env, putObject } from "@/lib/server/s3";
import { jsonError, missingAuthEnv, withUser } from "@/lib/server/session";
import { readJson } from "@/lib/server/validate";
import { ROUTE_ART_PER_COURSE, isRouteArtStyle, type RouteArt, type RouteArtState, type RouteArtStyle } from "@/lib/routeArt";
import { groupSize, readStoredTaste } from "@/lib/taste";
import type { EditorStop } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

/** 한 사람이 24시간 동안 만들 수 있는 그림 지도 수 (AI 그림 비용 방어) */
const PER_DAY = Number(process.env.ROUTE_ART_DAILY_LIMIT) || 6;
const TABLE_HINT = "그림 지도 기록 표가 아직 DB에 없어요. Supabase SQL Editor에서 prisma/supabase-upgrade-7.sql을 실행해 주세요";

function tableMissing(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return /RouteArt|does not exist|P2021/.test(msg);
}

const toArt = (r: { id: string; style: string; imageUrl: string | null; createdAt: Date }): RouteArt => ({
  id: r.id,
  style: (isRouteArtStyle(r.style) ? r.style : "vintage") as RouteArtStyle,
  url: r.imageUrl ?? undefined,
  createdAt: r.createdAt.toISOString(),
});

/** GET: 이 코스의 그림 지도 (게시된 코스는 누구나, 비공개는 작성자만) */
export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  let me: string | null = null;
  if (!missingAuthEnv().length) me = (await auth().catch(() => null))?.user?.id ?? null;
  const prisma = db();
  const course = await prisma.course.findUnique({ where: { id }, select: { userId: true, isPublic: true, isVerified: true } });
  if (!course || (!course.isPublic && course.userId !== me)) return jsonError(404, "코스를 찾을 수 없어요");
  const isMine = course.userId === me;
  const base = { isMine, verified: course.isVerified, limit: ROUTE_ART_PER_COURSE };
  try {
    const rows = await prisma.routeArt.findMany({ where: { courseId: id }, orderBy: { createdAt: "desc" }, take: 10 });
    const state: RouteArtState = {
      ...base,
      enabled: avatarEnabled(),
      reason: avatarEnabled() ? undefined : "그림 지도는 준비 중이에요 (서버에 GEMINI_API_KEY나 OPENAI_API_KEY가 없어요)",
      used: rows.length,
      arts: rows.filter((r) => r.imageUrl).map(toArt),
    };
    return NextResponse.json(state);
  } catch (e) {
    if (tableMissing(e)) return NextResponse.json({ ...base, enabled: false, reason: TABLE_HINT, used: 0, arts: [] } satisfies RouteArtState);
    throw e;
  }
}

/**
 * POST { style } → 모든 장소를 인증한 내 코스를 고른 스타일로 그린 그림 지도
 * 응답: { art, used, limit } (S3 설정 전이면 art.url 대신 dataUrl로 미리보기만)
 */
export const POST = withUser<Ctx>(async (user, { params }, req) => {
  const { id } = await params;
  if (!avatarEnabled()) {
    return jsonError(500, "그림 지도는 아직 준비 중이에요 (서버에 GEMINI_API_KEY나 OPENAI_API_KEY가 설정되지 않았어요)", "MISSING_KEYS");
  }
  const b = await readJson(req, 4 * 1024);
  if (!b || !isRouteArtStyle(b.style)) return jsonError(400, "그림 스타일을 골라 주세요");
  const style = b.style;
  const prisma = db();

  const course = await prisma.course.findFirst({ where: { id, userId: user.id }, include: { profile: { select: { tasteCards: true } } } });
  if (!course) return jsonError(404, "코스를 찾을 수 없어요");
  if (!course.isVerified) return jsonError(400, "모든 장소를 사진으로 인증한 코스만 그림 지도를 만들 수 있어요", "NOT_VERIFIED");
  const stops = (Array.isArray(course.spots) ? course.spots : []) as unknown as EditorStop[];
  if (!stops.length) return jsonError(400, "코스에 장소가 없어요");

  // 비용 방어: 코스당 3회 + 하루 횟수. 먼저 한 칸 '예약'하고, 실패하면 돌려놔요.
  let job: { id: string };
  try {
    const [used, today] = await Promise.all([
      prisma.routeArt.count({ where: { courseId: id } }),
      prisma.routeArt.count({ where: { userId: user.id, createdAt: { gte: new Date(Date.now() - 24 * 3600 * 1000) } } }),
    ]);
    if (used >= ROUTE_ART_PER_COURSE) return jsonError(429, `그림 지도는 코스마다 ${ROUTE_ART_PER_COURSE}번까지 만들 수 있어요`, "LIMIT");
    if (today >= PER_DAY) return jsonError(429, "오늘은 그림 지도를 충분히 만들었어요. 내일 다시 시도해 주세요", "LIMIT");
    job = await prisma.routeArt.create({ data: { courseId: id, userId: user.id, style }, select: { id: true } });
  } catch (e) {
    if (tableMissing(e)) return jsonError(500, TABLE_HINT, "DB_ERROR");
    throw e;
  }

  try {
    // 클레이 스타일의 동물 친구: 이 코스 프로필의 AI 아바타 동물 + 함께 간 인원수
    const st = course.profile ? readStoredTaste(course.profile.tasteCards) : null;
    const prompt = buildRouteArtPrompt(style, stops, {
      friendAnimal: animalEnglish(st?.avatar?.animal),
      groupSize: st ? groupSize(st.taste) : 2,
    });
    const reference = await loadStyleReference(style, new URL(req.url).origin);
    const img = await generateAvatarImage(prompt, { aspect: "4:5", reference, label: "그림 지도" });
    const used = await prisma.routeArt.count({ where: { courseId: id } });
    const ext = img.contentType.includes("webp") ? "webp" : img.contentType.includes("jpeg") ? "jpg" : "png";

    if (!missingS3Env().length) {
      try {
        const url = await putObject(`uploads/${user.id}/route-art/${id}-${Date.now()}.${ext}`, img.bytes, img.contentType);
        const row = await prisma.routeArt.update({ where: { id: job.id }, data: { imageUrl: url } });
        return NextResponse.json({ art: toArt(row), used, limit: ROUTE_ART_PER_COURSE });
      } catch (e) {
        console.error("[route-art] S3 저장 실패 → 임시 미리보기로 돌려줘요", e);
      }
    }
    // S3 설정 전: 저장하지 않고 이번 한 번 미리보기만 (횟수는 차감)
    const dataUrl = `data:${img.contentType};base64,${Buffer.from(img.bytes).toString("base64")}`;
    return NextResponse.json({ art: { id: job.id, style, createdAt: new Date().toISOString() }, dataUrl, used, limit: ROUTE_ART_PER_COURSE });
  } catch (e) {
    await prisma.routeArt.delete({ where: { id: job.id } }).catch(() => {});
    if (e instanceof AvatarError) return jsonError(e.status, e.message, "AI_ERROR");
    console.error("[route-art]", e);
    return jsonError(500, "그림 지도를 만드는 중 오류가 났어요");
  }
});
