/**
 * Auth.js (NextAuth v5) — 카카오·네이버 소셜 로그인만 사용합니다.
 * 세션은 JWT 쿠키로 두고, 회원 정보는 Prisma User 테이블에 직접 저장합니다.
 */
import NextAuth from "next-auth";
import type { OAuthConfig } from "next-auth/providers";
import Kakao from "next-auth/providers/kakao";
import Naver from "next-auth/providers/naver";
import { upsertSocialUser } from "@/lib/server/users";

/** 테스트용: 가짜 OAuth 서버로 돌릴 때만 주소를 바꿉니다 (배포 환경에서는 쓰지 않아요) */
function withTestBase<P>(p: OAuthConfig<P>, base: string | undefined): OAuthConfig<P> {
  if (!base) return p;
  return {
    ...p,
    authorization: { url: `${base}/${p.id}/authorize`, params: { scope: "" } },
    token: `${base}/${p.id}/token`,
    userinfo: `${base}/${p.id}/me`,
  };
}

const testBase = process.env.VERCEL ? undefined : process.env.AUTH_TEST_OAUTH_BASE;

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 30 },
  providers: [
    withTestBase(Kakao({ clientId: process.env.AUTH_KAKAO_ID, clientSecret: process.env.AUTH_KAKAO_SECRET }), testBase),
    // 네이버 토큰 API는 client_id/secret을 본문 파라미터로 받아요 (Basic 인증 X)
    withTestBase(
      { ...Naver({ clientId: process.env.AUTH_NAVER_ID, clientSecret: process.env.AUTH_NAVER_SECRET }), client: { token_endpoint_auth_method: "client_secret_post" } },
      testBase,
    ),
  ],
  pages: { error: "/auth-error" },
  callbacks: {
    async jwt({ token, account, user }) {
      // 로그인하는 순간에만 account가 있어요 → DB에 회원을 만들거나 찾습니다
      if (account) {
        const u = await upsertSocialUser({
          provider: account.provider,
          providerAccountId: account.providerAccountId,
          email: user?.email ?? null,
          image: user?.image ?? null,
        });
        token.uid = u.id;
      }
      return token;
    },
    session({ session, token }) {
      if (token.uid) session.user.id = token.uid as string;
      return session;
    },
  },
});
