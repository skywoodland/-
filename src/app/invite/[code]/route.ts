import { NextResponse } from "next/server";
import { INVITE_COOKIE } from "@/lib/server/users";

/** 초대 링크: 초대 코드를 7일 동안 기억해 두고 커뮤니티로 보내요. 이 브라우저로 가입하면 초대한 사람이 기록돼요 */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const res = NextResponse.redirect(new URL("/community", req.url));
  if (/^[A-Z0-9]{4,12}$/.test(code)) {
    res.cookies.set(INVITE_COOKIE, code, { maxAge: 7 * 86400, httpOnly: true, sameSite: "lax", path: "/" });
  }
  return res;
}
