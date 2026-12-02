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

/** 공유 링크에 쓸 사이트 주소 (배포 주소를 정해 두면 그 주소, 아니면 요청이 들어온 주소) */
export function siteOrigin(req: Request) {
  return (process.env.NEXT_PUBLIC_SITE_URL || process.env.AUTH_URL || new URL(req.url).origin).replace(/\/+$/, "");
}
