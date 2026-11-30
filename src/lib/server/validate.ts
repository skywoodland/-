import { PROFILE_EMOJIS, TASTE_CARDS } from "@/lib/mock";
import type { EditorStop } from "@/lib/types";

export function parseProfileInput(b: Record<string, unknown>): { name: string; emoji: string; tasteCards: string[] } | string {
  const name = String(b.name ?? "").trim();
  const emoji = String(b.emoji ?? "").trim();
  const cards = Array.isArray(b.tasteCardIds) ? b.tasteCardIds.map(String) : [];
  if (!name || name.length > 10) return "프로필 이름은 1~10자로 입력해 주세요";
  if (!emoji || (emoji.length > 16 && !PROFILE_EMOJIS.includes(emoji))) return "이모지를 골라 주세요";
  const valid = cards.filter((c) => TASTE_CARDS.some((t) => t.id === c));
  if (!valid.length) return "취향 카드를 하나 이상 골라 주세요";
  return { name, emoji, tasteCards: [...new Set(valid)] };
}

const DAYS = ["월", "화", "수", "목", "금", "토", "일"];

/** 코스 장소 목록 기본 점검 (형식이 깨진 데이터가 DB에 들어가지 않게) */
export function validStops(v: unknown): v is EditorStop[] {
  if (!Array.isArray(v) || v.length === 0 || v.length > 12) return false;
  return v.every(
    (s) =>
      s &&
      typeof s === "object" &&
      typeof s.key === "string" &&
      Array.isArray(s.options) &&
      s.options.length > 0 &&
      s.options.length <= 5 &&
      Number.isInteger(s.selected) &&
      s.selected >= 0 &&
      s.selected < s.options.length &&
      typeof s.duration === "number" &&
      s.duration >= 10 &&
      s.duration <= 600,
  );
}

export function validDay(d: unknown): d is string {
  return typeof d === "string" && DAYS.includes(d);
}

/** JSON 본문 크기 제한 (코스 1개는 보통 수십 KB) */
export async function readJson(req: Request, maxBytes = 512 * 1024): Promise<Record<string, unknown> | null> {
  const text = await req.text().catch(() => "");
  if (!text || text.length > maxBytes) return null;
  try {
    const j = JSON.parse(text);
    return j && typeof j === "object" ? j : null;
  } catch {
    return null;
  }
}
