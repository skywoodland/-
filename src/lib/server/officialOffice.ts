/**
 * 운영팀 직장인 점심 추천 글('맘대로 에디터', src/lib/officialOffice.ts)을 피드에 올리고 최신으로 맞춰요. 서버 전용.
 *
 * - 직장인 점심 피드 API가 응답 뒤(after)에 `ensureOfficialLunch()`를 불러요. 서버 하나당 6시간에 한 번만 확인해요.
 * - 글 내용(칩·소개글·꾸미기)과 가게 이름이 정의와 같으면 카카오를 다시 부르지 않아요.
 * - 가게는 카카오 키워드 검색으로 찾은 실제 식당·카페. 못 찾으면 그 글은 올리지 않아요 (다른 가게로 바꾸지 않아요).
 * - 목록에서 빠진 에디터 글은 숨겨요 (나도 추천·댓글은 남아요). 신고로 숨겨진 글은 다시 보이게 하지 않아요.
 * - 글쓴이는 운영 코스와 같은 시스템 계정(닉네임 '맘대로').
 */
import { cleanOfficeMeta, cleanOfficeTags, officeCategoryOf, officeKindOf, type OfficeMeta } from "@/lib/office";
import { OFFICIAL_LUNCH, OFFICIAL_LUNCH_PREFIX, type OfficialLunchDef } from "@/lib/officialOffice";
import { db } from "./db";
import { keyword, type KakaoPlace } from "./kakao";
import { cleanOfficeBody, readOfficeMetas, refreshOfficePlace, writeOfficeMeta } from "./office";
import { officialUserId, pickMatch } from "./officialCourses";

const RECHECK_MS = 6 * 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;

export const officialLunchId = (slug: string) => `${OFFICIAL_LUNCH_PREFIX}${slug}`;

const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();

/** 정의 → 저장할 글 내용 (가게와 상관없는 부분) */
export function lunchContent(d: OfficialLunchDef, kind: "restaurant" | "cafe") {
  const tags = cleanOfficeTags(kind, d.tags);
  const meta: OfficeMeta = cleanOfficeMeta({ title: d.title, menus: d.menus, situations: d.situations, hashtags: d.hashtags });
  return { tags, tip: cleanOfficeBody(d.body) || null, meta };
}

/** 정의의 가게 하나 → 카카오 실제 식당·카페 (못 찾으면 null) */
async function resolvePlace(key: string, d: OfficialLunchDef): Promise<KakaoPlace | null> {
  const queries = Array.isArray(d.q) ? d.q : [d.q];
  for (const q of queries) {
    const found = await keyword(key, q, { x: d.center[0], y: d.center[1], radius: d.radius ?? 1500, sort: "accuracy", size: 15 }).catch((e) => {
      console.warn(`[official-lunch] '${q}' 검색 실패`, e instanceof Error ? e.message : e);
      return [] as KakaoPlace[];
    });
    // 식당·카페만, 이름이 match와 같거나 그 말로 시작하는 곳
    const ok = found.filter((p) => officeKindOf(p.groupCode, p.categoryName));
    const hit = pickMatch(ok, norm(d.match ?? q), true);
    if (hit) return hit;
  }
  return null;
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

let lastRun = 0;
let lastOk = false;
let running: Promise<void> | null = null;

/** 에디터 점심 글을 정의와 맞춰요. 서버마다 6시간에 한 번 (실패가 있었으면 5분 뒤 다시) */
export function ensureOfficialLunch(opts: { force?: boolean } = {}): Promise<void> {
  if (running) return running;
  const wait = lastOk ? RECHECK_MS : RETRY_MS;
  if (!opts.force && Date.now() - lastRun < wait) return Promise.resolve();
  if (process.env.OFFICIAL_LUNCH === "off" || process.env.OFFICIAL_COURSES === "off") return Promise.resolve();
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key || !process.env.DATABASE_URL) return Promise.resolve();
  lastRun = Date.now();
  running = sync(key)
    .then((ok) => {
      lastOk = ok;
    })
    .catch((e) => {
      lastOk = false;
      console.error("[official-lunch] 에디터 점심 글 동기화 실패", e);
    })
    .finally(() => {
      running = null;
    });
  return running;
}

async function sync(key: string): Promise<boolean> {
  const prisma = db();
  const ids = OFFICIAL_LUNCH.map((d) => officialLunchId(d.slug));
  const existing = await prisma.officePost.findMany({
    where: { id: { startsWith: OFFICIAL_LUNCH_PREFIX } },
    select: { id: true, placeId: true, placeName: true, placeKind: true, tags: true, tip: true, hidden: true, reportsCount: true },
  });
  const byId = new Map(existing.map((e) => [e.id, e]));
  const metas = await readOfficeMetas(existing.map((e) => e.id));

  // 목록에서 빠진 글은 숨겨요
  const removed = existing.filter((e) => !ids.includes(e.id) && !e.hidden);
  if (removed.length) {
    await prisma.officePost.updateMany({ where: { id: { in: removed.map((e) => e.id) } }, data: { hidden: true } });
    await Promise.all(removed.map((e) => refreshOfficePlace(e.placeId)));
  }

  const todo = OFFICIAL_LUNCH.filter((d) => {
    const row = byId.get(officialLunchId(d.slug));
    if (!row) return true;
    // 목록에서 뺐다가 다시 넣은 글 (신고로 숨겨진 글은 그대로)
    if (row.hidden && row.reportsCount < 3) return true;
    const want = lunchContent(d, row.placeKind === "cafe" ? "cafe" : "restaurant");
    const matchOk = norm(row.placeName).startsWith(norm(d.match ?? (Array.isArray(d.q) ? d.q[0] : d.q)));
    const metaOk = JSON.stringify(metas.get(row.id) ?? {}) === JSON.stringify(want.meta) || !metas.size;
    return !(matchOk && sameList(row.tags, want.tags) && row.tip === want.tip && metaOk);
  });
  if (!todo.length) return true;

  const userId = await officialUserId();
  let ok = true;
  // 한 번에 4곳씩 (카카오 호출이 몰리지 않게)
  for (let i = 0; i < todo.length; i += 4) {
    const chunk = todo.slice(i, i + 4);
    const results = await Promise.all(
      chunk.map(async (d) => {
        try {
          return await saveOne(key, d, userId, OFFICIAL_LUNCH.indexOf(d), byId.get(officialLunchId(d.slug)));
        } catch (e) {
          console.error(`[official-lunch] ${d.slug} 저장 실패`, e);
          return false;
        }
      }),
    );
    if (results.includes(false)) ok = false;
  }
  console.info(`[official-lunch] 에디터 점심 글 ${todo.length}개 확인 (${ok ? "완료" : "일부 실패"})`);
  return ok;
}

async function saveOne(
  key: string,
  d: OfficialLunchDef,
  userId: string,
  order: number,
  row: { placeId: string; hidden: boolean; reportsCount: number } | undefined,
): Promise<boolean> {
  const prisma = db();
  const id = officialLunchId(d.slug);
  const k = await resolvePlace(key, d);
  const kind = k ? officeKindOf(k.groupCode, k.categoryName) : null;
  if (!k || !kind) {
    console.warn(`[official-lunch] ${d.slug}: '${d.match ?? d.q}' 식당·카페를 찾지 못해 올리지 않아요`);
    // 예전 글이 다른 가게를 가리킬 수 있으니 내려요. 다음 확인 때 다시 시도해요
    if (row && !row.hidden) {
      await prisma.officePost.update({ where: { id }, data: { hidden: true }, select: { id: true } });
      await refreshOfficePlace(row.placeId);
    }
    return false;
  }
  // 같은 가게를 가리키는 다른 에디터 글이 있으면 건너뛰어요 (한 사람이 한 가게에 글 1개)
  const clash = await prisma.officePost.findUnique({ where: { userId_placeId: { userId, placeId: k.id } }, select: { id: true } });
  if (clash && clash.id !== id) {
    console.warn(`[official-lunch] ${d.slug}: '${k.name}'은(는) 이미 ${clash.id} 글이 있어서 건너뛰어요`);
    return true;
  }
  const c = lunchContent(d, kind);
  if (!c.tags.length) {
    console.warn(`[official-lunch] ${d.slug}: ${kind === "cafe" ? "카페" : "식당"}에 맞는 칩이 없어요 (tags를 고쳐 주세요)`);
    return false;
  }
  const data = {
    placeId: k.id,
    placeName: k.name,
    placeKind: kind,
    category: officeCategoryOf(kind, k.categoryName),
    categoryName: k.categoryName,
    address: k.address,
    lat: k.y,
    lng: k.x,
    tags: c.tags,
    tip: c.tip,
    hidden: row ? row.reportsCount >= 3 && row.hidden : false,
  };
  if (row) {
    await prisma.officePost.update({ where: { id }, data, select: { id: true } });
  } else {
    // 처음 올릴 때는 목록 순서대로 시각을 조금씩 다르게 (최신순에서 한 동네 글이 한꺼번에 몰리지 않게)
    const createdAt = new Date(Date.now() - (order + 1) * 37 * 60_000);
    await prisma.officePost.create({ data: { id, userId, ...data, photos: [], createdAt }, select: { id: true } });
  }
  await writeOfficeMeta(id, c.meta);
  await refreshOfficePlace(k.id);
  if (row && row.placeId !== k.id) await refreshOfficePlace(row.placeId);
  return true;
}
