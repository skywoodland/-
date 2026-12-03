/**
 * 내 직장 (로그인 필요)
 * GET    /api/office/workplace → { workplace: WorkplaceDto | null }
 * PUT    /api/office/workplace { placeName, companyName?, showCompany, x, y } → { workplace }
 * DELETE /api/office/workplace
 * 좌표는 100m 단위로 줄여서 저장하고, 동네 이름(가까운 역 우선)은 서버가 정해요.
 */
import { NextResponse } from "next/server";
import type { WorkplaceDto } from "@/lib/office";
import { db } from "@/lib/server/db";
import { inKorea, nameOfSpot, roundCoord } from "@/lib/server/here";
import { officeGuard } from "@/lib/server/office";
import { jsonError, withUser } from "@/lib/server/session";
import { readJson } from "@/lib/server/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const toDto = (w: { placeName: string; companyName: string; showCompany: boolean; areaName: string; lat: number; lng: number }): WorkplaceDto => ({
  placeName: w.placeName,
  companyName: w.companyName,
  showCompany: w.showCompany,
  areaName: w.areaName,
  x: w.lng,
  y: w.lat,
});

export const GET = withUser<unknown>(async (user) =>
  officeGuard(async () => {
    const w = await db().workplace.findUnique({ where: { userId: user.id } });
    return NextResponse.json({ workplace: w ? toDto(w) : null });
  }),
);

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export const PUT = withUser<unknown>(async (user, _ctx, req) =>
  officeGuard(async () => {
    const b = await readJson(req, 4096);
    if (!b) return jsonError(400, "요청이 올바르지 않아요");
    const placeName = clean(b.placeName, 40);
    const companyName = clean(b.companyName, 30) || placeName.slice(0, 30);
    const showCompany = b.showCompany === true;
    const x = Number(b.x);
    const y = Number(b.y);
    if (!placeName) return jsonError(400, "회사나 건물을 골라 주세요");
    if (!inKorea(x, y)) return jsonError(400, "한국 안의 장소만 직장으로 등록할 수 있어요");
    const rx = roundCoord(x);
    const ry = roundCoord(y);
    const spot = await nameOfSpot(rx, ry);
    const areaName = spot?.name ?? placeName.slice(0, 20);
    const data = { placeName, companyName, showCompany, areaName, lat: ry, lng: rx };
    const w = await db().workplace.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data });
    return NextResponse.json({ workplace: toDto(w) });
  }),
);

export const DELETE = withUser<unknown>(async (user) =>
  officeGuard(async () => {
    await db().workplace.deleteMany({ where: { userId: user.id } });
    return NextResponse.json({ ok: true });
  }),
);
