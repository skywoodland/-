/**
 * 운영팀 코스('맘대로 에디터', src/lib/officialCourses.ts)를 커뮤니티에 올리고 최신으로 맞춰요. 서버 전용.
 *
 * - 커뮤니티 목록 API가 응답 뒤(after)에 `ensureOfficialCourses()`를 불러요. 서버 하나당 6시간에 한 번만 확인해요.
 * - 코스마다 정의 내용의 해시를 Course.notices에 남겨서, 정의가 그대로면 카카오를 다시 부르지 않아요.
 * - 장소는 카카오 키워드 검색으로 찾은 실제 매장, 커버는 카카오맵 대표 사진.
 * - 목록에서 빠진 운영 코스는 비공개로 돌려요 (좋아요·댓글은 남아요).
 */
import { createHash } from "node:crypto";
import { OFFICIAL_COURSES, OFFICIAL_SOURCE, type OfficialCourseDef, type OfficialStopDef } from "@/lib/officialCourses";
import { planLeg, slotTypeOf, type MoveContext } from "@/lib/itinerary";
import { DINNER_START, LUNCH_START } from "./blueprint";
import { REGION_COORDS } from "@/lib/regions";
import type { EditorStop, Place } from "@/lib/types";
import { stopStartTimes } from "@/lib/utils";
import { rangeLabel } from "@/lib/timeRange";
import { db, writePublishMeta } from "./db";
import type { SlotType } from "@/lib/itinerary";
import { isCafeChain, isFoodChain } from "./chains";
import { category, isNotDestination, keyword, type KakaoPlace } from "./kakao";
import { placePhotos } from "./placePhoto";
import { shortCategory, toPlace } from "./toPlace";

const OFFICIAL_PREFIX = "official-";
const OFFICIAL_NICKNAME = "맘대로";
const SYSTEM_PROVIDER = "system";
const SYSTEM_ID = "mamdaero-official";
const MIN_STOPS = 3;
const RECHECK_MS = 6 * 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;

export const officialCourseId = (slug: string) => `${OFFICIAL_PREFIX}${slug}`;

const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();

/** 코스를 만드는 규칙이 바뀌면 올려요 (정의가 그대로여도 모든 운영 코스를 다시 만들어요) */
const BUILD_RULES = "meal-window-2026-12-03b+no-utility-names+substitutes2";

function defHash(d: OfficialCourseDef) {
  return createHash("sha1").update(JSON.stringify({ r: BUILD_RULES, d })).digest("hex").slice(0, 12);
}

/** 에디터 코스 한 개에 넣을 수 있는 최대 수 */
export const OFFICIAL_MAX = { MEAL: 3, CAFE: 2 } as const;

const step5 = (n: number) => Math.ceil(n / 5) * 5;

/**
 * 에디터 코스의 식사 시작 시각을 점심 11:30~14:00 · 저녁 17:00~19:00 안으로 맞춰요 (stops를 고쳐요).
 * - 이르면: 앞 식사 뒤의 장소들을 조금 더 머물게(장소당 최대 +30분) → 남으면 그 식사 앞 쉬는 시간 (첫 장소가 식사면 시작을 늦춰요)
 * - 늦으면: 쉬는 시간 → 앞 장소 머무는 시간(최소 30분·원래의 70%까지) → 앞에 식사가 없으면 시작을 당겨요
 * 식사 자체의 머무는 시간은 그대로예요. 맞추지 못한 식사 수(misses)를 함께 돌려줘요
 */
export function alignOfficialMeals(stops: EditorStop[], start: number): { startMin: number; misses: number } {
  let startMin = start;
  let misses = 0;
  let prevMeal = -1;
  const used = new Set<number>();
  const windows = [LUNCH_START, DINNER_START];
  const orig = stops.map((s) => s.duration);
  const isMeal = (i: number) => slotTypeOf(stops[i].options[stops[i].selected]) === "MEAL";
  const off = (t: number, [a, b]: [number, number]) => (t < a ? a - t : t > b ? t - b : 0);
  for (let i = 0; i < stops.length; i++) {
    if (!isMeal(i)) continue;
    const t0 = stopStartTimes(startMin, stops)[i];
    // 아직 안 쓴 시간대 중 가장 가까운 곳 (점심 다음 식사는 저녁).
    // 점심과 저녁 사이 어중간한 시각은 30분 넘게 늦으면 저녁으로 (시작을 당기기보다 뒤를 늘려요)
    const w = windows
      .map((win, k) => ({ win, k }))
      .filter(({ k }) => !used.has(k) && (prevMeal < 0 || k > Math.max(-1, ...used)))
      .map((x) => ({ ...x, cost: x.k === 0 && t0 > LUNCH_START[1] + 30 ? Infinity : off(t0, x.win) }))
      .sort((a, b) => a.cost - b.cost)[0];
    if (!w) {
      misses++;
      prevMeal = i;
      continue;
    }
    used.add(w.k);
    const flexible = Array.from({ length: i - prevMeal - 1 }, (_, k) => prevMeal + 1 + k).filter((k) => !isMeal(k));
    const [lo, hi] = w.win;
    if (t0 < lo) {
      let need = step5(lo - t0);
      if (i === 0) startMin += need;
      else {
        for (let round = 0; round < 6 && need > 0; round++) {
          for (const k of flexible) {
            if (need <= 0) break;
            if (stops[k].duration + 5 > orig[k] + 30) continue;
            stops[k].duration += 5;
            need -= 5;
          }
        }
        if (need > 0) stops[i].gapBefore = (stops[i].gapBefore ?? 0) + need;
      }
    } else if (t0 > hi) {
      let need = step5(t0 - hi);
      for (let k = Math.max(1, prevMeal + 1); k <= i && need > 0; k++) {
        const cut = Math.min(stops[k].gapBefore ?? 0, need);
        if (!cut) continue;
        stops[k].gapBefore = (stops[k].gapBefore ?? 0) - cut || undefined;
        need -= cut;
      }
      for (let round = 0; round < 20 && need > 0; round++) {
        let cut = false;
        for (const k of flexible) {
          if (need <= 0) break;
          if (stops[k].duration - 5 < Math.max(30, Math.round(orig[k] * 0.7))) continue;
          stops[k].duration -= 5;
          need -= 5;
          cut = true;
        }
        if (!cut) break;
      }
      if (need > 0 && prevMeal < 0) startMin = Math.max(6 * 60, startMin - need);
      else if (need > 0) misses++;
    }
    prevMeal = i;
  }
  return { startMin, misses };
}

/** 정의의 장소 하나 → 카카오 실제 장소 (이름에 match가 들어간 첫 곳, 없으면 null) */
async function resolveStop(key: string, s: OfficialStopDef, center: { x: number; y: number }, radius: number): Promise<KakaoPlace | null> {
  const queries = Array.isArray(s.q) ? s.q : [s.q];
  const avoid = s.avoid ? new RegExp(s.avoid) : null;
  for (const q of queries) {
    // match가 없으면 검색어마다 그 검색어 자체가 기준
    const must = norm(s.match ?? q);
    const found = await keyword(key, q, { x: center.x, y: center.y, radius, sort: "accuracy", size: 15 }).catch((e) => {
      console.warn(`[official] '${q}' 검색 실패`, e instanceof Error ? e.message : e);
      return [] as KakaoPlace[];
    });
    const hit = pickMatch(
      avoid ? found.filter((p) => !avoid.test(p.name)) : found,
      must,
      s.strict,
    );
    if (hit) return hit;
  }
  return null;
}

/**
 * 검색 결과에서 정의와 맞는 장소 고르기: 이름이 똑같은 곳 → 이름이 그 말로 시작하는 곳 → 이름에 들어간 곳.
 * ('서순라길'이 '서울집시 서순라길점'으로, '롯데월드몰'이 그 안의 매장으로 잡히지 않게)
 * 같은 단계에서는 지점('…점')이 아닌 곳, 이름이 짧은 곳 먼저. strict면 앞의 두 단계만.
 * 이름이 똑같은 곳은 분류가 빌딩·거리여도 써요 (세운상가처럼)
 */
const UTILITY_RE = /화장실|입구|정류장|정류소|인수처|상인회|주차장|매표소|연도실|관리사무소|안내소|사무실|출구|온천|물품보관/;

export function pickMatch(found: KakaoPlace[], must: string, strict = false): KakaoPlace | null {
  const rank = (p: KakaoPlace) => {
    const n = norm(p.name);
    if (n === must) return 0;
    if (isNotDestination(p)) return 9;
    // '도산공원 개방화장실'·'봉은사 입구'·'교보문고 인수처'처럼 장소 이름 뒤에 붙은 시설은 빼요
    if (UTILITY_RE.test(n.replace(must, "")) || /\(휴관|\(폐업|임시휴업/.test(p.name)) return 9;
    if (n.startsWith(must)) return 1;
    if (!strict && n.includes(must)) return 2;
    return 9;
  };
  const scored = found
    .map((p, i) => ({ p, r: rank(p), branch: /점$/.test(p.name.trim()) ? 1 : 0, len: norm(p.name).length, i }))
    .filter((x) => x.r < 9)
    .sort((a, b) => a.r - b.r || a.branch - b.branch || a.len - b.len || a.i - b.i);
  return scored[0]?.p ?? null;
}

/* ------------------------------ 대체 장소 ------------------------------ */

const SUB_LABEL: Record<SlotType, string> = { MEAL: "식당", CAFE: "카페", ACTIVITY: "명소", BAR: "술집" };
const SUB_CODES: Record<SlotType, string[]> = { MEAL: ["FD6"], CAFE: ["CE7"], ACTIVITY: ["AT4", "CT1"], BAR: ["FD6"] };
const SUB_RADII = [1000, 2500];

/** 정의 장소의 종류 (못 찾았으면 slot → 설명 글로 짐작) */
export function defSlot(s: OfficialStopDef, k?: KakaoPlace | null): SlotType {
  if (s.slot) return s.slot;
  if (k) return k.slot;
  const t = `${s.what} ${s.why}`;
  if (/카페|커피|라떼|베이커리|빵집|디저트|찻집|다방/.test(t)) return "CAFE";
  if (/식당|맛집|국밥|국수|칼국수|면옥|냉면|탕|김밥|회|갈비|만두|통닭|떡볶이|백반|점심|저녁/.test(t)) return "MEAL";
  return "ACTIVITY";
}

/** 대체 후보로 쓸 수 있는 곳: 같은 종류, 길·시설 이름이 아닌 곳, 카페·음식 체인이 아닌 곳 */
function subOk(p: KakaoPlace, slot: SlotType, taken: Set<string>) {
  if (taken.has(p.id) || isNotDestination(p) || UTILITY_RE.test(p.name) || /\(휴관|\(폐업|임시휴업/.test(p.name)) return false;
  if (slot === "CAFE") return p.slot === "CAFE" && !isCafeChain(p);
  if (slot === "MEAL") return p.slot === "MEAL" && !isFoodChain(p);
  if (slot === "BAR") return p.slot === "BAR" && !isFoodChain(p);
  // '등기소길' 같은 짧은 길 이름은 가 볼 곳이 아니라 빼요
  if (/^[가-힣]{1,4}길$/.test(p.name.trim()) || /도로|교차로/.test(p.categoryName)) return false;
  return p.bucket === "play" && !/숙박|호텔|모텔|펜션|게스트하우스|골프|찜질|노래방|PC방|당구/.test(`${p.name} ${p.categoryName}`);
}

/** 대체 장소의 글 (원래 장소 설명 대신 분류만 보고 짧게) */
function substituteDef(s: OfficialStopDef, k: KakaoPlace): OfficialStopDef {
  const cat = shortCategory(k.categoryName, k.name);
  const label = SUB_LABEL[defSlot(s, k)];
  return {
    ...s,
    what: `${cat}`,
    why: `동선 가까이에서 함께 들르기 좋은 ${label}이에요`,
    tip: "방문 전 영업시간을 한 번 더 확인해 주세요",
    cost: undefined,
  };
}

/**
 * 못 찾은 장소와 카카오맵 대표 사진이 없는 장소를 근처의 같은 종류 장소로 바꿔요.
 * - 기준 위치: 앞뒤로 찾은 장소의 가운데 (없으면 지역 중심)
 * - 카카오 카테고리 검색(식당 FD6 · 카페 CE7 · 명소 AT4·CT1)으로 1km → 2.5km 안에서, 사진이 있는 곳을 먼저
 * - 사진 서비스가 아예 답하지 않으면(코스 전체에 사진이 하나도 없으면) 사진 때문에 바꾸지는 않아요
 */
async function fillSubstitutes(key: string, d: OfficialCourseDef, found: (KakaoPlace | null)[], center: { x: number; y: number }) {
  const places = [...found];
  const substituted = places.map(() => false);
  const idOf = (k: KakaoPlace) => k.id;
  let photos: Record<string, string | null> = {};
  try {
    photos = await placePhotos(places.filter((k): k is KakaoPlace => !!k).map(idOf));
  } catch (e) {
    console.warn(`[official] ${d.slug}: 사진을 가져오지 못했어요`, e instanceof Error ? e.message : e);
  }
  const photoWorks = Object.values(photos).some(Boolean);
  const taken = new Set(places.filter((k): k is KakaoPlace => !!k).map(idOf));

  for (let i = 0; i < places.length; i++) {
    const cur = places[i];
    const needs = !cur || (photoWorks && !photos[cur.id]);
    if (!needs) continue;
    const slot = defSlot(d.stops[i], cur);
    // 앞뒤로 가장 가까운 '사진 있는' 장소의 가운데
    const prev = places.slice(0, i).reverse().find((k) => k && (!photoWorks || photos[k.id]));
    const next = places.slice(i + 1).find((k) => k && (!photoWorks || photos[k.id]));
    const anchors = [prev, next].filter((k): k is KakaoPlace => !!k);
    const at = cur
      ? { x: cur.x, y: cur.y }
      : anchors.length
        ? { x: anchors.reduce((a, k) => a + k.x, 0) / anchors.length, y: anchors.reduce((a, k) => a + k.y, 0) / anchors.length }
        : center;

    let pick: KakaoPlace | null = null;
    for (const radius of SUB_RADII) {
      const lists = await Promise.all(SUB_CODES[slot].map((code) => category(key, code, { x: at.x, y: at.y, radius, size: 15 })));
      const cands = lists.flat().filter((p) => subOk(p, slot, taken)).slice(0, 10);
      if (!cands.length) continue;
      if (!photoWorks) {
        pick = cands[0];
        break;
      }
      const ph = await placePhotos(cands.map(idOf)).catch(() => ({}) as Record<string, string | null>);
      const withPhoto = cands.find((p) => ph[p.id]);
      if (withPhoto) {
        pick = withPhoto;
        photos[withPhoto.id] = ph[withPhoto.id];
        break;
      }
    }
    const was = cur ? `'${cur.name}'(사진 없음)` : `'${Array.isArray(d.stops[i].q) ? d.stops[i].q[0] : d.stops[i].q}'(못 찾음)`;
    if (pick) {
      console.info(`[official] ${d.slug}: ${was} → 대체 '${pick.name}'`);
      places[i] = pick;
      substituted[i] = true;
      taken.add(pick.id);
    } else {
      console.warn(`[official] ${d.slug}: ${was}의 대체 장소를 찾지 못했어요`);
    }
  }
  return { places, substituted, photos };
}

/** 정의 하나 → 저장할 코스 값 (장소가 모자라면 null) */
export async function buildCourse(key: string, d: OfficialCourseDef) {
  const c = d.center ?? REGION_COORDS[d.region];
  if (!c) {
    console.warn(`[official] ${d.slug}: '${d.region}' 좌표가 없어요 (center를 넣어 주세요)`);
    return null;
  }
  const center = { x: c[0], y: c[1] };
  const found = await Promise.all(d.stops.map((s) => resolveStop(key, s, center, d.radius ?? 5000)));
  const missing = d.stops.filter((_, i) => !found[i]).map((s) => (Array.isArray(s.q) ? s.q[0] : s.q));
  if (missing.length) console.warn(`[official] ${d.slug}: 못 찾은 장소 ${missing.join(", ")}`);

  // 못 찾았거나 카카오맵 사진이 없는 장소는 근처의 같은 종류 장소(사진 있는 곳)로 바꿔요
  const { places: resolved, substituted, photos } = await fillSubstitutes(key, d, found, center);

  const travel: MoveContext = { modes: d.modes, seoul: true, fragile: d.audience.includes("kids"), senior: false };
  const seen = new Set<string>();
  const pairs: { def: OfficialStopDef; place: Place }[] = [];
  const count = { MEAL: 0, CAFE: 0 };
  resolved.forEach((k, i) => {
    if (!k || seen.has(k.id)) return;
    seen.add(k.id);
    const def = substituted[i] ? substituteDef(d.stops[i], k) : d.stops[i];
    const place = toPlace(k, { id: k.id, menu: def.what, strength: def.why, tip: def.tip, reason: def.why });
    if (def.slot) place.slotType = def.slot;
    place.stayMinutes = def.duration;
    // 에디터 코스는 식사 최대 3번, 카페 최대 2번
    const slot = slotTypeOf(place);
    if (slot === "MEAL" || slot === "CAFE") {
      if (count[slot] >= OFFICIAL_MAX[slot]) {
        console.warn(`[official] ${d.slug}: '${place.name}'은(는) ${slot === "MEAL" ? "식사" : "카페"} ${OFFICIAL_MAX[slot]}번을 넘어 뺐어요`);
        return;
      }
      count[slot]++;
    }
    pairs.push({ def, place });
  });
  if (pairs.length < MIN_STOPS) {
    console.warn(`[official] ${d.slug}: 찾은 장소가 ${pairs.length}곳뿐이라 올리지 않아요`);
    return null;
  }

  const stops: EditorStop[] = pairs.map(({ def, place }, i) => {
    const next = pairs[i + 1]?.place;
    const leg = next ? planLeg(place, next, travel) : undefined;
    return {
      key: `${d.slug}-${i}`,
      options: [place],
      selected: 0,
      duration: def.duration,
      travel,
      ...(leg ? { moveToNext: leg } : {}),
      ...(i > 0 && def.gap ? { gapBefore: def.gap } : {}),
      note: def.tip.slice(0, 200),
      ...(typeof def.cost === "number" ? { cost: def.cost } : {}),
    };
  });

  const m = /^(\d{1,2}):(\d{2})$/.exec(d.start);
  const defStart = m ? Number(m[1]) * 60 + Number(m[2]) : 600;
  // 실제 이동 시간을 넣고 나서 식사 시작 시각을 점심 11:30~14:00 · 저녁 17:00~19:00 안으로
  const { startMin, misses } = alignOfficialMeals(stops, defStart);
  if (misses) console.warn(`[official] ${d.slug}: 식사 ${misses}곳은 식사 시간대에 맞추지 못했어요 (정의의 순서·시간을 고쳐 주세요)`);
  const times = stopStartTimes(startMin, stops);
  const endMin = Math.min(24 * 60, times[times.length - 1] + stops[stops.length - 1].duration);
  // 시간대 라벨은 30분 단위 (시작은 내림, 끝은 올림)
  const startRounded = Math.floor(startMin / 30) * 30;
  const endRounded = Math.max(startRounded + 60, Math.min(24 * 60, Math.ceil(endMin / 30) * 30));

  // 커버: 카카오맵 대표 사진이 있는 첫 장소
  let cover: string | null = null;
  for (const p of pairs) {
    const u = photos[p.place.id.replace(/^kakao-/, "")];
    if (u) {
      cover = u;
      break;
    }
  }

  return {
    stops,
    startMin,
    timeSlot: rangeLabel(startRounded, endRounded),
    cover,
  };
}

/** 운영 계정 (닉네임 '맘대로'는 일반 사용자가 쓸 수 없는 예약어) */
export async function officialUserId() {
  const prisma = db();
  const found = await prisma.user.findUnique({
    where: { authProvider_authProviderId: { authProvider: SYSTEM_PROVIDER, authProviderId: SYSTEM_ID } },
    select: { id: true },
  });
  if (found) return found.id;
  const base = { authProvider: SYSTEM_PROVIDER, authProviderId: SYSTEM_ID, inviteCode: "MAMDAERO-OFFICIAL", termsAgreedAt: new Date() };
  try {
    return (await prisma.user.create({ data: { ...base, nickname: OFFICIAL_NICKNAME }, select: { id: true } })).id;
  } catch {
    // 닉네임이 이미 쓰이고 있으면 다른 이름으로
    return (await prisma.user.create({ data: { ...base, nickname: "맘대로_에디터" }, select: { id: true } })).id;
  }
}

let lastRun = 0;
let lastOk = false;
let running: Promise<void> | null = null;

/** 운영 코스를 정의와 맞춰요. 서버마다 6시간에 한 번 (실패가 있었으면 5분 뒤 다시) */
export function ensureOfficialCourses(opts: { force?: boolean } = {}): Promise<void> {
  if (running) return running;
  const wait = lastOk ? RECHECK_MS : RETRY_MS;
  if (!opts.force && Date.now() - lastRun < wait) return Promise.resolve();
  if (process.env.OFFICIAL_COURSES === "off") return Promise.resolve();
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key || !process.env.DATABASE_URL) return Promise.resolve();
  lastRun = Date.now();
  running = sync(key)
    .then((ok) => {
      lastOk = ok;
    })
    .catch((e) => {
      lastOk = false;
      console.error("[official] 운영 코스 동기화 실패", e);
    })
    .finally(() => {
      running = null;
    });
  return running;
}

async function sync(key: string): Promise<boolean> {
  const prisma = db();
  const ids = OFFICIAL_COURSES.map((d) => officialCourseId(d.slug));
  const existing = await prisma.course.findMany({
    where: { id: { startsWith: OFFICIAL_PREFIX } },
    select: { id: true, notices: true, isPublic: true },
  });
  const byId = new Map(existing.map((e) => [e.id, e]));

  // 목록에서 빠진 운영 코스는 내려요
  const removed = existing.filter((e) => !ids.includes(e.id) && e.isPublic).map((e) => e.id);
  if (removed.length) await prisma.course.updateMany({ where: { id: { in: removed } }, data: { isPublic: false } });

  const todo = OFFICIAL_COURSES.filter((d) => {
    const row = byId.get(officialCourseId(d.slug));
    const tags = Array.isArray(row?.notices) ? (row.notices as unknown[]) : [];
    return !(row && tags.includes(`official:${defHash(d)}`));
  });
  if (!todo.length) return true;

  const userId = await officialUserId();
  let ok = true;
  // 한 번에 3코스씩 (카카오 호출이 몰리지 않게)
  for (let i = 0; i < todo.length; i += 3) {
    const chunk = todo.slice(i, i + 3);
    const results = await Promise.all(
      chunk.map(async (d) => {
        try {
          return await saveOne(key, d, userId, OFFICIAL_COURSES.indexOf(d), byId.has(officialCourseId(d.slug)));
        } catch (e) {
          console.error(`[official] ${d.slug} 저장 실패`, e);
          return false;
        }
      }),
    );
    if (results.includes(false)) ok = false;
  }
  console.info(`[official] 운영 코스 ${todo.length}개 확인 (${ok ? "완료" : "일부 실패"})`);
  return ok;
}

async function saveOne(key: string, d: OfficialCourseDef, userId: string, order: number, exists: boolean) {
  const built = await buildCourse(key, d);
  const id = officialCourseId(d.slug);
  if (!built) {
    // 정의를 고쳤는데 새로 만들 수 없으면, 예전(틀린 장소가 들어 있을 수 있는) 코스를 내려요. 다음 확인 때 다시 시도해요
    if (exists) await db().course.update({ where: { id }, data: { isPublic: false }, select: { id: true } });
    return false;
  }
  const data = {
    title: d.title,
    region: d.region,
    dayOfWeek: d.day,
    timeSlot: built.timeSlot,
    startMin: built.startMin,
    spots: built.stops as object,
    summary: d.summary,
    source: OFFICIAL_SOURCE,
    notices: [`official:${defHash(d)}`],
    isPublic: true,
    isVerified: false,
    showTasteCards: false,
    coverPhotoUrl: built.cover,
  };
  const prisma = db();
  if (exists) {
    await prisma.course.update({ where: { id }, data, select: { id: true } });
  } else {
    // 처음 올릴 때는 목록 순서대로 조금씩 시각을 다르게 (최신순에서 섞이지 않게)
    const publishedAt = new Date(Date.now() - order * 60_000);
    await prisma.course.create({ data: { id, userId, ...data, publishedAt, verifiedAt: null }, select: { id: true } });
  }
  await writePublishMeta(id, {
    intro: d.intro,
    hashtags: d.hashtags,
    audience: d.audience,
    show: { times: true, cost: true, memo: true },
  });
  return true;
}
