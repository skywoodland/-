/**
 * 개인 기록 감점 (2026-12-03): 이 사용자의 지난 코스에 들어간 카카오 장소 id를 모아요. 서버 전용.
 * 새 코스 후보에서 이 id들은 순서를 뒤로 미뤄요 (빼지는 않아서 후보가 모자라면 씀, kakao.ts avoidLast).
 */
import { db } from "./db";

/** 저장된 코스 spots(JSON)에서 실제로 고른 장소의 카카오 id ("kakao-123" → "123") */
export function placeIdsOfSpots(spots: unknown): string[] {
  if (!Array.isArray(spots)) return [];
  const ids: string[] = [];
  for (const s of spots as { key?: unknown; options?: { id?: unknown }[]; selected?: unknown }[]) {
    const opt = Array.isArray(s?.options) ? s.options[typeof s.selected === "number" ? s.selected : 0] ?? s.options[0] : undefined;
    const raw = typeof opt?.id === "string" ? opt.id : typeof s?.key === "string" ? s.key : "";
    const id = raw.replace(/^kakao-/, "");
    if (/^\d{1,20}$/.test(id)) ids.push(id);
  }
  return ids;
}

/** 최근 코스 N개(기본 20)의 장소 id. DB가 안 되면 빈 목록 (코스 생성을 막지 않아요) */
export async function pastPlaceIds(userId: string, limit = 20): Promise<Set<string>> {
  try {
    const rows = await db().course.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: { spots: true },
    });
    return new Set(rows.flatMap((r) => placeIdsOfSpots(r.spots)));
  } catch (e) {
    console.warn("[generate-course] 지난 코스 장소를 읽지 못했어요:", e instanceof Error ? e.message : e);
    return new Set();
  }
}
