/**
 * 카카오 장소 대표 사진 (카카오 측과 구두로 합의한 카카오맵 장소 페이지 수집, 2026-12-02)
 * 서버 전용 모듈입니다. 클라이언트 컴포넌트에서 import 하지 마세요.
 *
 * 기본: 카카오맵 장소 페이지가 쓰는 데이터(place-api.map.kakao.com/places/panel3/{id})의
 *   summary.main_photo_url(대표 사진) → 없으면 photos.photos[0].url
 * 바꾸고 싶을 때(정식 API를 받게 되면):
 * - KAKAO_PLACE_PHOTO_API: 장소 사진 조회 주소. 장소 번호 자리에 {id}를 넣어요.
 * - KAKAO_PLACE_PHOTO_AUTH: (선택) Authorization 헤더 값. 비워 두면 카카오 주소(*.kakao.com)일 때만
 *     `KakaoAK {KAKAO_REST_API_KEY}`를 붙여요.
 * 응답 JSON에서 대표 사진 주소를 찾아 https 주소로 돌려줘요. 사진이 없으면 null → 화면은 이모지.
 * 같은 장소는 서버 메모리 + CDN(하루)에 보관해서 카카오에 자주 묻지 않아요.
 */
const KAKAO_PANEL = "https://place-api.map.kakao.com/places/panel3/{id}";
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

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

/** 사진 가져오기를 끄려면 KAKAO_PLACE_PHOTO=off */
export function photoApiEnabled() {
  return process.env.KAKAO_PLACE_PHOTO !== "off";
}

/** 카카오맵 장소 페이지 데이터에서 대표 사진 */
function fromPanel(json: unknown): string | null {
  const j = json as { summary?: { main_photo_url?: unknown }; photos?: { photos?: { url?: unknown }[] } };
  return normalize(j?.summary?.main_photo_url) ?? normalize(j?.photos?.photos?.[0]?.url);
}

/** 같은 장소를 계속 묻지 않도록 서버 메모리에 보관 (사진이 없던 곳은 6시간 뒤 다시 물어요) */
const cache = new Map<string, { url: string | null; at: number }>();
const MISS_TTL = 6 * 60 * 60 * 1000;

async function fetchOne(kakaoId: string): Promise<string | null> {
  const custom = process.env.KAKAO_PLACE_PHOTO_API?.includes("{id}") ? process.env.KAKAO_PLACE_PHOTO_API : null;
  const target = (custom ?? KAKAO_PANEL).replaceAll("{id}", encodeURIComponent(kakaoId));
  const headers: Record<string, string> = { Accept: "application/json" };
  if (custom) {
    const auth = process.env.KAKAO_PLACE_PHOTO_AUTH;
    if (auth) headers.Authorization = auth;
    else if (process.env.KAKAO_REST_API_KEY && /^https:\/\/[^/]*\.kakao\.com\//.test(target))
      headers.Authorization = `KakaoAK ${process.env.KAKAO_REST_API_KEY}`;
  } else {
    // 카카오맵 장소 페이지가 보내는 것과 같은 머리글이어야 답을 줘요
    headers["User-Agent"] = BROWSER_UA;
    headers.pf = "web";
    headers.Referer = "https://place.map.kakao.com/";
    headers.Origin = "https://place.map.kakao.com";
  }
  try {
    const res = await fetch(target, { headers, signal: AbortSignal.timeout(5000), cache: "no-store" });
    if (!res.ok) {
      console.warn(`[placePhoto] ${kakaoId}: ${res.status}`);
      return null;
    }
    const json = await res.json();
    return custom ? findPhotoUrl(json) : fromPanel(json);
  } catch (e) {
    console.warn(`[placePhoto] ${kakaoId}:`, e);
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
