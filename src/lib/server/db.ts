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
  return new PrismaClient({ adapter });
}

const g = globalThis as unknown as { __prisma?: PrismaClient };

/** 처음 쓸 때 연결 (DATABASE_URL이 없으면 그때 에러) */
export function db(): PrismaClient {
  if (!g.__prisma) g.__prisma = makeClient();
  return g.__prisma;
}
