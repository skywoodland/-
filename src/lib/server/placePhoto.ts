/**
 * 카카오 장소 대표 사진 (카카오 협업 장소 사진 API)
 * 서버 전용 모듈입니다. 클라이언트 컴포넌트에서 import 하지 마세요.
 *
 * - KAKAO_PLACE_PHOTO_API: 카카오에서 받은 장소 사진 조회 주소. 장소 번호 자리에 {id}를 넣어요.
 *     예: https://협업-주소/places/{id}/photos
 * - KAKAO_PLACE_PHOTO_AUTH: (선택) Authorization 헤더 값. 비워 두면 카카오 주소(*.kakao.com)일 때만
 *     `KakaoAK {KAKAO_REST_API_KEY}`를 붙여요.
 * 응답 JSON에서 대표 사진 주소(mainphotourl·photo_url·image_url 등)를 찾아 https 주소로 돌려줘요.
 * 설정이 없거나 사진이 없으면 null → 화면은 지금처럼 이모지로 보여 줘요.
 */

const PHOTO_KEYS = [
  "mainphotourl",
  "main_photo_url",
  "mainphotoUrl",
  "mainPhotoUrl",
  "representative_photo_url",
  "photo_url",
  "photoUrl",
  "image_url",
  "imageUrl",
  "orgurl",
  "thumbnail_url",
  "thumbnailUrl",
  "thumbnail",
  "url",
];

function normalize(u: unknown): string | null {
  if (typeof u !== "string") return null;
  let s = u.trim();
  if (s.startsWith("//")) s = `https:${s}`;
  if (s.startsWith("http://")) s = `https://${s.slice(7)}`;
  if (!/^https:\/\/[^\s"'<>]+$/.test(s)) return null;
  // 사진 주소처럼 보이는 것만 (장소 페이지 링크 같은 'url'을 잘못 집지 않게)
  if (!/\.(jpe?g|png|webp|gif)(\?|$)|photo|image|img|thumb|cdn|daumcdn|kakaocdn/i.test(s)) return null;
  return s;
}

/** 응답 JSON 어디에 있든 대표 사진 키를 앞 순서대로 찾아요 */
export function findPhotoUrl(json: unknown): string | null {
  for (const key of PHOTO_KEYS) {
    const hit = search(json, key, 0);
    if (hit) return hit;
  }
  return null;
}

function search(v: unknown, key: string, depth: number): string | null {
  if (!v || typeof v !== "object" || depth > 6) return null;
  if (Array.isArray(v)) {
    for (const x of v) {
      const r = search(x, key, depth + 1);
      if (r) return r;
    }
    return null;
  }
  const o = v as Record<string, unknown>;
  if (key in o) {
    const r = normalize(o[key]);
    if (r) return r;
  }
  for (const x of Object.values(o)) {
    const r = search(x, key, depth + 1);
    if (r) return r;
  }
  return null;
}

export function photoApiEnabled() {
  return !!process.env.KAKAO_PLACE_PHOTO_API?.includes("{id}");
}

/** 같은 장소를 계속 묻지 않도록 서버 메모리에 보관 (사진이 없던 곳은 6시간 뒤 다시 물어요) */
const cache = new Map<string, { url: string | null; at: number }>();
const MISS_TTL = 6 * 60 * 60 * 1000;

async function fetchOne(kakaoId: string): Promise<string | null> {
  const template = process.env.KAKAO_PLACE_PHOTO_API!;
  const target = template.replaceAll("{id}", encodeURIComponent(kakaoId));
  const headers: Record<string, string> = { Accept: "application/json" };
  const auth = process.env.KAKAO_PLACE_PHOTO_AUTH;
  if (auth) headers.Authorization = auth;
  else if (process.env.KAKAO_REST_API_KEY && /^https:\/\/[^/]*\.kakao\.com\//.test(target))
    headers.Authorization = `KakaoAK ${process.env.KAKAO_REST_API_KEY}`;
  try {
    const res = await fetch(target, { headers, signal: AbortSignal.timeout(5000), cache: "no-store" });
    if (!res.ok) return null;
    return findPhotoUrl(await res.json());
  } catch {
    return null;
  }
}

/** 카카오 장소 번호들 → 대표 사진 주소 (없으면 null) */
export async function placePhotos(kakaoIds: string[]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  if (!photoApiEnabled()) {
    for (const id of kakaoIds) out[id] = null;
    return out;
  }
  const now = Date.now();
  const todo: string[] = [];
  for (const id of kakaoIds) {
    const c = cache.get(id);
    if (c && (c.url || now - c.at < MISS_TTL)) out[id] = c.url;
    else todo.push(id);
  }
  // 한 번에 4곳씩
  for (let i = 0; i < todo.length; i += 4) {
    const chunk = todo.slice(i, i + 4);
    const urls = await Promise.all(chunk.map(fetchOne));
    chunk.forEach((id, k) => {
      out[id] = urls[k];
      cache.set(id, { url: urls[k], at: now });
    });
  }
  if (cache.size > 5000) cache.clear();
  return out;
}
