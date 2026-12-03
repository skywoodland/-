/**
 * 추천할 식당·카페 찾기 (로그인 필요). 술집·그 밖의 장소는 빼요
 * GET /api/office/place-search?q=국밥&x=&y= → { places: PlaceSuggestion[], nearby }
 * 기준 좌표(내 직장)가 있으면 그 근처 5km 안 정확도 순, 없거나 결과가 없으면 전국
 */
import { NextResponse } from "next/server";
import { officeCategoryOf, officeKindOf, type OfficeCategory, type OfficeKind } from "@/lib/office";
import { keyword, type KakaoPlace } from "@/lib/server/kakao";
import { parseCenter } from "@/lib/server/office";
import { shortCategory } from "@/lib/server/toPlace";
import { jsonError, withUser } from "@/lib/server/session";
import type { PlaceSuggestion } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const toSuggestion = (p: KakaoPlace): PlaceSuggestion & { kind: OfficeKind; officeCategory: OfficeCategory } => {
  const kind = officeKindOf(p.groupCode, p.categoryName) ?? "restaurant";
  return {
    id: p.id,
    name: p.name,
    category: shortCategory(p.categoryName, p.name),
    address: p.address,
    distance: p.distance,
    x: p.x,
    y: p.y,
    kind,
    officeCategory: officeCategoryOf(kind, p.categoryName),
  };
};

export const GET = withUser<unknown>(async (_user, _ctx, req) => {
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key) return jsonError(500, "KAKAO_REST_API_KEY가 설정되지 않았어요", "MISSING_KEYS");
  const q = new URL(req.url).searchParams;
  const text = (q.get("q") ?? "").trim().slice(0, 40);
  if (!text) return NextResponse.json({ places: [], nearby: false });
  const center = parseCenter(q);
  const eatable = (list: KakaoPlace[]) => list.filter((p) => officeKindOf(p.groupCode, p.categoryName));
  try {
    if (center) {
      const near = eatable(await keyword(key, text, { size: 15, ...center, radius: 5000, sort: "accuracy" }));
      if (near.length) return NextResponse.json({ places: near.map(toSuggestion), nearby: true });
    }
    const all = eatable(await keyword(key, text, { size: 15 }));
    return NextResponse.json({ places: all.map(toSuggestion), nearby: false });
  } catch {
    return jsonError(502, "가게를 찾지 못했어요. 잠시 뒤 다시 시도해 주세요");
  }
});
