/**
 * 모아보기 장소 하나 (칩 집계 전체 + 요약). 글 목록은 /api/office/posts?placeId=
 * GET /api/office/places/[id] → { place: OfficePlaceDto | null }
 * 추천이 1개뿐이어도 보여 줘요 (글에서 눌러 들어오는 길).
 */
import { after, NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { officeGuard, refreshSummaries, toPlaceDto } from "@/lib/server/office";
import { dbErrorText, jsonError } from "@/lib/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const id = (await params).id.replace(/^kakao-/, "");
  if (!/^\d{1,20}$/.test(id)) return jsonError(404, "가게를 찾을 수 없어요");
  try {
    return await officeGuard(async () => {
      const row = await db().officePlace.findUnique({ where: { id } });
      if (row) after(() => refreshSummaries([row]));
      return NextResponse.json({ place: row ? toPlaceDto(row) : null });
    });
  } catch (e) {
    return jsonError(500, dbErrorText(e), "DB_ERROR");
  }
}
