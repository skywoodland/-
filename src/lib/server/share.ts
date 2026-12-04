/**
 * 코스 공유 링크 서명. 서버 전용.
 * 카카오톡으로 공유한 링크(/community/{id}?s=토큰)는 게시하지 않은 코스라도 로그인 없이 볼 수 있어요.
 * 토큰은 AUTH_SECRET으로 만든 서명이라, 코스 id만 알아서는 비공개 코스를 열 수 없어요.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

const secret = () => process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || "";

export function shareToken(courseId: string) {
  return createHmac("sha256", secret()).update(`share:${courseId}`).digest("base64url").slice(0, 22);
}

export function validShareToken(courseId: string, token: unknown): boolean {
  if (!secret() || typeof token !== "string" || token.length !== 22) return false;
  const a = Buffer.from(shareToken(courseId));
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * 공유 링크에 쓸 사이트 주소.
 * 카카오톡 링크는 카카오 콘솔 [제품 링크 관리] > 웹 도메인에 등록한 주소만 열려서, 늘 같은 대표 주소를 써요.
 * NEXT_PUBLIC_SITE_URL → AUTH_URL → Vercel 대표 도메인 → (로컬) 요청이 들어온 주소 순서.
 * 배포마다 생기는 주소(…-abc123.vercel.app)를 쓰면 콘솔 등록 주소와 달라 카톡에서 눌러도 안 열려요.
 */
export function siteOrigin(req: Request) {
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "";
  return (process.env.NEXT_PUBLIC_SITE_URL || process.env.AUTH_URL || vercel || new URL(req.url).origin).replace(/\/+$/, "");
}
