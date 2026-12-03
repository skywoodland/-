/**
 * LLM 호출 (기본 OpenAI → Gemini → Groq 순, 키가 있는 것만). 서버 전용.
 * 실제 매장 목록(카카오 로컬 결과)만 넘기고, 반드시 JSON으로 받습니다.
 */
import type { GenerateCourseRequest } from "@/lib/types";
import type { KakaoPlace } from "./kakao";
import { CourseGenError } from "./errors";
import { activityKind, tastePromptLines } from "./tasteRules";
import { STAY_RANGES, blueprintText, slotText, type Blueprint } from "./blueprint";
import type { Shortlist } from "./score";
import type { NoteHint } from "./mixNote";
import { shuffle, type Rng } from "./rng";
import { haversineMeters, moveModeLabel, type MoveContext } from "@/lib/itinerary";

export interface AiStop {
  /** 카카오 장소 id (목록에 있는 것만) */
  id: string;
  fixed: boolean;
  /** 방문 시간대 "HH:MM ~ HH:MM" (24시간제) */
  timeRange: string;
  /** 총 체류 시간(분): 웨이팅·음식 대기 + 식사/체류 + 여유 */
  stayMinutes: number;
  /** 웨이팅·음식(음료) 대기 시간(분) */
  waitMinutes: number;
  /** 예: "웨이팅·음식 대기 약 20분 + 식사 50분 + 여유 20분" */
  timeBreakdown: string;
  /** 예전 응답 형식 (timeRange 대신) */
  recommendedTime?: string;
}
export interface AiSummary {
  id: string;
  /** 이 사용자의 취향 중 무엇 때문에 이 장소를 골랐는지 (1~2문장) */
  reason: string;
  menu: string;
  strength: string;
  tip: string;
}
export interface AiCourse {
  courseSummary: string;
  stops: AiStop[];
  summaries: AiSummary[];
}

/** API 에러 본문에서 사람이 읽을 메시지만 꺼내기 */
async function apiErrorText(res: Response) {
  const body = await res.text().catch(() => "");
  try {
    const j = JSON.parse(body);
    return String(j?.error?.message ?? j?.message ?? body).slice(0, 240);
  } catch {
    return body.slice(0, 240);
  }
}

/** AI 한 번 호출의 최대 대기 시간 (남은 시간이 더 짧으면 그만큼만 기다려요) */
const CALL_TIMEOUT_MS = 40000;

/**
 * deadline(ms 시각)까지 남은 시간 안에서만 기다립니다.
 * 서버 함수 제한(60초)에 걸려 통째로 끊기기 전에 우리 쪽에서 먼저 끝내고 "다시 시도"를 알리기 위해서예요.
 */
async function post(url: string, init: RequestInit, label: string, deadline: number): Promise<Response> {
  const left = Math.min(CALL_TIMEOUT_MS, deadline - Date.now());
  if (left < 3000) {
    throw new CourseGenError("AI_BUSY", `${label}를 기다릴 시간이 남지 않았어요`, 503);
  }
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(left) });
  } catch (e) {
    const timeout = e instanceof Error && e.name === "TimeoutError";
    if (timeout) {
      // 시간 초과는 붐빈 것과 같게 다뤄요 → 다음 AI로 넘어가거나, 화면이 잠시 뒤 다시 요청
      throw new CourseGenError("AI_BUSY", `${label} 응답이 ${Math.round(left / 1000)}초 안에 오지 않았어요`, 503, String(e));
    }
    throw new CourseGenError("AI_API", `${label}에 연결하지 못했어요`, 504, String(e));
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type AiProviderName = "gemini" | "groq" | "openai";

const PROVIDER_KEYS: Record<AiProviderName, string> = {
  gemini: "GEMINI_API_KEY",
  groq: "GROQ_API_KEY",
  openai: "OPENAI_API_KEY",
};

/**
 * 키가 있는 AI를 시도 순서대로. 기본 OpenAI → Gemini → Groq,
 * AI_PROVIDER=groq 처럼 지정하면 그 AI를 맨 앞으로 올립니다.
 * 앞의 AI가 붐비거나 시간 안에 답하지 않으면(AI_BUSY) 다음 AI로 넘어갑니다.
 */
export function aiProviders(): AiProviderName[] {
  const order: AiProviderName[] = ["openai", "gemini", "groq"];
  const forced = process.env.AI_PROVIDER?.toLowerCase() as AiProviderName | undefined;
  if (forced && order.includes(forced)) order.sort((a, b) => (a === forced ? -1 : b === forced ? 1 : 0));
  return order.filter((p) => !!process.env[PROVIDER_KEYS[p]]);
}

export function aiProvider(): AiProviderName | null {
  return aiProviders()[0] ?? null;
}

/* ------------------------------ 프롬프트 ------------------------------ */

const SYSTEM = `너는 한국 하루 코스를 짜는 '맘대로'의 코스 플래너야.
절대 규칙: 반드시 사용자가 준 [실제 매장 목록]에 있는 id 중에서만 골라야 해.
목록에 없는 매장, 목록에 없는 id, 지어낸 이름은 절대 쓰지 마. 이 규칙을 어기면 응답 전체가 버려져.
응답은 지정된 JSON 하나만 출력하고, 설명·마크다운·코드블록은 쓰지 마.`;

/** AI에 보여 줄 후보 순서: 시드로 섞어요 (검색 순위·분류 순서가 그대로 보이면 AI가 앞쪽을 비슷하게 골라요) */
export function promptOrder<T>(candidates: T[], rng?: Rng): T[] {
  return rng ? shuffle(candidates, rng) : candidates;
}

export interface PromptTravel {
  ctx: MoveContext;
  /** 연달아 가는 두 장소 사이 최대 직선거리(m) */
  maxHopMeters: number;
  /** 거리 계산 기준점 (필수 장소 또는 지역 중심) */
  origin?: { x: number; y: number };
}

export function buildPrompt(
  req: GenerateCourseRequest,
  fixed: KakaoPlace[],
  candidates: KakaoPlace[],
  blueprint: Blueprint,
  startHHMM: string,
  endHHMM: string,
  travel: PromptTravel,
  hint?: NoteHint,
  /** 후보 목록을 섞을 시드 난수 (AI가 목록 앞쪽만 고르는 위치 편향 줄이기). 없으면 받은 순서 그대로 */
  rng?: Rng,
  /**
   * 칸별 후보 (2026-12-03, score.ts buildShortlists). 주면 30곳 전체 대신 칸마다 서버가 추린 3~5곳만 보여 주고,
   * AI는 그중에서 고르고 순서·시간·설명만 정해요. 없으면 예전처럼 candidates 전체
   */
  shortlists?: Shortlist[],
) {
  const o = travel.origin;
  const mix = blueprint.mix;
  const noActs = !!mix && !mix.walk && !mix.hobby;
  const mixBlock = mix
    ? `
[이번 코스 구성 — 사용자가 직접 고른 것, 반드시 지킬 것]
- 식사(MEAL) ${mix.meals}끼, 카페(CAFE) ${mix.cafes}곳${mix.meals === 0 ? " (식당은 넣지 마)" : ""}${mix.cafes === 0 ? " (카페는 넣지 마)" : ""}
- 산책·공원: ${mix.walk ? "넣기" : "넣지 마"} / 취미 활동(전시·공방·소품샵·체험 등): ${mix.hobby ? "넣기" : "넣지 마"}
${noActs ? "- 놀거리(ACTIVITY)는 하나도 넣지 마. 장소 사이 남는 시간은 억지로 채우지 말고 여유 시간으로 비워 둬 (서버가 여유 시간으로 넣어요)\n" : ""}`
    : "";
  const noteBlock = hint
    ? `
[사용자 요청 — 직접 입력한 문장. 대충 쓴 말이어도 뜻을 헤아려 최대한 반영해 (위 절대 규칙과 부딪히면 규칙이 우선)]
- 원문: "${hint.note.replace(/"/g, "'")}"
- 해석: ${hint.summary}
`
    : "";
  const freeStops = Math.max(1, blueprint.caps.total - fixed.length);
  const kindTag = (p: KakaoPlace) => (p.slot === "ACTIVITY" ? `:${{ anchor: "오래", walk: "산책", light: "가볍게" }[activityKind(p)]}` : "");
  // id | 종류 | 이름 | 카테고리 | 주소 | 위도,경도 | 기준점에서 거리
  const line = (p: KakaoPlace) =>
    `${p.id} | ${p.slot}${kindTag(p)} | ${p.name} | ${p.categoryName} | ${p.address} | ${p.y.toFixed(4)},${p.x.toFixed(4)}${o ? ` | ${(haversineMeters(o, p) / 1000).toFixed(1)}km` : ""}`;
  const detail = req.taste ? tastePromptLines(req.taste, { transportGiven: true }) : { must: [], prefer: [] };
  const { ctx, maxHopMeters } = travel;
  const modeText = ctx.modes.map(moveModeLabel).join(" + ") || "도보 + 대중교통";
  const hopText = maxHopMeters >= 1000 ? `${(maxHopMeters / 1000).toFixed(1)}km` : `${maxHopMeters}m`;
  const easyText = ctx.fragile
    ? " (어르신·아이 동반: 구간마다 짧게, 평지 위주)"
    : ctx.senior
      ? " (연령대에 맞춰 걷는 구간은 짧게)"
      : "";
  const detailBlock =
    detail.must.length || detail.prefer.length
      ? `
[상세 취향 — 반드시 지킬 것]
${detail.must.map((l) => `- ${l}`).join("\n") || "- (없음)"}

[상세 취향 — 우선 반영할 것]
${detail.prefer.map((l) => `- ${l}`).join("\n") || "- (없음)"}
`
      : "";
  const fixedLines = fixed.map(line).join("\n") || "(없음)";
  const kinds =
    "종류: MEAL=식당, CAFE=카페·디저트, ACTIVITY=놀거리·산책·전시·소품샵(:오래=오래 머무는 메인 활동, :산책=산책·공원·야경, :가볍게=가볍게 둘러보기), BAR=술집";
  const head = "(id | 종류 | 이름 | 카테고리 | 주소 | 위도,경도 | 기준점 거리) — 카카오맵에서 검색한 실제 매장";
  const listBlock = shortlists?.length
    ? [
        `[실제 매장 목록 — 칸별 후보] ${head}`,
        "서버가 취향·평점·동선을 보고 칸마다 후보를 추렸어. 각 칸은 그 칸 후보 중 하나로 채워 (동선이 더 좋으면 다른 칸의 같은 종류 후보를 써도 돼).",
        kinds,
        ...shortlists.map(
          (s, i) =>
            `칸 ${i + 1}. ${slotText(s.slot)}\n${s.places.length ? promptOrder(s.places, rng).map(line).join("\n") : "(후보 없음 — 이 칸은 비워 둬)"}`,
        ),
      ].join("\n")
    : [`[실제 매장 목록] ${head}`, kinds, ...promptOrder(candidates, rng).map(line)].join("\n");

  return `[사용자 조건]
- 프로필: ${req.profileName}
- 취향 카드: ${req.tasteCards.join(", ") || "(없음)"}
- 코스 제목: ${req.title}
- 지역: ${req.region}
- 요일: ${req.day}요일
- 시간대: ${req.timeSlot} (첫 장소는 ${startHHMM}에 시작, 마지막 장소는 ${endHHMM} 무렵에 끝)
${detailBlock}${mixBlock}${noteBlock}
[이동 조건]
- 주 이동 수단: ${modeText}${easyText}
- 연달아 가는 두 장소 사이 직선거리는 ${hopText} 이내로 (위도·경도로 확인)

[필수 방문 장소] (id | 종류 | 이름 | 카테고리 | 주소 | 위도,경도 | 기준점 거리) — 모두 fixed=true로 반드시 포함
${fixedLines}

${listBlock}

[코스 뼈대 — 서버가 시간대에 맞춰 미리 정한 칸. 이 순서·종류대로 채워]
${blueprintText(blueprint)}
- 식사(MEAL)는 최대 ${blueprint.caps.meal}끼, 카페(CAFE)는 최대 ${blueprint.caps.cafe}곳, 술집(BAR)은 최대 ${blueprint.caps.bar}곳, 전체는 최대 ${blueprint.caps.total}곳 (필수 장소 포함).
  이 수를 넘기면 서버가 강제로 바꾸니, 남는 시간은 장소를 늘리지 말고 ${noActs ? "넉넉한 체류 시간과 여유 시간으로" : "오래 머무는 ACTIVITY와 넉넉한 체류 시간으로"} 채워.
- 필수 방문 장소는 같은 종류의 칸에 넣어 (예: 필수 장소가 식당이면 MEAL 칸 하나를 그 장소로).

[상식 — 절대 규칙]
- MEAL 연속 금지, 두 식사 시작 간격은 최소 3시간 30분. CAFE도 연달아 넣지 마.
- 점심과 저녁은 서로 다른 음식 계열로 (예: 점심 국밥이면 저녁은 한식 말고 파스타·일식 등).
- 시간대와 장소 성격을 맞춰: 술집·바는 18시 이후 마지막에만, 미술관·박물관은 17시 전에 시작, 카페는 21시 전에(24시 카페 제외),
  아침 이른 시간(09시 전)은 공원·산책·베이커리, 늦은 밤은 야경·산책. 오전 10시 칵테일바, 밤 9시 미술관 같은 배치는 절대 안 돼.
- 식사는 점심 11:30~14:00, 저녁 17:00~19:00 사이에 시작해 (뼈대에 그 밖의 시각 MEAL 칸이 있으면 사용자가 직접 정한 것이니 그 칸만 예외). 점심 15:30, 저녁 16:00·20:00 같은 배치 금지.
- 종류별 현실적인 체류 시간(분): 식사 ${STAY_RANGES.meal.join("~")}(아침 ${STAY_RANGES.breakfast.join("~")}), 카페 ${STAY_RANGES.cafe.join("~")},
  소품샵·서점 등 가볍게 ${STAY_RANGES.light.join("~")}, 산책·공원 ${STAY_RANGES.walk.join("~")}, 전시·공방·영화·스파 등 ${STAY_RANGES.anchor.join("~")}, 술집 ${STAY_RANGES.bar.join("~")}.
  카페 3시간, 식사 20분 같은 억지 시간은 금지.

[동선 — 절대 규칙]
- 위도·경도를 보고 지그재그로 왔다 갔다 하지 말고, 한 방향으로 자연스럽게 이어지는 순서로 골라.
- 연달아 가는 두 장소 사이는 직선거리 ${hopText} 이내. 기준점 거리가 비슷한 곳끼리 묶고, 멀리 떨어진 곳 하나만 튀지 않게.

[할 일]
1. 반드시 제공된 리스트의 id 중에서만 A안 ${freeStops}곳(fixed=false)을 골라. 리스트에 없는 매장은 절대 지어내지 마.
   필수 방문 장소는 이 ${freeStops}곳과 별도로 fixed=true인 stop으로 모두 넣고, 동선이 자연스러운 자리에 배치해.
   (총 stop 수 = ${freeStops} + 필수 방문 장소 수). [코스 뼈대]의 칸 순서를 따르고, ${startHHMM}~${endHHMM} 안에서 자연스럽게 이어서 짜.
   stops는 방문 순서대로 정렬하고, 취향 카드·상세 취향에 맞는 곳을 우선해.
   [상세 취향 — 반드시 지킬 것]이 있으면 모든 장소가 그 조건을 지켜야 해. 같은 id는 한 번만.
2. 시간은 현실적으로 계산해:
   - timeRange: 방문 시간대 "HH:MM ~ HH:MM"(24시간제). 다음 장소와의 사이에는 거리에 맞는 이동 시간을 비워 둬.
   - stayMinutes: 총 체류 시간(분, 위 종류별 범위 안). waitMinutes: 웨이팅·음식(음료) 대기 시간(분).
   - timeBreakdown: 웨이팅, 음식 나오는 시간, 식사/체류 시간을 고려한 한 줄 안내. stayMinutes와 합이 맞아야 해.
     예) MEAL "웨이팅·음식 대기 약 20분 + 식사 50분 + 여유 20분", CAFE "커피 주문 및 대화·휴식 약 1시간 20분", ACTIVITY "전시 관람 약 1시간 + 굿즈숍 20분"
   - 인기 맛집이거나 점심(12~13시)·저녁(18~19시) 붐비는 시간의 MEAL은 웨이팅 버퍼를 넉넉히(25~40분) 잡아. 한산한 시간은 10~15분.
3. 요일: 영업시간 데이터는 없으니 ${req.day}요일에 흔히 쉬는 곳(예: 국공립 박물관·미술관 월요일 휴관)은 피하고, 애매하면 tip에 "방문 전 영업일을 확인하세요"를 넣어.
4. 예비안(다른 장소 후보)은 따로 찾으니 고르지 마.
5. summaries: stops의 id마다 하나씩만. 자연스러운 한국어 존댓말 한 문장씩, 짧게.
   - reason: 이 장소를 코스에 넣은 이유를 1~2문장(60자 안팎)으로. 반드시 이 사용자의 구체적인 취향(함께하는 사람, 연령대, 밸런스 게임 선택, 좋아하는 음식·활동, 예산, 이동 수단 등)이나 동선·시간대 중 무엇과 맞는지 짚어서.
     예) "연인과 조용한 곳을 고르셔서, 대화하기 좋은 아늑한 좌석의 카페로 골랐어요." / "점심 시간대라 1등으로 고른 일식 맛집 중 다음 장소와 가장 가까운 곳이에요."
   - menu: 대표 메뉴나 즐길 거리 (이름·카테고리로 추정하는 것이니 "~가 주력인 곳이에요"처럼 단정하지 말 것)
   - strength: 이 사용자 취향에 맞는 핵심 장점
   - tip: 방문 팁 (추천 시간, 웨이팅, 예약, 휴무 확인 등)
6. courseSummary: 코스 전체를 한 문장으로 소개.`;
}

/* ------------------------------ 스키마 ------------------------------ */

const S = (type: string, extra: object = {}) => ({ type, ...extra });

/** OpenAI strict JSON schema */
const JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["courseSummary", "stops", "summaries"],
  properties: {
    courseSummary: S("string"),
    stops: S("array", {
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "fixed", "timeRange", "stayMinutes", "waitMinutes", "timeBreakdown"],
        properties: {
          id: S("string"),
          fixed: S("boolean"),
          timeRange: S("string"),
          stayMinutes: S("integer"),
          waitMinutes: S("integer"),
          timeBreakdown: S("string"),
        },
      },
    }),
    summaries: S("array", {
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "reason", "menu", "strength", "tip"],
        properties: { id: S("string"), reason: S("string"), menu: S("string"), strength: S("string"), tip: S("string") },
      },
    }),
  },
};

/** Gemini responseSchema (OpenAPI 부분집합: additionalProperties 미지원) */
function toGeminiSchema(s: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === "additionalProperties") continue;
    if (k === "type") out.type = String(v).toUpperCase();
    else if (k === "properties")
      out.properties = Object.fromEntries(
        Object.entries(v as Record<string, Record<string, unknown>>).map(([pk, pv]) => [pk, toGeminiSchema(pv)]),
      );
    else if (k === "items") out.items = toGeminiSchema(v as Record<string, unknown>);
    else out[k] = v;
  }
  return out;
}

/* ------------------------------ 호출 ------------------------------ */

const GEMINI_DEFAULT_MODEL = "gemini-3.8-flash";
const TRANSIENT = new Set([429, 500, 503]);
/** 한 번 찾아낸 사용 가능 모델은 서버가 살아 있는 동안 재사용 */
let geminiResolvedModel: string | null = null;

/**
 * 모델이 없어졌을 때(404) 쓸 모델 찾기:
 * 1) 에러 문구에 Google이 추천한 모델 이름이 있으면 그걸로
 * 2) 없으면 모델 목록(ListModels)에서 generateContent를 지원하는 최신 flash 모델
 */
async function findGeminiModel(base: string, errorText: string, exclude: string[]): Promise<string | null> {
  const suggested = errorText.match(/use\s+models\/([\w.-]+)/i)?.[1];
  if (suggested && !exclude.includes(suggested)) return suggested;
  try {
    const res = await fetch(`${base}/v1beta/models?pageSize=200`, {
      headers: { "x-goog-api-key": process.env.GEMINI_API_KEY! },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
    const names = (json.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
      .map((m) => m.name.replace(/^models\//, ""))
      .filter((n) => /^gemini-[\d.]+-flash(-lite)?$/.test(n) && !exclude.includes(n));
    const ver = (n: string) => n.match(/gemini-([\d.]+)/)![1].split(".").map(Number);
    names.sort((a, b) => {
      // lite 는 뒤로 (정식 flash 우선)
      if (a.endsWith("-lite") !== b.endsWith("-lite")) return a.endsWith("-lite") ? 1 : -1;
      const [x, y] = [ver(a), ver(b)];
      for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
      return 0;
    });
    return names[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * 코스 짜기는 깊게 생각할 일이 아니라서 '생각 단계'를 최소로 줄여 답을 빨리 받아요.
 * 모델 세대마다 설정 이름이 달라요 (2.5: thinkingBudget, 3 이상: thinkingLevel).
 */
function geminiThinking(model: string): Record<string, unknown> | undefined {
  if (/^gemini-2\.5-flash/.test(model)) return { thinkingBudget: 0 };
  const major = Number(model.match(/^gemini-(\d+)/)?.[1] ?? 0);
  if (major >= 3) return { thinkingLevel: "low" };
  return undefined;
}

/** 이 모델이 생각 설정을 거부한 적 있으면 다시 넣지 않아요 */
const geminiNoThinking = new Set<string>();

async function callGemini(prompt: string, deadline: number): Promise<string> {
  const base = process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com";
  let model = geminiResolvedModel || process.env.GEMINI_MODEL || GEMINI_DEFAULT_MODEL;
  const bodyFor = (m: string) => {
    const thinkingConfig = geminiNoThinking.has(m) ? undefined : geminiThinking(m);
    return JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.6,
        responseMimeType: "application/json",
        responseSchema: toGeminiSchema(JSON_SCHEMA),
        ...(thinkingConfig ? { thinkingConfig } : {}),
      },
    });
  };
  const send = async (m: string) => {
    const req = () =>
      post(`${base}/v1beta/models/${m}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
        body: bodyFor(m),
      }, "Gemini API", deadline);
    const r = await req();
    // 생각 설정을 모르는 모델이면 설정을 빼고 한 번 더
    if (r.status === 400 && !geminiNoThinking.has(m) && geminiThinking(m)) {
      const err = await apiErrorText(r.clone());
      if (/thinking/i.test(err)) {
        console.warn(`[generate-course] Gemini '${m}'이(가) 생각 설정을 받지 않아 빼고 다시 보내요`);
        geminiNoThinking.add(m);
        return req();
      }
    }
    return r;
  };

  /** 일시적 과부하(503)·한도(429)·서버 오류(500)는 잠깐 쉬었다가 한 번 더 */
  const sendWithRetry = async (m: string) => {
    let r = await send(m);
    if (TRANSIENT.has(r.status)) {
      console.warn(`[generate-course] Gemini ${r.status} (${m}) → 2초 뒤 재시도`);
      await sleep(2000);
      r = await send(m);
    }
    return r;
  };

  // 붐비거나 종료된 모델이면 다른 모델로 최대 3개까지 돌려 가며 시도
  // (서버 한 번 호출은 짧게 끝내고, 길게 기다리는 재시도는 화면 쪽에서 반복합니다)
  const tried = [model];
  let cacheable = true; // 붐벼서 잠깐 바꾼 모델은 기억하지 않음
  let res = await sendWithRetry(model);
  while ((res.status === 404 || TRANSIENT.has(res.status)) && tried.length < 3) {
    const status = res.status;
    const errText = await apiErrorText(res);
    const envFallback = process.env.GEMINI_FALLBACK_MODEL;
    const next =
      envFallback && !tried.includes(envFallback) ? envFallback : await findGeminiModel(base, status === 404 ? errText : "", tried);
    if (!next) {
      if (status === 404) {
        throw new CourseGenError("AI_API", `Gemini 모델 '${model}'을(를) 쓸 수 없어요: ${errText}. GEMINI_MODEL 환경변수로 모델 이름을 지정해 주세요.`, 502);
      }
      break;
    }
    console.warn(`[generate-course] Gemini '${model}' ${status} → '${next}'로 전환`);
    if (status !== 404) cacheable = false;
    model = next;
    tried.push(next);
    res = await sendWithRetry(model);
  }
  if (!res.ok) {
    if (TRANSIENT.has(res.status)) {
      throw new CourseGenError(
        "AI_BUSY",
        `Gemini 서버가 붐벼요 (${res.status}, 모델 ${tried.join(" → ")})`,
        503,
      );
    }
    const hint = res.status === 400 || res.status === 403 ? " GEMINI_API_KEY가 올바른지 확인해 주세요." : "";
    throw new CourseGenError("AI_API", `Gemini API 오류 (${res.status}, 모델 ${model}): ${(await apiErrorText(res)).replace(/[.\s]+$/, "")}.${hint}`, 502);
  }
  if (cacheable) geminiResolvedModel = model;
  const json = await res.json();
  const text = json?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("");
  if (!text) throw new CourseGenError("AI_API", "Gemini 응답이 비어 있어요 (안전 필터 또는 사용량 한도일 수 있어요)", 502);
  return text;
}

async function callOpenAI(prompt: string, deadline: number): Promise<string> {
  const base = process.env.OPENAI_BASE_URL || "https://api.openai.com";
  const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";
  // 추론 모델(o 시리즈·gpt-5 계열)은 temperature를 받지 않고, 생각을 최소로 줄여 빨리 답하게 해요
  const reasoning = /^(o\d|gpt-5)/.test(model);
  const send = () =>
    post(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model,
        ...(reasoning ? { reasoning_effort: "low" } : { temperature: 0.6 }),
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: prompt },
        ],
        response_format: { type: "json_schema", json_schema: { name: "course", strict: true, schema: JSON_SCHEMA } },
      }),
    }, "OpenAI API", deadline);
  let res = await send();
  if (TRANSIENT.has(res.status)) {
    console.warn(`[generate-course] OpenAI ${res.status} (${model}) → 2초 뒤 재시도`);
    await sleep(2000);
    res = await send();
  }
  if (!res.ok) {
    if (TRANSIENT.has(res.status)) {
      // 붐비면 다음 AI(Gemini → Groq)로 넘어가요
      throw new CourseGenError("AI_BUSY", `OpenAI 서버가 붐비거나 사용량 한도에 걸렸어요 (${res.status}, 모델 ${model})`, 503);
    }
    const hint = res.status === 401 ? " OPENAI_API_KEY가 올바른지 확인해 주세요." : "";
    throw new CourseGenError("AI_API", `OpenAI API 오류 (${res.status}): ${(await apiErrorText(res)).replace(/[.\s]+$/, "")}.${hint}`, 502);
  }
  const json = await res.json();
  const text = json?.choices?.[0]?.message?.content;
  if (!text) throw new CourseGenError("AI_API", "OpenAI 응답이 비어 있어요", 502);
  return text;
}

/* ------------------------------ Groq ------------------------------ */

const GROQ_DEFAULT_MODEL = "openai/gpt-oss-120b";
let groqResolvedModel: string | null = null;

/** json_object 모드일 때 프롬프트 끝에 붙이는 출력 형식 */
const JSON_SHAPE = `

[출력 JSON 형식] 아래 모양의 JSON 객체 하나만 출력해.
{"courseSummary":"...","stops":[{"id":"목록의 id","fixed":false,"timeRange":"HH:MM ~ HH:MM","stayMinutes":90,"waitMinutes":20,"timeBreakdown":"..."}],"summaries":[{"id":"목록의 id","reason":"...","menu":"...","strength":"...","tip":"..."}]}`;

/** 모델이 없어졌을 때 Groq 모델 목록에서 대신 쓸 큰 대화 모델 찾기 */
async function findGroqModel(base: string, exclude: string[]): Promise<string | null> {
  try {
    const res = await fetch(`${base}/openai/v1/models`, {
      headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: { id: string; active?: boolean }[] };
    const ids = (json.data ?? [])
      .filter((m) => m.active !== false)
      .map((m) => m.id)
      .filter((id) => !exclude.includes(id) && !/whisper|guard|tts|playai|orpheus|embed|prompt/i.test(id));
    const rank = (id: string) =>
      /gpt-oss-120b/.test(id) ? 0 : /llama-3\.3-70b/.test(id) ? 1 : /gpt-oss/.test(id) ? 2 : /70b|maverick|kimi|qwen/i.test(id) ? 3 : 9;
    ids.sort((a, b) => rank(a) - rank(b));
    return ids.find((id) => rank(id) < 9) ?? null;
  } catch {
    return null;
  }
}

async function callGroq(prompt: string, deadline: number): Promise<string> {
  const base = process.env.GROQ_BASE_URL || "https://api.groq.com";
  let model = groqResolvedModel || process.env.GROQ_MODEL || GROQ_DEFAULT_MODEL;
  const send = (m: string) => {
    // gpt-oss 계열은 엄격한 JSON 스키마를 지원하고, 나머지는 JSON 모드 + 형식 안내로
    const strict = m.startsWith("openai/gpt-oss");
    return post(`${base}/openai/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
      body: JSON.stringify({
        model: m,
        temperature: 0.6,
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: strict ? prompt : prompt + JSON_SHAPE },
        ],
        response_format: strict
          ? { type: "json_schema", json_schema: { name: "course", strict: true, schema: JSON_SCHEMA } }
          : { type: "json_object" },
      }),
    }, "Groq API", deadline);
  };

  const tried = [model];
  let res = await send(model);
  if (TRANSIENT.has(res.status)) {
    console.warn(`[generate-course] Groq ${res.status} (${model}) → 2초 뒤 재시도`);
    await sleep(2000);
    res = await send(model);
  }
  // 모델이 종료됐거나(404/model_decommissioned) 이 모델이 스키마를 못 받으면 다른 모델로
  if (res.status === 404 || res.status === 400) {
    const errText = await apiErrorText(res.clone());
    if (res.status === 404 || /decommission|not exist|not found|does not support/i.test(errText)) {
      const next = await findGroqModel(base, tried);
      if (next) {
        console.warn(`[generate-course] Groq '${model}' ${res.status} → '${next}'로 전환`);
        model = next;
        tried.push(next);
        res = await send(model);
      }
    }
  }
  if (!res.ok) {
    const errText = (await apiErrorText(res)).replace(/[.\s]+$/, "");
    if (TRANSIENT.has(res.status)) {
      throw new CourseGenError("AI_BUSY", `Groq 서버가 붐비거나 사용량 한도에 걸렸어요 (${res.status}, 모델 ${tried.join(" → ")})`, 503);
    }
    if (res.status === 413) {
      throw new CourseGenError("AI_API", `Groq 요청이 무료 한도보다 커요 (413, 모델 ${model}). GROQ_MODEL을 한도가 큰 모델로 바꾸거나 유료 플랜을 확인해 주세요: ${errText}`, 502);
    }
    const hint = res.status === 401 || res.status === 403 ? " GROQ_API_KEY가 올바른지 확인해 주세요." : "";
    throw new CourseGenError("AI_API", `Groq API 오류 (${res.status}, 모델 ${model}): ${errText}.${hint}`, 502);
  }
  groqResolvedModel = model;
  const json = await res.json();
  const text = json?.choices?.[0]?.message?.content;
  if (!text) throw new CourseGenError("AI_API", "Groq 응답이 비어 있어요", 502);
  return text;
}

function parse(text: string): AiCourse {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "");
  let data: unknown;
  try {
    data = JSON.parse(cleaned);
  } catch {
    throw new CourseGenError("AI_FORMAT", "AI 응답이 JSON 형식이 아니에요", 502);
  }
  const d = data as Partial<AiCourse>;
  if (!Array.isArray(d.stops) || !Array.isArray(d.summaries)) throw new CourseGenError("AI_FORMAT", "AI 응답에 stops/summaries가 없어요", 502);
  return { courseSummary: String(d.courseSummary ?? ""), stops: d.stops, summaries: d.summaries };
}

const CALLERS: Record<AiProviderName, (prompt: string, deadline: number) => Promise<string>> = {
  gemini: callGemini,
  groq: callGroq,
  openai: callOpenAI,
};
const LABEL: Record<AiProviderName, string> = { gemini: "Gemini", groq: "Groq", openai: "OpenAI" };

/**
 * @param deadline 이 시각(ms)까지 답을 못 받으면 AI_BUSY로 끝내요 (화면이 잠시 뒤 다시 요청)
 */
export async function askCourse(prompt: string, deadline: number): Promise<AiCourse> {
  const providers = aiProviders();
  if (!providers.length) {
    throw new CourseGenError("MISSING_KEYS", "OPENAI_API_KEY, GEMINI_API_KEY, GROQ_API_KEY 중 하나가 필요해요", 500);
  }
  const busy: string[] = [];
  for (let i = 0; i < providers.length; i++) {
    const call = CALLERS[providers[i]];
    const t0 = Date.now();
    try {
      try {
        const out = parse(await call(prompt, deadline));
        console.info(`[generate-course] AI ${LABEL[providers[i]]} ${Date.now() - t0}ms`);
        return out;
      } catch (e) {
        // JSON이 깨진 경우 같은 AI로 1회 재시도
        if (e instanceof CourseGenError && e.code === "AI_FORMAT") return parse(await call(prompt, deadline));
        throw e;
      }
    } catch (e) {
      // 붐비면 다음 AI로 (Gemini → Groq → OpenAI)
      if (e instanceof CourseGenError && e.code === "AI_BUSY" && i < providers.length - 1) {
        console.warn(`[generate-course] ${LABEL[providers[i]]} 과부하·지연 (${Date.now() - t0}ms) → ${LABEL[providers[i + 1]]}로 전환`);
        busy.push(e.message);
        continue;
      }
      if (e instanceof CourseGenError && e.code === "AI_BUSY" && busy.length) {
        throw new CourseGenError("AI_BUSY", [...busy, e.message].join(" / "), 503);
      }
      throw e;
    }
  }
  throw new CourseGenError("AI_API", "AI 호출에 실패했어요", 502);
}

/* ------------------------------ 짧은 JSON 답 (제목 추천 등) ------------------------------ */

const QUICK: Record<AiProviderName, (system: string, prompt: string, deadline: number) => Promise<string>> = {
  openai: async (system, prompt, deadline) => {
    const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";
    const reasoning = /^(o\d|gpt-5)/.test(model);
    const res = await post(`${process.env.OPENAI_BASE_URL || "https://api.openai.com"}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model,
        ...(reasoning ? { reasoning_effort: "low" } : { temperature: 0.9 }),
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
        response_format: { type: "json_object" },
      }),
    }, "OpenAI API", deadline);
    if (!res.ok) throw new Error(`OpenAI ${res.status}: ${await apiErrorText(res)}`);
    return (await res.json())?.choices?.[0]?.message?.content ?? "";
  },
  gemini: async (system, prompt, deadline) => {
    const model = geminiResolvedModel || process.env.GEMINI_MODEL || GEMINI_DEFAULT_MODEL;
    const thinkingConfig = geminiNoThinking.has(model) ? undefined : geminiThinking(model);
    const base = process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com";
    const res = await post(`${base}/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.9, responseMimeType: "application/json", ...(thinkingConfig ? { thinkingConfig } : {}) },
      }),
    }, "Gemini API", deadline);
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${await apiErrorText(res)}`);
    const json = await res.json();
    return json?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
  },
  groq: async (system, prompt, deadline) => {
    const res = await post(`${process.env.GROQ_BASE_URL || "https://api.groq.com"}/openai/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
      body: JSON.stringify({
        model: groqResolvedModel || process.env.GROQ_MODEL || GROQ_DEFAULT_MODEL,
        temperature: 0.9,
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
        response_format: { type: "json_object" },
      }),
    }, "Groq API", deadline);
    if (!res.ok) throw new Error(`Groq ${res.status}: ${await apiErrorText(res)}`);
    return (await res.json())?.choices?.[0]?.message?.content ?? "";
  },
};

/**
 * 가볍게 JSON 하나를 받아요 (코스 생성과 같은 AI 순서, 전체 timeoutMs 안에서). 모두 실패하면 throw.
 * 프롬프트에 'JSON'이라는 말이 들어 있어야 해요 (OpenAI·Groq JSON 모드 조건).
 */
export async function askQuickJson<T>(system: string, prompt: string, timeoutMs = 9000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown = new Error("AI 키가 없어요");
  for (const p of aiProviders()) {
    try {
      const text = await QUICK[p](system, prompt, deadline);
      return JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "")) as T;
    } catch (e) {
      console.warn(`[quick-ai] ${p} 실패:`, e instanceof Error ? e.message : e);
      last = e;
    }
  }
  throw last;
}
