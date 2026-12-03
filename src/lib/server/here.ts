/**
 * 좌표 → 사람이 알아보는 동네 이름 ([📍 내 위치], 내 직장 주변 표시)
 * 600m 안에 지하철역이 있으면 '성수역', 없으면 법정동 '성수동' (끝의 '1가·2가'는 떼요)
 * 서버 전용. 좌표는 이름을 찾는 데만 쓰고 저장하지 않아요.
 */
import { cleanRegionName } from "@/lib/regions";

const BASE = process.env.KAKAO_LOCAL_BASE_URL || "https://dapi.kakao.com";
const STATION_M = 600;

/** 100m 단위로 줄인 좌표 (정확한 위치를 남기지 않게) */
export function roundCoord(v: number) {
  return Math.round(v * 1000) / 1000;
}

export function inKorea(x: number, y: number) {
  return Number.isFinite(x) && Number.isFinite(y) && x >= 124 && x <= 132 && y >= 33 && y <= 39;
}

async function kakaoGet<T>(path: string, params: Record<string, string>): Promise<T | null> {
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch(`${BASE}${path}?${new URLSearchParams(params)}`, {
      headers: { Authorization: `KakaoAK ${key}` },
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** '성수동2가' → '성수동', '역삼1동' → '역삼동' */
export function cleanDongName(name: string) {
  return name.trim().replace(/(\d+)가$/, "").replace(/(\D)\d+동$/, "$1동");
}

/** 가장 가까운 지하철역 이름 (600m 안, 없으면 null) */
async function nearestStation(x: number, y: number): Promise<string | null> {
  const j = await kakaoGet<{ documents?: { place_name: string; distance?: string }[] }>("/v2/local/search/category.json", {
    category_group_code: "SW8",
    x: String(x),
    y: String(y),
    radius: String(STATION_M),
    sort: "distance",
    size: "1",
  });
  const d = j?.documents?.[0];
  return d ? cleanRegionName(d.place_name) : null;
}

/** 법정동 이름 (예: 성수동). 행정동보다 사람들이 더 잘 알아요 */
async function dongName(x: number, y: number): Promise<{ dong: string; gu: string } | null> {
  const j = await kakaoGet<{ documents?: { region_type: string; region_2depth_name: string; region_3depth_name: string }[] }>(
    "/v2/local/geo/coord2regioncode.json",
    { x: String(x), y: String(y) },
  );
  const docs = j?.documents ?? [];
  const b = docs.find((d) => d.region_type === "B") ?? docs[0];
  if (!b) return null;
  return { dong: cleanDongName(b.region_3depth_name || ""), gu: b.region_2depth_name || "" };
}

const memo = new Map<string, { name: string; dong: string }>();

/** 좌표 주변 이름: { name: 코스 지역 이름(역 우선), dong: 동네 이름 } — 못 찾으면 null */
export async function nameOfSpot(x: number, y: number): Promise<{ name: string; dong: string } | null> {
  const k = `${roundCoord(x)},${roundCoord(y)}`;
  if (memo.has(k)) return memo.get(k)!;
  const [station, dong] = await Promise.all([nearestStation(x, y), dongName(x, y)]);
  const dongLabel = dong?.dong || dong?.gu || "";
  const name = station || dongLabel;
  if (!name) return null;
  const out = { name, dong: dongLabel || name };
  if (memo.size > 2000) memo.clear();
  memo.set(k, out);
  return out;
}
