/**
 * [📍 내 위치] 좌표 → 동네 이름
 * GET /api/regions/here?x=127.05&y=37.54
 * → { name: "성수역", x, y } (좌표는 100m 단위로 줄여서 돌려줘요. 서버에는 남기지 않아요)
 * 로그인한 회원만 (위치 기반 기능은 로그인 후)
 */
import { inKorea, nameOfSpot, roundCoord } from "@/lib/server/here";
import { jsonError, withUser } from "@/lib/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withUser<unknown>(async (_user, _ctx, request) => {
  if (!process.env.KAKAO_REST_API_KEY) return jsonError(500, "KAKAO_REST_API_KEY가 설정되지 않았어요", "MISSING_KEYS");
  const url = new URL(request.url);
  const x = Number(url.searchParams.get("x"));
  const y = Number(url.searchParams.get("y"));
  if (!inKorea(x, y)) return jsonError(422, "한국 안에서만 위치로 찾을 수 있어요", "OUT_OF_KOREA");
  const rx = roundCoord(x);
  const ry = roundCoord(y);
  const spot = await nameOfSpot(rx, ry);
  if (!spot) return jsonError(502, "지금 위치의 동네 이름을 찾지 못했어요. [직접 입력]으로 골라 주세요");
  return Response.json({ name: spot.name, dong: spot.dong, x: rx, y: ry });
});
