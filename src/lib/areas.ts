/**
 * 커뮤니티 지역 고르기 (시·도 → 시·군·구 → 동네)
 * 코스 장소 주소로 묶어요. 묶는 일은 서버(`src/lib/server/areas.ts`), 이름·표시는 여기 한 곳.
 */

/** 왼쪽 목록 순서 (코스가 없어도 늘 보여 줘요) */
export const SIDO_ORDER = [
  "서울",
  "경기",
  "인천",
  "강원",
  "부산",
  "대구",
  "대전",
  "광주",
  "울산",
  "세종",
  "충북",
  "충남",
  "전북",
  "전남",
  "경북",
  "경남",
  "제주",
] as const;

const SIDO_ALIAS: Record<string, string> = {
  서울특별시: "서울",
  부산광역시: "부산",
  대구광역시: "대구",
  인천광역시: "인천",
  광주광역시: "광주",
  대전광역시: "대전",
  울산광역시: "울산",
  세종특별자치시: "세종",
  경기도: "경기",
  강원도: "강원",
  강원특별자치도: "강원",
  충청북도: "충북",
  충청남도: "충남",
  전라북도: "전북",
  전북특별자치도: "전북",
  전라남도: "전남",
  경상북도: "경북",
  경상남도: "경남",
  제주도: "제주",
  제주특별자치도: "제주",
};

/** 주소 첫 낱말 → '서울'·'경기' 같은 짧은 이름 (모르면 null) */
export function normalizeSido(word: string): string | null {
  const w = SIDO_ALIAS[word] ?? word;
  return (SIDO_ORDER as readonly string[]).includes(w) ? w : null;
}

/** 특별시·광역시는 구 이름 그대로('성동구'), 도는 '파주시' → '파주' */
export function guLabel(sido: string, gu: string) {
  const metro = ["서울", "부산", "대구", "인천", "광주", "대전", "울산"].includes(sido);
  if (metro || gu.length < 3) return gu;
  return gu.replace(/[시군]$/, "");
}

export interface AreaSpot {
  name: string;
  count: number;
}
export interface AreaGu {
  gu: string;
  count: number;
  spots: AreaSpot[];
}
export interface AreaSido {
  sido: string;
  count: number;
  gus: AreaGu[];
}

/** 고른 지역 (아무것도 없으면 전국) */
export interface AreaPick {
  sido?: string;
  gu?: string;
  spot?: string;
}

/** 서버로 보내는 값: '경기' / '경기/파주시' / '경기/파주시/헤이리' */
export function areaParam(p: AreaPick) {
  return [p.sido, p.gu, p.spot].filter(Boolean).join("/");
}

export function parseArea(s: string | null | undefined): AreaPick {
  const [sido, gu, spot] = (s ?? "").split("/").map((v) => v.trim());
  if (!sido) return {};
  return { sido, ...(gu ? { gu, ...(spot ? { spot } : {}) } : {}) };
}

/** 머리 버튼에 보일 이름 */
export function areaLabel(p: AreaPick) {
  if (p.spot) return p.spot;
  if (p.gu && p.sido) return `${p.sido} ${guLabel(p.sido, p.gu)}`;
  if (p.sido) return `${p.sido} 전체`;
  return "전체 지역";
}
