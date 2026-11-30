import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "./db";

/** 서버 설정 점검: 빠진 환경변수 이름 목록 */
export function missingAuthEnv(): string[] {
  const miss: string[] = [];
  if (!process.env.DATABASE_URL) miss.push("DATABASE_URL");
  if (!process.env.AUTH_SECRET) miss.push("AUTH_SECRET");
  const kakao = !!(process.env.AUTH_KAKAO_ID && process.env.AUTH_KAKAO_SECRET);
  const naver = !!(process.env.AUTH_NAVER_ID && process.env.AUTH_NAVER_SECRET);
  if (!kakao && !naver) miss.push("AUTH_KAKAO_ID·AUTH_KAKAO_SECRET (또는 AUTH_NAVER_ID·AUTH_NAVER_SECRET)");
  return miss;
}

export function configuredProviders(): ("kakao" | "naver")[] {
  const out: ("kakao" | "naver")[] = [];
  if (process.env.AUTH_KAKAO_ID && process.env.AUTH_KAKAO_SECRET) out.push("kakao");
  if (process.env.AUTH_NAVER_ID && process.env.AUTH_NAVER_SECRET) out.push("naver");
  return out;
}

export function jsonError(status: number, error: string, code?: string) {
  return NextResponse.json({ error, code }, { status });
}

/** 로그인한 회원 (없으면 null). DB에서 지워진 회원이면 null */
export async function currentUser() {
  if (missingAuthEnv().length) return null;
  const s = await auth();
  const id = s?.user?.id;
  if (!id) return null;
  return db().user.findUnique({ where: { id } });
}

type Handler<C> = (user: NonNullable<Awaited<ReturnType<typeof currentUser>>>, ctx: C, req: Request) => Promise<Response>;

/** 로그인 필수 API 감싸기 + DB 오류를 알아볼 수 있는 메시지로 */
export function withUser<C>(fn: Handler<C>) {
  return async (req: Request, ctx: C) => {
    const miss = missingAuthEnv();
    if (miss.length) return jsonError(500, `서버에 ${miss.join(", ")}이(가) 설정되지 않았어요`, "MISSING_KEYS");
    try {
      const user = await currentUser();
      if (!user) return jsonError(401, "로그인이 필요해요", "UNAUTHORIZED");
      return await fn(user, ctx, req);
    } catch (e) {
      console.error("[api]", e);
      return jsonError(500, dbErrorText(e), "DB_ERROR");
    }
  };
}

export function dbErrorText(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  if (/ECONNREFUSED|ETIMEDOUT|ENOTFOUND|timeout|Can't reach/i.test(msg))
    return "DB에 연결하지 못했어요. DATABASE_URL(Supabase Transaction pooler 주소)을 확인해 주세요";
  if (/password authentication failed/i.test(msg)) return "DB 비밀번호가 맞지 않아요. DATABASE_URL을 확인해 주세요";
  if (/does not exist/i.test(msg)) return "DB에 테이블이 없어요. npx prisma db push를 먼저 실행해 주세요";
  return `DB 오류: ${msg.slice(0, 200)}`;
}
