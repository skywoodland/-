import { PROFILE_EMOJIS } from "@/lib/mock";
import { cleanTaste, type StoredTaste } from "@/lib/taste";
import { isOwnUploadUrl } from "./s3";
import { ALT_COUNT, type EditorStop } from "@/lib/types";
import { MOVE_MODES } from "@/lib/itinerary";

/** 사진·AI 아바타를 S3 없이 임시 저장할 때 DataURL 최대 길이 (작게 줄인 JPEG 기준 넉넉히) */
const MAX_DATA_URL = 200_000;

export function validAvatarUrl(url: unknown, userId: string): url is string {
  if (isOwnUploadUrl(url, userId)) return true;
  return typeof url === "string" && url.length <= MAX_DATA_URL && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url);
}

/**
 * 프로필 저장 값 검사 → Profile 칼럼 값
 * 이름은 중복·문자 종류 제한 없이 1~30글자 (이모지도 한 글자로 셈)
 */
export function parseProfileInput(
  b: Record<string, unknown>,
  userId: string,
): { name: string; emoji: string; tasteCards: StoredTaste } | string {
  const name = String(b.name ?? "").trim();
  const emoji = String(b.emoji ?? "").trim();
  const len = [...new Intl.Segmenter("ko", { granularity: "grapheme" }).segment(name)].length;
  if (!name || len > 30) return "프로필 이름은 1~30글자로 입력해 주세요";
  if (!emoji || (emoji.length > 16 && !PROFILE_EMOJIS.includes(emoji))) return "이모지를 골라 주세요";
  const taste = cleanTaste(b.taste);
  if (!taste.companionType) return "누구와 함께하는 프로필인지 골라 주세요";

  const av = (b.avatar && typeof b.avatar === "object" ? b.avatar : {}) as Record<string, unknown>;
  let avatar: StoredTaste["avatar"];
  if (av.kind === "photo" || av.kind === "ai") {
    if (!validAvatarUrl(av.url, userId)) return "프로필 사진을 다시 올려 주세요";
    const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
    avatar = { kind: av.kind, url: av.url };
    if (av.kind === "ai") {
      avatar.title = text(av.title, 40);
      avatar.animal = text(av.animal, 20);
    }
  }
  const avatarKey = typeof b.avatarKey === "string" && /^[\w-]{6,40}$/.test(b.avatarKey) ? b.avatarKey : undefined;
  return { name, emoji, tasteCards: { v: 2, ...taste, avatar, avatarKey } };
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
      s.options.length <= 1 + ALT_COUNT + 1 &&
      Number.isInteger(s.selected) &&
      s.selected >= 0 &&
      s.selected < s.options.length &&
      typeof s.duration === "number" &&
      s.duration >= 10 &&
      s.duration <= 600 &&
      (s.gapBefore === undefined || (typeof s.gapBefore === "number" && s.gapBefore >= 0 && s.gapBefore <= 720)) &&
      // 내 메모·비용·구간 이동 수단·고정
      (s.note === undefined || (typeof s.note === "string" && s.note.length <= 200)) &&
      (s.cost === undefined || (Number.isInteger(s.cost) && s.cost >= 0 && s.cost <= 10_000_000)) &&
      (s.moveMode === undefined ||
        (typeof s.moveMode === "object" && MOVE_MODES.some((m) => m.id === s.moveMode.mode) && typeof s.moveMode.toId === "string")) &&
      (s.locked === undefined || typeof s.locked === "boolean"),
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
