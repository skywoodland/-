/**
 * 예비안 찾기 (코스를 먼저 보여 준 뒤 백그라운드로 호출). 서버 전용.
 * 지금 장소 근처의 실제 매장(카카오 로컬)에서 '바꾸기 월드컵' 후보 5곳을 정해진 순서로 골라요.
 *
 * 식사 자리 (2026-12-02)
 *   1. 좋아하는 음식 1순위 계열의 다른 가게
 *   2. 좋아하는 음식 2순위 계열의 다른 가게
 *   3. 1·2순위가 아닌 새 계열 (갑자기 양식이 당기는 날을 위해)
 *   4. 1~3에서 안 나온 또 다른 새 계열
 *   5. 랜덤 (앞과 같은 계열이어도 괜찮아요)
 * 카페·놀거리·술집 자리는 비슷한 곳 → 다른 분위기 2곳 → 또 다른 분위기 → 랜덤
 *
 * 카드 아래 한 줄 소개(blurb)는 AI가 이름·분류만 보고 짧게 써요 (실패하면 분류·거리로).
 */
import type { TasteDetail } from "@/lib/taste";
import { ALT_COUNT, type AlternativesRequest, type Place } from "@/lib/types";
import { haversineMeters } from "@/lib/itinerary";
import { categoryLabel } from "@/lib/utils";
import { askQuickJson } from "./ai";
import { fillHours, isOffDay, toPlace } from "./engine";
import { shortCategory } from "./toPlace";
import { category, isNotDestination, keyword, type KakaoPlace } from "./kakao";
import { placesEnabled } from "./places";
import { placeStatCache } from "./placeStats";
import { qualityPart } from "./score";
import { LIKE_FAMILY, foodFamily, gateReason, hasKids } from "./tasteRules";

/** 지금 장소 근처 (동선이 크게 바뀌지 않게) */
const NEAR_RADIUS = 1500;
/** 이만큼(m) 안쪽 거리 차이는 '비슷한 거리'로 보고 품질 점수로 순서를 정해요 */
export const ALT_DIST_STEP = 150;

/** 계열 → 카카오 검색어 */
const FAMILY_WORD: Record<string, string> = {
  한식: "한식", 분식: "분식", 중식: "중식", 일식: "일식", 양식: "양식", 아시안: "베트남음식", 퓨전: "퓨전요리",
  고기: "고깃집", 해산물: "해산물", 치킨: "치킨", 패스트푸드: "수제버거",
};
/** 새 계열을 고를 때 먼저 볼 순서 (흔한 것부터, 매번 조금씩 섞어요) */
const NEW_FAMILIES = ["양식", "일식", "한식", "중식", "아시안", "고기", "분식", "해산물", "퓨전", "치킨", "패스트푸드"];
/** 주변이 한식 위주여도 따로 찾아 볼 다른 나라 음식 */
const FOREIGN_FAMILIES = ["양식", "일식", "중식", "아시안"];
/**
 * 사람이 느끼는 '큰 갈래'. 고깃집·횟집·국밥집은 계열 이름은 달라도 모두 한식으로 느껴져서,
 * '새로운 맛'은 갈래가 다른 곳부터 골라요.
 */
const BROAD: Record<string, string> = { 한식: "한식", 고기: "한식", 해산물: "한식", 치킨: "간편식", 패스트푸드: "간편식" };
const broadOf = (kind: string) => BROAD[kind] ?? (NEW_FAMILIES.includes(kind) ? kind : "한식");

type Stop = AlternativesRequest["stops"][number];
type AltPick = { k: KakaoPlace; tag: string };

/**
 * 놀거리·카페를 사람이 알아보는 테마로 (카카오 분류 '문화시설'·'여행'·'스포츠시설'처럼 넓은 이름 대신).
 * 분류 전체와 이름을 함께 봐요. 위에서부터 먼저 맞는 것.
 */
const ACTIVITY_THEMES: [string, RegExp][] = [
  ["미술관·전시", /미술관|갤러리|전시|아트센터|아트스페이스/],
  ["박물관", /박물관|기념관|과학관|역사관/],
  ["공방·체험", /공방|체험|클래스|공예|도자기|향수|캔들|원데이/],
  ["서점", /서점|책방|북스|도서/],
  ["팝업·편집숍", /팝업|편집숍|쇼룸|플래그십|스토어/],
  ["빈티지·패션", /빈티지|구제|의류|패션|옷가게|신발|모자|안경|액세서리|주얼리/],
  ["소품샵", /소품|인테리어|장식|문구|잡화|생활용품|팬시|디자인|기념품|선물/],
  ["영화관", /영화|시네마|CGV|메가박스|롯데시네마/],
  ["공연", /공연|극장|씨어터|시어터|뮤지컬|연극|콘서트/],
  ["방탈출·보드게임", /방탈출|보드게임|보드카페|오락|게임|VR|만화카페|노래방|코인/],
  ["스포츠·운동", /클라이밍|볼링|당구|스크린|탁구|골프|사격|양궁|스케이트/],
  ["스파·휴식", /스파|찜질|사우나|마사지|온천/],
  ["시장 구경", /시장|마켓/],
  ["전망·야경", /전망|야경|스카이|타워/],
  ["역사·명소", /궁|고궁|문화유적|사찰|절$|성곽|향교|한옥/],
  ["골목·거리 구경", /거리|골목|길$|로데오/],
  ["공원·산책", /공원|숲|산책|둘레길|정원|수목원|식물원|호수|강변|한강|해변|산$/],
  ["사진 명소", /사진|포토|스튜디오/],
  ["테마파크·동물원", /테마파크|놀이공원|동물원|아쿠아리움|수족관|키즈/],
];
const CAFE_THEMES: [string, RegExp][] = [
  ["베이커리", /베이커리|제과|빵/],
  ["디저트", /디저트|케이크|도넛|아이스크림|젤라또|빙수|마카롱|와플/],
  ["브런치", /브런치/],
  ["로스터리·커피", /로스터리|로스팅|커피전문점|에스프레소|핸드드립/],
  ["찻집", /찻집|전통차|티룸|티하우스|차$/],
  ["북카페", /북카페|책/],
  ["갤러리카페", /갤러리/],
  ["보드게임 카페", /보드/],
  ["대형·뷰 카페", /대형|루프탑|오션|뷰/],
];
/** 테마 판정에서 넓기만 한 분류 이름 (이것만 남으면 이름으로 다시 봐요) */
const VAGUE = /^(문화시설|여행|관광명소|스포츠시설|스포츠,레저|가정,생활|쇼핑|서비스,산업|음식점|카페)$/;

export function placeTheme(k: { name: string; categoryName: string }, slot?: string): string {
  const text = `${k.categoryName} ${k.name}`;
  const rules = slot === "CAFE" ? CAFE_THEMES : ACTIVITY_THEMES;
  for (const [theme, re] of rules) if (re.test(text)) return theme;
  const short = categoryLabel(shortCategory(k.categoryName, k.name));
  if (slot === "CAFE") return "카페";
  if (short === "상점") return "구경할 가게";
  return VAGUE.test(short) ? "가볼 만한 곳" : short;
}

/** 식사는 계열, 카페·놀거리는 테마로 '종류'를 나눠요 (기타 계열은 분류로) */
function kindKey(k: KakaoPlace | { name: string; categoryName: string }, slot?: string) {
  if (slot === "MEAL") {
    const f = foodFamily(k);
    return f === "기타" ? shortCategory(k.categoryName, k.name) : f;
  }
  if (slot === "ACTIVITY" || slot === "CAFE") return placeTheme(k, slot);
  return shortCategory(k.categoryName, k.name);
}
const kindLabel = (key: string) => categoryLabel(key);

function shuffle<T>(a: T[]) {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** 한 장소의 후보 검색 (식사는 1·2순위 계열 + 주변 음식점 전체, 나머지는 같은 분류 + 주변 훑기) */
async function searchNear(key: string, stop: Stop, taste?: TasteDetail): Promise<KakaoPlace[]> {
  const { place } = stop;
  if (!place.x || !place.y) return [];
  const at = { x: place.x, y: place.y };
  const near = { ...at, radius: NEAR_RADIUS, sort: "distance" as const };
  const pet = taste?.pet === "required" ? "애견동반 " : "";
  const jobs: Promise<KakaoPlace[]>[] = [keyword(key, `${pet}${place.category}`, near)];
  if (place.slotType === "MEAL") {
    const likes = (taste?.likeFoods ?? []).slice(0, 2).map((l) => LIKE_FAMILY[l]).filter(Boolean);
    for (const fam of likes) jobs.push(keyword(key, `${pet}${FAMILY_WORD[fam] ?? fam}`, near));
    // 다른 나라 음식도 일부러 찾아요 (주변이 한식 위주면 '새로운 맛'도 결국 한식만 나오던 문제)
    for (const fam of FOREIGN_FAMILIES.filter((f) => !likes.includes(f))) jobs.push(keyword(key, `${pet}${FAMILY_WORD[fam] ?? fam}`, near));
    // 주변 음식점 전체 (여러 계열이 섞이게 3쪽)
    for (const page of [1, 2, 3]) jobs.push(category(key, "FD6", { ...at, radius: NEAR_RADIUS, page }));
  } else if (place.slotType === "CAFE" || place.kind === "cafe") {
    // 카페는 체인을 늘 빼서 남는 곳이 적어요 → 넓게, 여러 쪽 (후보가 1~2곳밖에 안 나오던 문제)
    const wide = { ...at, radius: 2000 };
    jobs.push(
      ...[1, 2, 3].map((page) => category(key, "CE7", { ...wide, page })),
      keyword(key, `${pet}카페`, { ...near, radius: 2000 }),
      keyword(key, `${pet}카페`, { ...near, radius: 2000, page: 2 }),
      keyword(key, "디저트카페", near),
      keyword(key, "베이커리카페", near),
      keyword(key, "로스터리카페", near),
      keyword(key, "브런치카페", near),
    );
  } else if (place.slotType === "BAR") {
    jobs.push(keyword(key, "술집", near), keyword(key, "와인바", near), keyword(key, "이자카야", near));
  } else {
    jobs.push(
      keyword(key, "가볼만한곳", { ...near, radius: 3000 }),
      category(key, "AT4", { ...at, radius: 3000 }),
      category(key, "CT1", { ...at, radius: 3000 }),
      keyword(key, "소품샵", near),
      keyword(key, "공원", near),
    );
  }
  const lists = await Promise.all(jobs.map((p) => p.catch(() => [] as KakaoPlace[])));
  return lists.flat();
}

/**
 * 후보를 월드컵 순서대로 골라요. 칸마다 예비 1곳(backup)을 함께 돌려줘서, 그 요일에 쉬는 곳이면 대신 써요.
 * 순수 함수 (테스트 가능). rand는 테스트에서 고정할 수 있게.
 */
export function orderAlternatives(
  stop: Pick<Stop, "place">,
  pool: KakaoPlace[],
  taste: TasteDetail | undefined,
  rand: () => number = Math.random,
  /** 품질 점수 0~1 (PlaceStat 캐시, score.ts qualityPart). 거리가 비슷하면(150m 단위) 높은 곳부터. 없으면 거리 순 그대로 */
  quality?: (k: KakaoPlace) => number,
): { main: AltPick; backup?: AltPick }[] {
  const slot = stop.place.slotType;
  const here = stop.place.x && stop.place.y ? { x: stop.place.x, y: stop.place.y } : undefined;
  const dist = (k: KakaoPlace) => (here ? haversineMeters(here, k) : 0);
  const left = [...pool].sort(
    (a, b) => (quality ? Math.round(dist(a) / ALT_DIST_STEP) - Math.round(dist(b) / ALT_DIST_STEP) || quality(b) - quality(a) : 0) || dist(a) - dist(b),
  );
  const curKey = kindKey({ name: stop.place.name, categoryName: stop.place.category }, slot);
  const takenKinds = new Set<string>();
  const takenBroad = new Set<string>();
  const out: { main: AltPick; backup?: AltPick }[] = [];

  /** 조건에 맞는 가까운 곳을 빼 와요. 후보가 넉넉할 때만 예비(쉬는 날 대신 쓸 곳)도 하나 더 */
  const take = (test: (k: KakaoPlace) => boolean, tag: (k: KakaoPlace) => string) => {
    const hit: KakaoPlace[] = [];
    const want = left.length > (ALT_COUNT - out.length) * 2 ? 2 : 1;
    for (let i = 0; i < left.length && hit.length < want; i++) {
      if (test(left[i])) {
        hit.push(left[i]);
        left.splice(i, 1);
        i--;
      }
    }
    if (!hit.length) return false;
    takenKinds.add(kindKey(hit[0], slot));
    if (slot === "MEAL") takenBroad.add(broadOf(kindKey(hit[0], slot)));
    out.push({ main: { k: hit[0], tag: tag(hit[0]) }, ...(hit[1] ? { backup: { k: hit[1], tag: tag(hit[1]) } } : {}) });
    return true;
  };
  /**
   * 아직 안 나온 새 종류 하나 (흔한 순서를 살짝 섞어서, 그 종류 중 가장 가까운 곳).
   * 식사는 큰 갈래(한식·양식·일식…)가 아직 안 나온 계열을 먼저 골라요.
   */
  const takeNew = (avoid: Set<string>, label: (kind: string) => string) => {
    let kinds = [...new Set(left.map((k) => kindKey(k, slot)))].filter((x) => !avoid.has(x) && !takenKinds.has(x));
    if (!kinds.length) return false;
    let order = kinds;
    if (slot === "MEAL") {
      const avoidBroad = new Set([...avoid].map(broadOf).concat([...takenBroad]));
      const fresh = kinds.filter((x) => !avoidBroad.has(broadOf(x)));
      if (fresh.length) kinds = fresh;
      const common = shuffle(NEW_FAMILIES.slice(0, 5)).concat(NEW_FAMILIES.slice(5));
      order = [...kinds].sort((a, b) => (common.indexOf(a) + 1 || 99) - (common.indexOf(b) + 1 || 99));
    } else {
      order = shuffle(kinds);
    }
    const kind = order[0];
    return take((k) => kindKey(k, slot) === kind, () => label(kind));
  };

  if (slot === "MEAL") {
    const likes = (taste?.likeFoods ?? []).map((l) => LIKE_FAMILY[l]).filter(Boolean).slice(0, 2);
    // 1·2순위 (좋아하는 음식이 없으면 지금 가게와 같은 계열을 1순위처럼)
    const ranks = likes.length ? likes : [curKey];
    // 지금 가게의 갈래도 '이미 나온 것'으로 쳐요 (한식 자리에서 새로운 맛이 또 한식이지 않게)
    takenBroad.add(broadOf(curKey));
    ranks.forEach((fam, i) => {
      const ok = take((k) => kindKey(k, slot) === fam, () => (likes.length ? `${i + 1}순위 · ${fam}` : `비슷한 맛 · ${fam}`));
      if (!ok) takeNew(new Set(ranks), (f) => `새로운 맛 · ${f}`);
    });
    // 3·4: 1·2순위가 아닌 새 계열
    while (out.length < ALT_COUNT - 1) {
      if (!takeNew(new Set(ranks), (f) => `새로운 맛 · ${f}`)) break;
    }
  } else {
    // 1: 비슷한 곳 (같은 분류), 2~4: 다른 분위기
    if (!take((k) => kindKey(k, slot) === curKey, (k) => `비슷한 곳 · ${kindLabel(kindKey(k, slot))}`)) takeNew(new Set(), (x) => `다른 분위기 · ${kindLabel(x)}`);
    while (out.length < ALT_COUNT - 1) {
      if (!takeNew(new Set([curKey]), (x) => `다른 분위기 · ${kindLabel(x)}`)) break;
    }
  }
  // 모자라면 남은 곳에서 가까운 순으로 채우고, 마지막 하나는 랜덤
  while (out.length < ALT_COUNT - 1 && left.length) {
    if (!take(() => true, (k) => `근처 추천 · ${kindLabel(kindKey(k, slot))}`)) break;
  }
  if (left.length) {
    const i = Math.floor(rand() * Math.min(left.length, 12));
    const [k] = left.splice(i, 1);
    const j = left.length ? Math.floor(rand() * Math.min(left.length, 12)) : -1;
    const b = j >= 0 ? left.splice(j, 1)[0] : undefined;
    const tag = (x: KakaoPlace) => `랜덤 · ${kindLabel(kindKey(x, slot))}`;
    out.push({ main: { k, tag: tag(k) }, ...(b ? { backup: { k: b, tag: tag(b) } } : {}) });
  }
  return out.slice(0, ALT_COUNT);
}

const fmtDist = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10}m` : `${(m / 1000).toFixed(1)}km`);

/** 카드 아래 한 줄 소개: AI가 이름·분류만 보고 (모르는 건 지어내지 않게), 안 되면 분류·거리로 */
async function writeBlurbs(items: { id: string; name: string; category: string }[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!items.length) return out;
  try {
    const list = items.map((p, i) => `${i + 1}. ${p.name} (${p.category})`).join("\n");
    const r = await askQuickJson<{ lines?: unknown }>(
      "너는 동네 가게를 짧게 소개하는 에디터야. 응답은 JSON 하나만.",
      `아래 가게마다 어떤 곳인지 한 줄(12~28자)로 소개해 줘.
- 이름과 분류에서 알 수 있는 것만 써. 메뉴 가격·평점·수상·'유명한' 같은 확인 안 된 말은 쓰지 마.
- "~하기 좋은 곳", "~를 파는 곳"처럼 담백하게. 이모지·따옴표·마침표 없이.
${list}
출력: {"lines":["1번 소개","2번 소개", ...]} (순서 그대로 ${items.length}개)`,
      8000,
    );
    const lines = Array.isArray(r.lines) ? r.lines : [];
    items.forEach((p, i) => {
      const t = String(lines[i] ?? "").replace(/["'.]/g, "").trim().slice(0, 40);
      if (t.length >= 4) out.set(p.id, t);
    });
  } catch (e) {
    console.warn("[alternatives] 한 줄 소개 실패", e instanceof Error ? e.message : e);
  }
  return out;
}

export async function findAlternatives(
  req: AlternativesRequest,
  taste?: TasteDetail,
): Promise<Record<string, Place[]>> {
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key) throw new Error("KAKAO_REST_API_KEY가 설정되지 않았어요");

  // 코스를 만들 때와 같은 제외 규칙 (제외 음식·술·카페 체인·음식점 체인·가게 형태)
  const found = await Promise.all(req.stops.map((s) => searchNear(key, s, taste)));
  const used = new Set(req.excludeIds.map((id) => id.replace(/^kakao-/, "")));

  // 품질 점수(동점 처리용): 캐시에 있는 구글 평점만 써요 (여기서 새로 조회하지 않아요, 없으면 중간값)
  const stats = await placeStatCache.read([...new Set(found.flat().map((k) => k.id))]);
  const quality = (k: KakaoPlace) => qualityPart(stats.get(k.id), taste?.ratingMode);

  // 검색은 장소마다 동시에, 고르기는 순서대로 (같은 매장이 두 장소의 예비안에 겹치지 않게)
  const plans = req.stops.map((stop, i) => {
    const seen = new Set<string>();
    const pool = found[i].filter((k) => {
      if (seen.has(k.id) || used.has(k.id) || !Number.isFinite(k.x) || !Number.isFinite(k.y) || isNotDestination(k)) return false;
      seen.add(k.id);
      if (stop.place.kind && k.bucket !== stop.place.kind) return false; // 식사는 식사로, 카페는 카페로
      if (stop.place.slotType && k.slot !== stop.place.slotType) return false; // 술집은 술집으로
      // 키즈카페는 아이와 함께일 때만
      if (!hasKids(taste) && /키즈/.test(`${k.categoryName} ${k.name}`)) return false;
      // 동네 체육센터·수영장·헬스장처럼 놀러 가는 곳이 아닌 시설은 빼요
      if (stop.place.slotType === "ACTIVITY" && /체육센터|체육관|수영장|헬스|피트니스|주민센터|복지관|도서관/.test(`${k.categoryName} ${k.name}`)) return false;
      return !gateReason(k, taste);
    });
    const ordered = orderAlternatives(stop, pool, taste, Math.random, quality);
    ordered.forEach((o) => {
      used.add(o.main.k.id);
      if (o.backup) used.add(o.backup.k.id);
    });
    return { stop, ordered };
  });

  const toAlt = (stop: Stop, p: AltPick): Place => {
    const place = toPlace(p.k);
    place.altTag = p.tag;
    const d = stop.place.x && stop.place.y ? haversineMeters({ x: stop.place.x, y: stop.place.y }, p.k) : undefined;
    place.blurb = `${categoryLabel(place.category)}${d !== undefined ? ` · 지금 장소에서 ${fmtDist(d)}` : ""}`;
    place.reason = undefined;
    return place;
  };

  // 영업시간 반영 (키가 있을 때만): 그 요일·시간에 쉬는 곳이면 같은 칸의 예비로
  const result: { stop: Stop; places: Place[] }[] = plans.map(({ stop, ordered }) => ({
    stop,
    places: ordered.map((o) => toAlt(stop, o.main)),
  }));
  if (placesEnabled()) {
    const all = plans.flatMap(({ stop, ordered }) => ordered.flatMap((o) => [toAlt(stop, o.main), ...(o.backup ? [toAlt(stop, o.backup)] : [])]));
    const { status } = await fillHours(all);
    const byId = new Map(all.map((p) => [p.id, p]));
    plans.forEach(({ stop, ordered }, i) => {
      const open = (p: Place | undefined): p is Place => !!p && !isOffDay(p, status.get(p.id), req.day, stop.start, stop.end);
      const spare: Place[] = [];
      result[i].places = ordered.flatMap((o) => {
        const main = byId.get(`kakao-${o.main.k.id}`)!;
        const b = o.backup && byId.get(`kakao-${o.backup.k.id}`);
        if (open(main)) {
          if (open(b)) spare.push(b);
          return [main];
        }
        return open(b) ? [b] : [];
      });
      // 쉬는 곳을 빼서 모자라면 남은 예비로 채워요
      while (result[i].places.length < ALT_COUNT && spare.length) result[i].places.push(spare.shift()!);
    });
  }

  // 한 줄 소개 (모든 장소를 한 번에)
  const blurbs = await writeBlurbs(result.flatMap((r) => r.places.map((p) => ({ id: p.id, name: p.name, category: p.category }))));
  for (const r of result) for (const p of r.places) {
    const b = blurbs.get(p.id);
    if (b) p.blurb = b;
    // 카드에 보이는 이유 줄도 같은 소개로 (예전 "'OO' 대신 갈 수 있는 근처 …" 문구 대신)
    p.reason = p.blurb;
  }
  return Object.fromEntries(result.map((r) => [r.stop.key, r.places.slice(0, ALT_COUNT)]));
}
