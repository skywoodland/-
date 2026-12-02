/**
 * 게시 꾸미기(Course.publishMeta) 다듬기. 서버 전용.
 * 저장할 때는 화면이 보낸 값을 검사해서(사진은 내가 올린 S3 주소만) 깨끗한 값만 남기고,
 * 읽을 때도 같은 함수로 형식이 어긋난 값을 걸러요.
 */
import { AUDIENCES, type AudienceId, type PublishMeta, type PublishStopMeta } from "@/lib/types";
import { isOwnUploadUrl } from "./s3";

export const MAX_EXTRA_PHOTOS = 4;
const AUDIENCE_IDS = new Set<string>(AUDIENCES.map((a) => a.id));
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** #, 공백을 뺀 해시태그 (한글·영문·숫자·_ 만) */
export function cleanHashtag(v: unknown) {
  return str(v, 30)
    .replace(/^#+/, "")
    .replace(/[^\p{L}\p{N}_]/gu, "")
    .slice(0, 15);
}

/**
 * @param userId 있으면 저장용 검사 (추가 사진은 이 사람이 올린 S3 사진만). 없으면 읽기용 (이미 검사한 값)
 */
export function cleanPublishMeta(raw: unknown, stopCount: number, userId?: string): PublishMeta {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: PublishMeta = {};
  const intro = str(b.intro, 300);
  if (intro) out.intro = intro;
  if (Array.isArray(b.hashtags)) {
    const tags = [...new Set(b.hashtags.map(cleanHashtag).filter(Boolean))].slice(0, 8);
    if (tags.length) out.hashtags = tags;
  }
  if (Array.isArray(b.audience)) {
    const a = [...new Set(b.audience.filter((x): x is AudienceId => typeof x === "string" && AUDIENCE_IDS.has(x)))];
    if (a.length) out.audience = a;
  }
  const show = (b.show && typeof b.show === "object" ? b.show : {}) as Record<string, unknown>;
  out.show = { times: show.times !== false, cost: show.cost === true, memo: show.memo === true };

  const stops = (b.stops && typeof b.stops === "object" ? b.stops : {}) as Record<string, unknown>;
  const outStops: Record<string, PublishStopMeta> = {};
  for (const [k, v] of Object.entries(stops)) {
    const i = Number(k);
    if (!Number.isInteger(i) || i < 0 || i >= stopCount || !v || typeof v !== "object") continue;
    const s = v as Record<string, unknown>;
    const placeId = str(s.placeId, 60);
    if (!placeId) continue;
    const m: PublishStopMeta = { placeId };
    const rating = Number(s.rating);
    if (Number.isInteger(rating) && rating >= 1 && rating <= 5) m.rating = rating;
    const review = str(s.review, 100);
    if (review) m.review = review;
    if (Array.isArray(s.photos)) {
      const photos = s.photos
        .filter((u): u is string => typeof u === "string" && (userId ? isOwnUploadUrl(u, userId) : u.startsWith("https://")))
        .slice(0, MAX_EXTRA_PHOTOS);
      if (photos.length) m.photos = photos;
    }
    if (m.rating || m.review || m.photos) outStops[String(i)] = m;
  }
  if (Object.keys(outStops).length) out.stops = outStops;
  return out;
}
