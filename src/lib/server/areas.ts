/**
 * 공개 코스 → 시·도 / 시·군·구 / 동네 묶음 (커뮤니티 지역 고르기)
 * - 시·도·시·군·구는 코스 장소들의 카카오 주소 앞 두 낱말로 정해요. 한 코스가 여러 구를 지나면 모두에 들어가요
 * - 동네는 코스 지역 이름('성수동, 강남역' → 두 개)이고, 장소가 가장 많은 구 아래에 붙여요
 * - DB에 따로 칸이 없어서 공개 코스를 한 번 훑어 서버 메모리에 3분 보관해요
 */
import { db } from "./db";
import { normalizeSido, SIDO_ORDER, type AreaPick, type AreaSido } from "@/lib/areas";

const TTL_MS = 3 * 60 * 1000;
const SCAN_MAX = 2000;

interface CourseArea {
  id: string;
  /** "서울|성동구" 모음 */
  gus: Set<string>;
  sidos: Set<string>;
  /** 장소가 가장 많은 구 ("서울|성동구") */
  main: string | null;
  spots: string[];
}

interface AreaIndex {
  at: number;
  courses: CourseArea[];
  tree: AreaSido[];
}

const g = globalThis as unknown as { __mamdaeroAreas?: AreaIndex; __mamdaeroAreasLoading?: Promise<AreaIndex> };

/** '서울 성동구 왕십리로 83' → ['서울', '성동구'] (세종처럼 구가 없으면 시·도 이름을 구로) */
function adminOf(address: unknown): [string, string] | null {
  if (typeof address !== "string") return null;
  const [a, b] = address.trim().split(/\s+/);
  const sido = a ? normalizeSido(a) : null;
  if (!sido) return null;
  const gu = b && /[시군구]$/.test(b) ? b : sido;
  return [sido, gu];
}

function areaOfCourse(c: { id: string; region: string; spots: unknown }): CourseArea {
  const tally = new Map<string, number>();
  for (const s of (Array.isArray(c.spots) ? c.spots : []) as { options?: { address?: string }[]; selected?: number }[]) {
    const ad = adminOf(s?.options?.[s.selected ?? 0]?.address);
    if (!ad) continue;
    const k = ad.join("|");
    tally.set(k, (tally.get(k) ?? 0) + 1);
  }
  let main: string | null = null;
  for (const [k, n] of tally) if (!main || n > (tally.get(main) ?? 0)) main = k;
  return {
    id: c.id,
    gus: new Set(tally.keys()),
    sidos: new Set([...tally.keys()].map((k) => k.split("|")[0])),
    main,
    spots: c.region
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean),
  };
}

function buildTree(courses: CourseArea[]): AreaSido[] {
  const sidoCount = new Map<string, number>();
  const guCount = new Map<string, number>();
  const spotCount = new Map<string, Map<string, number>>();
  for (const c of courses) {
    for (const s of c.sidos) sidoCount.set(s, (sidoCount.get(s) ?? 0) + 1);
    for (const k of c.gus) guCount.set(k, (guCount.get(k) ?? 0) + 1);
    if (c.main) {
      const m = spotCount.get(c.main) ?? new Map<string, number>();
      for (const sp of c.spots) m.set(sp, (m.get(sp) ?? 0) + 1);
      spotCount.set(c.main, m);
    }
  }
  // 코스 많은 순, 같으면 가나다 순
  const order = (a: [string, number], b: [string, number]) => b[1] - a[1] || a[0].localeCompare(b[0], "ko");
  return SIDO_ORDER.map((sido) => ({
    sido,
    count: sidoCount.get(sido) ?? 0,
    gus: [...guCount]
      .filter(([k]) => k.startsWith(`${sido}|`))
      .map(([k, n]) => [k.split("|")[1], n] as [string, number])
      .sort(order)
      .map(([gu, count]) => ({
        gu,
        count,
        spots: [...(spotCount.get(`${sido}|${gu}`) ?? [])].sort(order).map(([name, n]) => ({ name, count: n })),
      })),
  }));
}

async function load(): Promise<AreaIndex> {
  const rows = await db().course.findMany({
    where: { isPublic: true },
    select: { id: true, region: true, spots: true },
    orderBy: { publishedAt: "desc" },
    take: SCAN_MAX,
  });
  return indexOf(rows);
}

/** 코스 목록 → 지역 묶음 (테스트에서도 써요) */
export function indexOf(rows: { id: string; region: string; spots: unknown }[]): AreaIndex {
  const courses = rows.map(areaOfCourse);
  return { at: Date.now(), courses, tree: buildTree(courses) };
}

/** 지역 묶음 (3분 메모리 보관, 동시에 여러 요청이 와도 한 번만 읽어요) */
export async function areaIndex(): Promise<AreaIndex> {
  const cur = g.__mamdaeroAreas;
  if (cur && Date.now() - cur.at < TTL_MS) return cur;
  if (!g.__mamdaeroAreasLoading) {
    g.__mamdaeroAreasLoading = load()
      .then((ix) => (g.__mamdaeroAreas = ix))
      .finally(() => (g.__mamdaeroAreasLoading = undefined));
  }
  return g.__mamdaeroAreasLoading;
}

/** 고른 지역에 드는 코스 id (전국이면 null = 거르지 않음) */
export function idsInArea(ix: AreaIndex, p: AreaPick): string[] | null {
  if (!p.sido) return null;
  const guKey = p.gu ? `${p.sido}|${p.gu}` : null;
  return ix.courses
    .filter((c) => {
      if (!guKey) return c.sidos.has(p.sido!);
      if (!c.gus.has(guKey)) return false;
      return !p.spot || (c.main === guKey && c.spots.includes(p.spot));
    })
    .map((c) => c.id);
}
