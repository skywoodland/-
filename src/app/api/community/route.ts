import { after, NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { auth } from "@/auth";
import { db } from "@/lib/server/db";
import { feedInclude, toFeed } from "@/lib/server/community";
import { ensureOfficialCourses } from "@/lib/server/officialCourses";
import { dbErrorText, jsonError, missingAuthEnv } from "@/lib/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const PAGE = 20;

async function viewerId() {
  if (missingAuthEnv().length) return null;
  try {
    return (await auth())?.user?.id ?? null;
  } catch {
    return null;
  }
}

/** 커뮤니티 피드 (로그인 없이 볼 수 있어요): ?region=&sort=popular|latest&verified=1&cursor= */
export async function GET(req: Request) {
  if (!process.env.DATABASE_URL) return jsonError(500, "서버에 DATABASE_URL이 설정되지 않았어요", "MISSING_KEYS");
  const q = new URL(req.url).searchParams;
  const region = q.get("region")?.trim();
  const sort = q.get("sort") === "latest" ? "latest" : "popular";
  const skip = Math.max(0, Number(q.get("cursor")) || 0);
  const where: Prisma.CourseWhereInput = {
    isPublic: true,
    ...(region ? { region: { contains: region } } : {}),
    ...(q.get("verified") === "1" ? { isVerified: true } : {}),
  };
  // 운영팀 코스(맘대로 에디터)를 정의와 맞춰 둬요 (응답 뒤, 서버마다 6시간에 한 번)
  after(() => ensureOfficialCourses());
  try {
    const prisma = db();
    const [rows, regionRows, me] = await Promise.all([
      prisma.course.findMany({
        where,
        include: feedInclude,
        orderBy:
          sort === "latest"
            ? [{ publishedAt: "desc" }]
            : [{ likesCount: "desc" }, { savesCount: "desc" }, { publishedAt: "desc" }],
        skip,
        take: PAGE + 1,
      }),
      prisma.course.groupBy({ by: ["region"], where: { isPublic: true }, _count: { _all: true }, orderBy: { _count: { region: "desc" } }, take: 15 }),
      viewerId(),
    ]);
    const page = rows.slice(0, PAGE);
    const liked = me
      ? new Set((await prisma.like.findMany({ where: { userId: me, courseId: { in: page.map((r) => r.id) } }, select: { courseId: true } })).map((l) => l.courseId))
      : new Set<string>();
    return NextResponse.json({
      courses: page.map((r) => toFeed(r, liked.has(r.id))),
      nextCursor: rows.length > PAGE ? skip + PAGE : null,
      regions: regionRows.map((r) => r.region),
    });
  } catch (e) {
    console.error("[community]", e);
    return jsonError(500, dbErrorText(e), "DB_ERROR");
  }
}
