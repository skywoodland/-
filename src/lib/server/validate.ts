import { PROFILE_EMOJIS } from "@/lib/mock";
import { cleanTaste, type StoredTaste } from "@/lib/taste";
import { isOwnUploadUrl } from "./s3";
import { ALT_COUNT, SEEN_MAX, type EditorStop } from "@/lib/types";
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

/** 장소 하나에 담아 둘 수 있는 후보 수 (지금 장소 + 예비안 + 직접 찾은 곳 여유) */
const MAX_OPTIONS = 1 + ALT_COUNT + 6;

/**
 * 코스 장소 목록 점검 → 저장할 값 (형식이 깨진 데이터가 DB에 들어가지 않게).
 * 구조가 아예 깨진 경우(장소가 없거나 이름·id가 없는 장소)만 거절하고,
 * 시간·여유 시간·후보 수·메모처럼 범위를 벗어난 값은 바로잡아서 받아요.
 * (예전에는 머무는 시간 10~600분, 후보 7개를 넘기면 '코스 장소 데이터가 올바르지 않아요'로 저장이 실패했어요)
 */
export function cleanStops(v: unknown): EditorStop[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > 12) return null;
  const out: EditorStop[] = [];
  for (const raw of v) {
    if (!raw || typeof raw !== "object") return null;
    const s = { ...(raw as Record<string, unknown>) } as Record<string, unknown> & Partial<EditorStop>;
    if (typeof s.key !== "string" || !s.key) return null;
    if (!Array.isArray(s.options)) return null;
    const opts = (s.options as unknown[]).filter(
      (o): o is EditorStop["options"][number] =>
        !!o && typeof o === "object" && typeof (o as { id?: unknown }).id === "string" && typeof (o as { name?: unknown }).name === "string",
    );
    if (!opts.length) return null;
    let sel = Number.isInteger(s.selected) ? (s.selected as number) : 0;
    if (sel < 0 || sel >= opts.length) sel = 0;
    // 후보가 너무 많으면 지금 장소는 남기고 뒤쪽 예비안을 덜어 내요
    let options = opts;
    if (options.length > MAX_OPTIONS) {
      const cur = options[sel];
      options = [cur, ...options.filter((_, k) => k !== sel)].slice(0, MAX_OPTIONS);
      sel = 0;
    }
    const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
    const duration = Math.round(Math.min(900, Math.max(5, num(s.duration) ?? 60)));
    const gap = num(s.gapBefore);
    const stop: EditorStop = {
      ...(s as unknown as EditorStop),
      options,
      selected: sel,
      duration,
      gapBefore: gap && gap > 0 ? Math.round(Math.min(720, gap)) : undefined,
    };
    // 내 메모·비용·구간 이동 수단·고정·이미 본 후보
    stop.note = typeof s.note === "string" && s.note ? s.note.slice(0, 200) : undefined;
    const cost = num(s.cost);
    stop.cost = cost !== undefined && cost >= 0 ? Math.min(10_000_000, Math.round(cost)) : undefined;
    const mm = s.moveMode as { mode?: unknown; toId?: unknown } | undefined;
    stop.moveMode =
      mm && typeof mm === "object" && MOVE_MODES.some((m) => m.id === mm.mode) && typeof mm.toId === "string"
        ? (mm as EditorStop["moveMode"])
        : undefined;
    stop.locked = s.locked === true ? true : undefined;
    stop.seenIds = Array.isArray(s.seenIds)
      ? [...new Set((s.seenIds as unknown[]).filter((x): x is string => typeof x === "string" && x.length <= 60))].slice(-SEEN_MAX)
      : undefined;
    if (!stop.seenIds?.length) delete stop.seenIds;
    for (const k of ["gapBefore", "note", "cost", "moveMode", "locked"] as const) if (stop[k] === undefined) delete stop[k];
    out.push(stop);
  }
  return out;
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
