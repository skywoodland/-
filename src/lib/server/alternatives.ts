/**
 * 예비안 B~E 찾기 (코스를 먼저 보여 준 뒤 백그라운드로 호출). 서버 전용.
 * AI를 쓰지 않고, 지금 A안 근처에서 같은 종류의 실제 매장을 카카오 로컬로 찾아요.
 */
import type { TasteDetail } from "@/lib/taste";
import type { AlternativesRequest, Place } from "@/lib/types";
import { openStatus } from "@/lib/hours";
import { fillHours, isOffDay, toPlace } from "./engine";
import { isNotDestination, keyword, type Bucket, type KakaoPlace } from "./kakao";
import { placesEnabled } from "./places";
import { avoidHit, isDrinkPlace, noDrinks, radiusOf } from "./tasteRules";

const WANT = 4;
/** A안 바로 근처 (동선이 크게 바뀌지 않게) */
const NEAR_RADIUS = 1500;
const BROAD_WORD: Record<Bucket, string> = { food: "맛집", cafe: "카페", play: "가볼만한곳" };

type Stop = AlternativesRequest["stops"][number];

/** 한 장소의 예비안 후보 검색 (가까운 순) */
async function searchNear(key: string, stop: Stop, taste?: TasteDetail): Promise<KakaoPlace[]> {
  const { place } = stop;
  if (!place.x || !place.y) return [];
  const pet = taste?.pet === "required" ? "애견동반 " : "";
  const near = { x: place.x, y: place.y, sort: "distance" as const };
  const searches: Promise<KakaoPlace[]>[] = [];
  if (pet) searches.push(keyword(key, `${pet}${place.category}`, { ...near, radius: NEAR_RADIUS }));
  searches.push(keyword(key, place.category, { ...near, radius: NEAR_RADIUS }));
  if (place.kind) searches.push(keyword(key, BROAD_WORD[place.kind], { ...near, radius: Math.max(NEAR_RADIUS, radiusOf(taste)) }));
  const lists = await Promise.all(searches.map((p) => p.catch(() => [] as KakaoPlace[])));
  return lists.flat();
}

export async function findAlternatives(
  req: AlternativesRequest,
  taste?: TasteDetail,
): Promise<Record<string, Place[]>> {
  const key = process.env.KAKAO_REST_API_KEY;
  if (!key) throw new Error("KAKAO_REST_API_KEY가 설정되지 않았어요");

  const avoid = taste?.avoidFoods ?? [];
  const noDrink = noDrinks(taste);
  const blocked = (p: KakaoPlace) => (avoid.length > 0 && !!avoidHit(p, avoid)) || (noDrink && isDrinkPlace(p));

  // 검색은 장소마다 동시에, 고르기는 순서대로 (같은 매장이 두 장소의 예비안에 겹치지 않게)
  const found = await Promise.all(req.stops.map((s) => searchNear(key, s, taste)));
  const used = new Set(req.excludeIds.map((id) => id.replace(/^kakao-/, "")));
  const picked: { stop: Stop; places: Place[] }[] = req.stops.map((stop, i) => {
    const out: Place[] = [];
    for (const k of found[i]) {
      if (out.length >= WANT + 3) break; // 영업시간으로 몇 곳 빠질 수 있어 조금 넉넉히
      if (used.has(k.id) || !Number.isFinite(k.x) || !Number.isFinite(k.y) || isNotDestination(k)) continue;
      if (stop.place.kind && k.bucket !== stop.place.kind) continue; // 식사는 식사로, 카페는 카페로
      if (stop.place.slotType && k.slot !== stop.place.slotType) continue; // 술집은 술집으로 (식당과 섞이지 않게)
      if (blocked(k)) continue;
      used.add(k.id);
      const p = toPlace(k);
      p.reason = `'${stop.place.name}' 대신 갈 수 있는 근처 ${p.category}예요. 동선이 거의 그대로예요.`;
      out.push(p);
    }
    return { stop, places: out };
  });

  // 영업시간 반영 (키가 있을 때만): 그 요일에 쉬는 곳은 빼고, 그 시간에 여는 곳을 앞으로
  if (placesEnabled()) {
    const all = picked.flatMap((p) => p.places);
    const { status } = await fillHours(all);
    for (const p of picked) {
      const { start, end } = p.stop;
      const rank = (x: Place) => ({ open: 0, unknown: 1, outsideHours: 2, closedDay: 3 })[openStatus(x, req.day, start, end)];
      p.places = p.places
        .filter((x) => !isOffDay(x, status.get(x.id), req.day, start, end))
        .sort((a, b) => rank(a) - rank(b));
    }
  }

  return Object.fromEntries(picked.map((p) => [p.stop.key, p.places.slice(0, WANT)]));
}
