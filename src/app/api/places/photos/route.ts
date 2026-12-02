/**
 * 장소 대표 사진 (카카오 협업 장소 사진 API)
 * GET /api/places/photos?ids=kakao-123,kakao-456  → { photos: { "kakao-123": "https://…" | null } }
 * 공유 링크로 들어온 비로그인 방문자도 사진을 봐야 해서 로그인 없이 열려 있어요. 한 번에 20곳까지.
 */
import { NextResponse } from "next/server";
import { photoApiEnabled, placePhotos } from "@/lib/server/placePhoto";

export const runtime = "nodejs";

const MAX_IDS = 20;

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("ids") ?? "";
  const ids = [...new Set(raw.split(",").map((s) => s.trim()))].filter((s) => /^kakao-\d{1,15}$/.test(s)).slice(0, MAX_IDS);
  if (!ids.length || !photoApiEnabled()) {
    return NextResponse.json(
      { photos: Object.fromEntries(ids.map((id) => [id, null])) },
      { headers: { "Cache-Control": "public, s-maxage=600" } },
    );
  }
  const found = await placePhotos(ids.map((id) => id.slice(6)));
  const photos = Object.fromEntries(ids.map((id) => [id, found[id.slice(6)] ?? null]));
  // 사진은 자주 바뀌지 않아서 CDN에 하루 보관
  return NextResponse.json({ photos }, { headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" } });
}
