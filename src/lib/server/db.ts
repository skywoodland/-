/**
 * Prisma 클라이언트 (서버 전용). Supabase PostgreSQL에 pg 드라이버로 연결합니다 (Transaction pooler 호환: 이름 없는 prepared statement만 사용).
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

function makeClient() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL이 설정되지 않았어요");
  const url = new URL(raw);
  // Supabase·RDS 인증서는 Node 기본 인증서 목록에 없어서, sslmode=require면 암호화는 하되 인증서 검증은 건너뜁니다.
  // (pg 드라이버는 require를 verify-full처럼 다뤄서 그대로 두면 연결이 거부돼요)
  const mode = url.searchParams.get("sslmode");
  let ssl: false | { rejectUnauthorized: boolean } = false;
  if (mode && mode !== "disable") {
    url.searchParams.delete("sslmode");
    ssl = { rejectUnauthorized: mode === "verify-full" };
  }
  const adapter = new PrismaPg({
    connectionString: url.toString(),
    ssl,
    // 서버리스 함수 하나가 연결을 많이 잡지 않도록
    max: Number(process.env.DATABASE_POOL_MAX ?? 3),
  });
  // publishMeta는 8단계 DB 업그레이드 전에는 없는 칸이라 기본 조회에서 빼요 (필요한 곳에서만 select로 따로 읽고, 실패하면 기본값)
  // OfficePost.meta도 12단계 업그레이드 전에는 없는 칸이라 같은 방식이에요 (lib/server/office.ts의 readOfficeMetas)
  return new PrismaClient({ adapter, omit: { course: { publishMeta: true }, officePost: { meta: true } } });
}

/** 게시 꾸미기 읽기 (DB 업그레이드 전이면 null) */
export async function readPublishMeta(courseId: string): Promise<unknown> {
  try {
    const r = await db().course.findUnique({ where: { id: courseId }, select: { publishMeta: true } });
    return r?.publishMeta ?? null;
  } catch {
    return null;
  }
}

/** 게시 꾸미기 저장 (DB 업그레이드 전이면 false) */
export async function writePublishMeta(courseId: string, meta: object): Promise<boolean> {
  try {
    await db().course.update({ where: { id: courseId }, data: { publishMeta: meta }, select: { id: true } });
    return true;
  } catch (e) {
    console.warn("[publishMeta] 저장 실패 (supabase-upgrade-8.sql 실행 필요?)", e instanceof Error ? e.message : e);
    return false;
  }
}

type Db = ReturnType<typeof makeClient>;
const g = globalThis as unknown as { __prisma?: Db };

/** 처음 쓸 때 연결 (DATABASE_URL이 없으면 그때 에러) */
export function db(): Db {
  if (!g.__prisma) g.__prisma = makeClient();
  return g.__prisma;
}
