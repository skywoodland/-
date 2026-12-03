/**
 * Google Places API (New) — 영업시간 조회. 서버 전용.
 * https://developers.google.com/maps/documentation/places/web-service/text-search
 * 카카오에서 찾은 장소를 이름+주소로 검색하고, 좌표가 가까운 결과만 같은 가게로 인정합니다.
 */
import type { OpeningHours } from "@/lib/types";

const BASE = process.env.GOOGLE_PLACES_BASE_URL || "https://places.googleapis.com";
const MATCH_RADIUS_M = 250;

export interface PlaceHours {
  status: "ok" | "closedPermanently" | "closedTemporarily" | "noHours" | "notFound";
  hours?: OpeningHours;
  /** Google 평점·리뷰 수 (같은 요청에서 함께 받아요. 영업시간과 같은 요금 등급이라 추가 비용 없음) */
  rating?: number;
  reviews?: number;
  /** 구글 장소 id·가격대 0~4 (PlaceStat 캐시에 함께 저장) */
  googlePlaceId?: string;
  priceLevel?: number;
}

interface GPlace {
  id?: string;
  priceLevel?: string;
  displayName?: { text: string };
  location?: { latitude: number; longitude: number };
  businessStatus?: string;
  rating?: number;
  userRatingCount?: number;
  regularOpeningHours?: {
    periods?: { open: { day: number; hour: number; minute: number }; close?: { day: number; hour: number; minute: number } }[];
    weekdayDescriptions?: string[];
  };
}

function distanceM(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

const PRICE_LEVELS = ["PRICE_LEVEL_FREE", "PRICE_LEVEL_INEXPENSIVE", "PRICE_LEVEL_MODERATE", "PRICE_LEVEL_EXPENSIVE", "PRICE_LEVEL_VERY_EXPENSIVE"];

export function placesEnabled() {
  return !!process.env.GOOGLE_PLACES_API_KEY;
}

export async function lookupHours(p: { name: string; address: string; x: number; y: number }): Promise<PlaceHours> {
  const res = await fetch(`${BASE}/v1/places:searchText`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": process.env.GOOGLE_PLACES_API_KEY!,
      // 필요한 필드만 요청 (요금은 요청한 필드에 따라 달라져요. id·가격대는 평점·영업시간과 같은 등급이라 추가 비용 없음)
      "X-Goog-FieldMask":
        "places.id,places.displayName,places.location,places.businessStatus,places.regularOpeningHours,places.rating,places.userRatingCount,places.priceLevel",
    },
    body: JSON.stringify({
      textQuery: `${p.name} ${p.address}`,
      languageCode: "ko",
      regionCode: "KR",
      locationBias: { circle: { center: { latitude: p.y, longitude: p.x }, radius: 500 } },
    }),
    signal: AbortSignal.timeout(7000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Google Places 오류 (${res.status}): ${(await res.text()).slice(0, 160)}`);
  const json = (await res.json()) as { places?: GPlace[] };
  const hit = (json.places ?? []).find(
    (g) => g.location && distanceM(p.y, p.x, g.location.latitude, g.location.longitude) <= MATCH_RADIUS_M,
  );
  if (!hit) return { status: "notFound" };
  const level = hit.priceLevel ? PRICE_LEVELS.indexOf(hit.priceLevel) : -1;
  const score = {
    ...(typeof hit.rating === "number" ? { rating: hit.rating, reviews: hit.userRatingCount ?? 0 } : {}),
    ...(hit.id ? { googlePlaceId: hit.id } : {}),
    ...(level >= 0 ? { priceLevel: level } : {}),
  };
  if (hit.businessStatus === "CLOSED_PERMANENTLY") return { status: "closedPermanently", ...score };
  if (hit.businessStatus === "CLOSED_TEMPORARILY") return { status: "closedTemporarily", ...score };
  const r = hit.regularOpeningHours;
  if (!r?.periods?.length) return { status: "noHours", ...score };
  return { status: "ok", hours: { periods: r.periods, weekdayText: r.weekdayDescriptions ?? [] }, ...score };
}

/** 동시에 최대 limit개씩 실행 */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}
