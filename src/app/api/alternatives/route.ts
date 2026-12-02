import { NextResponse } from "next/server";
import { DAYS } from "@/lib/mock";
import type { AlternativesRequest, AlternativesResponse } from "@/lib/types";
import { readStoredTaste } from "@/lib/taste";
import { db } from "@/lib/server/db";
import { findAlternatives } from "@/lib/server/alternatives";
import { jsonError, withUser } from "@/lib/server/session";
import { readJson } from "@/lib/server/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const KINDS = new Set(["food", "cafe", "play"]);
const SLOTS = new Set(["MEAL", "CAFE", "ACTIVITY", "BAR"]);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function validate(b: Record<string, unknown>): AlternativesRequest | string {
  const day = str(b.day, 1);
  if (!DAYS.includes(day)) return "요일이 올바르지 않아요";
  if (!Array.isArray(b.stops) || !b.stops.length || b.stops.length > 12) return "장소 목록이 올바르지 않아요";
  const stops: AlternativesRequest["stops"] = [];
  for (const raw of b.stops as Record<string, unknown>[]) {
    const p = (raw?.place ?? {}) as Record<string, unknown>;
    const key = str(raw?.key, 60);
    const category = str(p.category, 40);
    const x = num(p.x);
    const y = num(p.y);
    if (!key || !category || x === undefined || y === undefined) return "장소 정보가 올바르지 않아요";
    stops.push({
      key,
      place: {
        id: str(p.id, 60),
        name: str(p.name, 80),
        category,
        kind: KINDS.has(p.kind as string) ? (p.kind as "food" | "cafe" | "play") : undefined,
        slotType: SLOTS.has(p.slotType as string) ? (p.slotType as "MEAL" | "CAFE" | "ACTIVITY" | "BAR") : undefined,
        x,
        y,
      },
      start: num(raw.start) ?? 600,
      end: num(raw.end) ?? 660,
    });
  }
  const excludeIds = Array.isArray(b.excludeIds) ? b.excludeIds.map((v) => str(v, 60)).filter(Boolean).slice(0, 400) : [];
  return { day, stops, excludeIds, profileId: str(b.profileId, 40) || undefined };
}

/** 예비안 B~E 찾기: 코스를 먼저 보여 준 뒤 화면이 백그라운드로 불러요 */
export const POST = withUser<unknown>(async (user, _ctx, request) => {
  const b = await readJson(request, 64 * 1024);
  if (!b) return jsonError(400, "요청 형식이 올바르지 않아요");
  const req = validate(b);
  if (typeof req === "string") return jsonError(400, req);

  // 제외 음식·반려동물·이동 수단은 DB에 저장된 내 프로필 기준
  let taste;
  if (req.profileId) {
    const profile = await db().profile.findFirst({ where: { id: req.profileId, userId: user.id } });
    if (profile) taste = readStoredTaste(profile.tasteCards).taste;
  }

  const t0 = Date.now();
  try {
    const alternatives = await findAlternatives(req, taste);
    console.info(`[alternatives] ${req.stops.length}곳 ${Date.now() - t0}ms`);
    const res: AlternativesResponse = { alternatives };
    return NextResponse.json(res);
  } catch (e) {
    console.error("[alternatives]", e);
    return jsonError(502, `예비안을 찾지 못했어요: ${e instanceof Error ? e.message : String(e)}`);
  }
});
