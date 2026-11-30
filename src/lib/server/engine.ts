/**
 * 2단계 AI 코스 생성 엔진: 카카오 로컬(실제 장소) → LLM(선정·요약) → 검증·보정 → MyCourse
 */
import { TIME_SLOTS } from "@/lib/mock";
import type { EditorStop, GenerateCourseRequest, MyCourse, Place } from "@/lib/types";
import { askCourse, buildPrompt, type AiSummary } from "./ai";
import { collectPlaces, type Bucket, type KakaoPlace } from "./kakao";
import { lookupHours, mapLimit, placesEnabled, type PlaceHours } from "./places";
import { openStatus } from "@/lib/hours";
import { stopStartTimes } from "@/lib/utils";

/** 카테고리 → 목업 사진용 이모지 */
function emojiOf(cat: string, bucket: Bucket): string {
  const rules: [RegExp, string][] = [
    [/베이커리|제과|빵/, "🥐"],
    [/디저트|케이크|아이스크림/, "🍰"],
    [/카페|커피|차$|찻집|티/, "☕"],
    [/와인/, "🍷"],
    [/맥주|호프|펍/, "🍺"],
    [/칵테일|바$|술집|이자카야|포장마차|주점/, "🍶"],
    [/일식|초밥|스시|라멘|돈까스/, "🍣"],
    [/양식|파스타|이탈리|피자|스테이크/, "🍝"],
    [/중식|중국/, "🥟"],
    [/고기|육류|삼겹|갈비|한우/, "🥩"],
    [/국밥|탕|찌개|해장/, "🍲"],
    [/회|해산물|조개|생선/, "🐟"],
    [/분식|떡볶이|김밥/, "🍢"],
    [/국수|냉면|칼국수|면/, "🍜"],
    [/버거|햄버거/, "🍔"],
    [/한식|한정식|백반/, "🍚"],
    [/공원|숲|산책|정원/, "🌳"],
    [/미술관|갤러리|전시/, "🖼️"],
    [/박물관|기념관|문화유적|고궁/, "🏛️"],
    [/사찰|절/, "⛩️"],
    [/해수욕장|해변|바다/, "🌊"],
    [/공방|체험|클래스/, "🧴"],
    [/사진|스튜디오/, "📸"],
    [/쇼핑|소품|편집숍|시장|백화점/, "🛍️"],
    [/서점|책/, "📚"],
    [/영화/, "🎬"],
  ];
  for (const [re, e] of rules) if (re.test(cat)) return e;
  return bucket === "food" ? "🍽️" : bucket === "cafe" ? "☕" : "📍";
}

function hueOf(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

function toPlace(k: KakaoPlace, s?: AiSummary): Place {
  const shortCat = k.categoryName.split(">").pop()?.trim() || k.categoryName;
  return {
    id: `kakao-${k.id}`,
    name: k.name,
    category: shortCat,
    emoji: emojiOf(k.categoryName, k.bucket),
    hue: hueOf(k.id),
    summary: [
      s?.menu?.trim() || `${shortCat} 장소예요`,
      s?.strength?.trim() || "코스 동선에 잘 맞는 곳이에요",
      s?.tip?.trim() || "방문 전 영업시간을 한 번 더 확인해 주세요",
    ],
    menuTags: [],
    spotTags: [],
    real: true,
    address: k.address,
    phone: k.phone || undefined,
    x: k.x,
    y: k.y,
    url: k.url,
  };
}

const clampStay = (n: unknown) => {
  const v = Math.round((Number(n) || 60) / 10) * 10;
  return Math.min(180, Math.max(30, v));
};

export async function generateRealCourse(req: GenerateCourseRequest): Promise<{ course: MyCourse; notices: string[] }> {
  const notices: string[] = [];
  const ts = TIME_SLOTS.find((t) => t.label === req.timeSlot) ?? TIME_SLOTS[3];

  // 1) 실제 장소 수집
  const { fixed, candidates, unresolvedMustVisit } = await collectPlaces(req);
  if (unresolvedMustVisit.length) notices.push(`'${unresolvedMustVisit.join("', '")}'은(는) 카카오맵에서 찾지 못해 빠졌어요`);

  // 2) AI 선정 — A안 3~4곳(시간대 기준), 필수 장소는 추가로 포함
  const freeStops = Math.max(2, ts.slots.length - Math.min(fixed.length, 1));
  const ai = await askCourse(buildPrompt(req, fixed, candidates, freeStops));

  // 3) 검증·보정: 목록에 있는 placeId만, 중복 없이, 예비안은 4곳 채우기
  const idMap = new Map<string, KakaoPlace>();
  fixed.forEach((p, i) => idMap.set(`F${i + 1}`, p));
  candidates.forEach((p, i) => idMap.set(`P${String(i + 1).padStart(2, "0")}`, p));
  const summaryMap = new Map(ai.summaries.map((s) => [String(s.placeId).trim(), s]));
  const summaryOf = (k: KakaoPlace) => {
    for (const [pid, p] of idMap) if (p === k) return summaryMap.get(pid);
  };

  const used = new Set<string>(); // kakao id
  const stops: EditorStop[] = [];
  let repaired = 0;

  for (const s of ai.stops) {
    const main = idMap.get(String(s.placeId).trim());
    const isFixed = !!main && fixed.includes(main);
    let a = main && !used.has(main.id) ? main : undefined;
    const altIds = (Array.isArray(s.alternatives) ? s.alternatives : []).map((x) => String(x).trim());
    let alts = altIds
      .map((id) => idMap.get(id))
      .filter((p): p is KakaoPlace => !!p && !fixed.includes(p) && !used.has(p.id));
    if (!a) {
      if (isFixed || !alts.length) {
        repaired++;
        continue;
      }
      a = alts.shift()!;
      repaired++;
    }
    used.add(a.id);
    if (isFixed) {
      stops.push({ key: a.id, options: [toPlace(a, summaryOf(a))], selected: 0, duration: clampStay(s.stayMinutes), fixed: true });
      continue;
    }
    alts = alts.filter((p, i, arr) => p.id !== a!.id && arr.findIndex((q) => q.id === p.id) === i).slice(0, 4);
    alts.forEach((p) => used.add(p.id));
    stops.push({
      key: a.id,
      options: [a, ...alts].map((p) => toPlace(p, summaryOf(p))),
      selected: 0,
      duration: clampStay(s.stayMinutes),
    });
  }

  // 필수 장소가 빠졌다면 두 번째 자리에 넣기
  for (const f of fixed) {
    if (used.has(f.id)) continue;
    used.add(f.id);
    repaired++;
    stops.splice(Math.min(1, stops.length), 0, {
      key: f.id, options: [toPlace(f, summaryOf(f))], selected: 0, duration: 60, fixed: true,
    });
  }

  // 예비안이 4곳 미만이면 같은 종류의 남은 후보로 채우기
  for (const st of stops) {
    if (st.fixed) continue;
    const aKakao = candidates.find((c) => `kakao-${c.id}` === st.options[0].id);
    const want = aKakao?.bucket;
    const pool = [...candidates.filter((c) => c.bucket === want), ...candidates.filter((c) => c.bucket !== want)];
    while (st.options.length < 5) {
      const next = pool.find((c) => !used.has(c.id));
      if (!next) break;
      used.add(next.id);
      st.options.push(toPlace(next, summaryOf(next)));
      repaired++;
    }
  }

  if (stops.filter((s) => !s.fixed).length < 2) throw new Error("AI가 고른 장소가 너무 적어요");

  // 4) 영업시간 반영 (GOOGLE_PLACES_API_KEY 가 있을 때만)
  if (placesEnabled()) {
    const refill = candidates.filter((c) => !used.has(c.id));
    notices.push(...(await applyOpeningHours(stops, req.day, ts.start, refill, candidates, summaryOf)));
  }
  if (repaired) console.warn(`[generate-course] AI 응답 보정 ${repaired}건`);

  const course: MyCourse = {
    id: `my-${Date.now()}`,
    title: req.title || `${req.region} ${req.day}요일 코스`,
    region: req.region,
    day: req.day,
    timeSlot: ts.label,
    startMin: ts.start,
    profileId: req.profileId,
    pinned: false,
    isNew: true,
    createdAt: new Date().toISOString(),
    stops,
    summary: ai.courseSummary || undefined,
    source: "ai",
  };
  return { course, notices };
}

/* ------------------------------------------------------------------ */
/*  영업시간: A~E 장소만 조회 → 그 요일 휴무·폐업은 빼고, A안이 쉬면 교체   */
/* ------------------------------------------------------------------ */

const CLOSED = new Set<PlaceHours["status"]>(["closedPermanently", "closedTemporarily"]);

async function applyOpeningHours(
  stops: EditorStop[],
  day: string,
  startMin: number,
  refillPool: KakaoPlace[],
  allCandidates: KakaoPlace[],
  summaryOf: (k: KakaoPlace) => AiSummary | undefined,
): Promise<string[]> {
  const notices: string[] = [];
  const cache = new Map<string, PlaceHours>();
  let failures = 0;
  let lastError = "";

  const lookupAll = async (places: Place[]) => {
    const todo = places.filter((p) => p.real && p.x && p.y && !cache.has(p.id));
    const results = await mapLimit(todo, 5, async (p) => {
      try {
        return await lookupHours({ name: p.name, address: p.address ?? "", x: p.x!, y: p.y! });
      } catch (e) {
        failures++;
        lastError = e instanceof Error ? e.message : String(e);
        return { status: "notFound" } as PlaceHours;
      }
    });
    todo.forEach((p, i) => {
      cache.set(p.id, results[i]);
      if (results[i].hours) p.openingHours = results[i].hours;
    });
    return todo.length;
  };

  /** 이 요일에 못 가는 곳인지 (폐업·임시휴업·정기 휴무) */
  const isOff = (p: Place, s: number, e: number) => {
    const h = cache.get(p.id);
    if (h && CLOSED.has(h.status)) return true;
    return openStatus(p, day, s, e) === "closedDay";
  };

  const total = await lookupAll(stops.flatMap((s) => s.options));
  if (total && failures === total) {
    console.error("[generate-course] 영업시간 조회 전부 실패:", lastError);
    return ["영업시간을 불러오지 못해 휴무 여부는 확인하지 못했어요"];
  }

  let times = stopStartTimes(startMin, stops);
  const takenRefill = new Set<string>();

  for (let i = 0; i < stops.length; i++) {
    const st = stops[i];
    const s0 = times[i];
    const e0 = s0 + st.duration;
    const a = st.options[0];

    if (st.fixed) {
      if (isOff(a, s0, e0)) notices.push(`필수 장소 '${a.name}'은(는) ${day}요일에 쉬는 것 같아요. 꼭 확인해 주세요`);
      continue;
    }

    // 휴무 예비안 제거 (A는 잠시 남겨 둠)
    let alts = st.options.slice(1).filter((p) => !isOff(p, s0, e0));

    // A가 쉬면 → 영업 중인 예비안으로 교체
    if (isOff(a, s0, e0)) {
      const rank = (p: Place) => ({ open: 0, unknown: 1, outsideHours: 2, closedDay: 3 })[openStatus(p, day, s0, e0)];
      alts.sort((x, y) => rank(x) - rank(y));
      const next = alts.shift();
      if (next) {
        st.options = [next, ...alts];
        notices.push(`'${a.name}'은(는) ${day}요일 휴무라 '${next.name}'(으)로 바꿨어요`);
      } else {
        st.options = [a];
        notices.push(`'${a.name}'은(는) ${day}요일 휴무로 보이는데 대신할 곳을 찾지 못했어요`);
      }
    } else {
      // A가 영업시간 밖이고 그 시간에 여는 예비안이 있으면 그쪽을 A로
      if (openStatus(a, day, s0, e0) === "outsideHours") {
        const idx = alts.findIndex((p) => openStatus(p, day, s0, e0) === "open");
        if (idx >= 0) {
          const [better] = alts.splice(idx, 1);
          alts = [a, ...alts];
          st.options = [better, ...alts];
          notices.push(`'${a.name}'은(는) 그 시간에 문을 닫아서 '${better.name}'을(를) 먼저 추천했어요`);
          continue;
        }
      }
      st.options = [a, ...alts];
    }

    // 빠진 예비안 다시 채우기 (같은 종류 우선, 한 번만 조회)
    const missing = 5 - st.options.length;
    if (missing > 0) {
      const bucketOfA = allCandidates.find((k) => `kakao-${k.id}` === st.options[0].id)?.bucket;
      const pool = refillPool
        .filter((k) => !takenRefill.has(k.id))
        .sort((x, y) => Number(y.bucket === bucketOfA) - Number(x.bucket === bucketOfA))
        .slice(0, missing + 2);
      const extra = pool.map((k) => toPlace(k, summaryOf(k)));
      await lookupAll(extra);
      for (const p of extra) {
        if (st.options.length >= 5) break;
        if (isOff(p, s0, e0)) continue;
        st.options.push(p);
      }
      pool.forEach((k) => takenRefill.add(k.id));
    }
    times = stopStartTimes(startMin, stops);
  }
  return notices;
}
