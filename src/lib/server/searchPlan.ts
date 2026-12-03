/**
 * 카카오 검색 계획 (2026-12-03, 후보 다양성 1단계). 서버 전용 · 순수 함수라 테스트에서도 써요.
 *
 * 예전에는 검색어마다 지역 중심에서 '정확도 순' 1쪽(최대 15곳)만 받아서, 같은 취향·지역이면 늘 같은 곳이 나왔어요.
 * 이제는 호출 상한(maxCalls) 안에서 시드로 골라 넓게 찾아요.
 *  1) 기본: 검색어마다 지역 중심 정확도 순 1쪽 (예전과 같음, 상한과 상관없이 늘)
 *  2) 거리 순: 일부 검색어는 sort=distance로도 (정확도 상위에 안 뜨는 가까운 가게)
 *  3) 격자: 지역 중심 둘레 2~4지점에서, 분류마다 검색어 하나씩 (반경 절반 → 원래 반경 밖으로는 안 나가요)
 *  4) 뒷쪽: 1쪽이 가득 찬 검색어는 2쪽·3쪽 (카카오 최대 45곳)
 */
import type { TasteQuery } from "./tasteRules";
import { shuffle, type Rng } from "./rng";

export interface SearchArea {
  x: number;
  y: number;
  radius: number;
}

export type SearchSource = "base" | "distance" | "grid" | "page";

export interface SearchCall {
  /** 같은 검색어(지역 포함)끼리 묶는 번호 — 결과를 한 목록으로 합쳐요 */
  group: number;
  q: TasteQuery;
  area?: SearchArea;
  sort: "accuracy" | "distance";
  page: number;
  source: SearchSource;
}

export interface RegionQueries {
  queries: TasteQuery[];
  /** 지역 중심(또는 필수 장소)과 검색 반경. 없으면 지역 이름만으로 찾아요 */
  area?: SearchArea;
}

/** 코스 한 번에 쓰는 카카오 키워드 검색 상한 (기본 검색어는 상한과 상관없이 모두) */
export const DEFAULT_MAX_SEARCH_CALLS = 36;

/** 중심에서 meters만큼, angle(도) 방향으로 옮긴 좌표 */
export function offsetPoint(c: { x: number; y: number }, meters: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  const dy = (meters * Math.sin(rad)) / 111320;
  const dx = (meters * Math.cos(rad)) / (111320 * Math.cos((c.y * Math.PI) / 180));
  return { x: c.x + dx, y: c.y + dy };
}

/** 검색 계획 세우기. 같은 시드면 같은 계획이에요 */
export function planSearches(regions: RegionQueries[], rng: Rng, maxCalls = DEFAULT_MAX_SEARCH_CALLS): SearchCall[] {
  const calls: SearchCall[] = [];
  const groups: { group: number; q: TasteQuery; area?: SearchArea }[] = [];
  regions.forEach((r) =>
    r.queries.forEach((q) => {
      const group = groups.length;
      groups.push({ group, q, area: r.area });
      calls.push({ group, q, area: r.area, sort: "accuracy", page: 1, source: "base" });
    }),
  );
  let left = maxCalls - calls.length;
  if (left <= 0) return calls;
  const withArea = groups.filter((g) => g.area);

  // 2) 거리 순: 검색어 3개 중 1개꼴 (남은 상한의 4분의 1까지)
  const nDist = Math.min(Math.ceil(withArea.length / 3), Math.floor(left / 4));
  for (const g of shuffle(withArea, rng).slice(0, nDist)) {
    calls.push({ group: g.group, q: g.q, area: g.area, sort: "distance", page: 1, source: "distance" });
    left--;
  }

  // 3) 격자: 지역마다 2~4지점, 지점마다 분류별 검색어 하나 (남은 상한의 절반까지)
  let gridLeft = Math.floor(left / 2);
  regions.forEach((r, ri) => {
    if (!r.area || gridLeft <= 0) return;
    const area = r.area;
    const regionGroups = groups.filter((g) => g.area === area);
    const buckets = [...new Set(regionGroups.map((g) => g.q.bucket))];
    if (!buckets.length) return;
    const share = Math.floor(gridLeft / (regions.length - ri));
    const nPoints = Math.min(2 + Math.floor(rng() * 3), Math.floor(share / Math.min(buckets.length, 2)));
    if (nPoints <= 0) return;
    const rot = rng() * 360;
    const step = Math.max(400, area.radius * 0.5);
    for (let k = 0; k < nPoints && gridLeft > 0; k++) {
      const p = offsetPoint(area, step, rot + (k * 360) / nPoints);
      const sub: SearchArea = { ...p, radius: Math.max(500, Math.round(area.radius * 0.5)) };
      for (const b of shuffle(buckets, rng)) {
        if (gridLeft <= 0) break;
        const options = regionGroups.filter((g) => g.q.bucket === b);
        const g = options[Math.floor(rng() * options.length)];
        calls.push({ group: g.group, q: g.q, area: sub, sort: "accuracy", page: 1, source: "grid" });
        gridLeft--;
        left--;
      }
    }
  });

  // 4) 뒷쪽: 2쪽을 먼저 고르게, 남으면 3쪽 (1쪽이 가득 찼을 때만 실제로 불러요)
  const order = shuffle(groups, rng);
  for (const page of [2, 3]) {
    for (const g of order) {
      if (left <= 0) break;
      calls.push({ group: g.group, q: g.q, area: g.area, sort: "accuracy", page, source: "page" });
      left--;
    }
  }
  return calls;
}

/**
 * 한 검색어의 여러 결과를 하나의 순위 목록으로 (중복 제거).
 * 정확도 순(1~3쪽 이어 붙인 것)을 primaryEvery곳 담을 때마다 거리 순·격자 결과(서로 번갈아)를 1곳씩 끼워요.
 * 거리 순·격자는 '덜 알려진 곳'이 섞이는 통로라, 정확도 순보다 비중을 낮춰 품질이 너무 떨어지지 않게 해요
 */
export function interleaveRanked<T extends { id: string }>(primary: T[], others: T[][], primaryEvery = 2): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  const push = (p: T | undefined) => {
    if (!p || seen.has(p.id)) return false;
    seen.add(p.id);
    out.push(p);
    return true;
  };
  // 거리 순·격자 결과를 하나의 줄로 (각 목록의 1위들 → 2위들 …)
  const side: T[] = [];
  const maxSide = Math.max(0, ...others.map((l) => l.length));
  for (let i = 0; i < maxSide; i++) for (const l of others) if (l[i]) side.push(l[i]);
  let pi = 0;
  let si = 0;
  while (pi < primary.length || si < side.length) {
    for (let k = 0; k < primaryEvery && pi < primary.length; ) if (push(primary[pi++])) k++;
    while (si < side.length && !push(side[si++]));
  }
  return out;
}
