/**
 * 동네 찾기 (직장인 점심을 어디 근처로 볼지). 로그인 없이 구경하는 사람도 써요
 * GET /api/office/areas?q=판교역 → { areas: [{ name, address, x, y }] }
 * 결과는 서버 메모리에 잠깐 기억해요 (같은 검색어를 카카오에 다시 묻지 않게)
 */
import { NextResponse } from "next/server";
import { cleanRegionName } from "@/lib/regions";
import { keyword } from "@/lib/server/kakao";
import { jsonError } from "@/lib/server/session";

export const runtime = "nodejs";

type Area = { name: string; address: string; x: number; y: number };
const memo = new Map<string, Area[]>();

export async function GET(req: Request) {
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key) return jsonError(500, "KAKAO_REST_API_KEY가 설정되지 않았어요", "MISSING_KEYS");
  const q = (new URL(req.url).searchParams.get("q") ?? "").replace(/\s+/g, " ").trim().slice(0, 30);
  if (q.length < 1) return NextResponse.json({ areas: [] });
  if (memo.has(q)) return NextResponse.json({ areas: memo.get(q) });
  try {
    const found = await keyword(key, q, { size: 8 });
    const seen = new Set<string>();
    const areas: Area[] = [];
    for (const p of found) {
      const name = cleanRegionName(p.name);
      if (seen.has(name)) continue;
      seen.add(name);
      areas.push({ name, address: p.address, x: p.x, y: p.y });
    }
    if (memo.size > 1000) memo.clear();
    memo.set(q, areas);
    return NextResponse.json({ areas }, { headers: { "Cache-Control": "public, s-maxage=3600" } });
  } catch {
    return jsonError(502, "동네를 찾지 못했어요. 잠시 뒤 다시 시도해 주세요");
  }
}
