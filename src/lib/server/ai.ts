/**
 * LLM 호출 (Gemini 우선, 없으면 OpenAI). 서버 전용.
 * 실제 매장 목록(카카오 로컬 결과)만 넘기고, 반드시 JSON으로 받습니다.
 */
import type { GenerateCourseRequest } from "@/lib/types";
import type { KakaoPlace } from "./kakao";
import { CourseGenError } from "./errors";

export interface AiStop {
  /** 카카오 장소 id (목록에 있는 것만) */
  id: string;
  fixed: boolean;
  /** 추천 방문 시간대 "HH:MM-HH:MM" (24시간제) */
  recommendedTime: string;
  /** 예비안 B~E 의 카카오 id 4개 */
  alternatives: string[];
}
export interface AiSummary {
  id: string;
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

async function post(url: string, init: RequestInit, label: string): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(50000) });
  } catch (e) {
    const timeout = e instanceof Error && e.name === "TimeoutError";
    throw new CourseGenError("AI_API", timeout ? `${label} 응답이 50초 안에 오지 않았어요` : `${label}에 연결하지 못했어요`, 504, String(e));
  }
}

export function aiProvider(): "gemini" | "openai" | null {
  const forced = process.env.AI_PROVIDER?.toLowerCase();
  if (forced === "openai" && process.env.OPENAI_API_KEY) return "openai";
  if (forced === "gemini" && process.env.GEMINI_API_KEY) return "gemini";
  if (process.env.GEMINI_API_KEY) return "gemini";
  if (process.env.OPENAI_API_KEY) return "openai";
  return null;
}

/* ------------------------------ 프롬프트 ------------------------------ */

const SYSTEM = `너는 한국 하루 코스를 짜는 '맘대로'의 코스 플래너야.
절대 규칙: 반드시 사용자가 준 [실제 매장 목록]에 있는 id 중에서만 골라야 해.
목록에 없는 매장, 목록에 없는 id, 지어낸 이름은 절대 쓰지 마. 이 규칙을 어기면 응답 전체가 버려져.
응답은 지정된 JSON 하나만 출력하고, 설명·마크다운·코드블록은 쓰지 마.`;

export function buildPrompt(
  req: GenerateCourseRequest,
  fixed: KakaoPlace[],
  candidates: KakaoPlace[],
  freeStops: number,
  startHHMM: string,
) {
  const line = (p: KakaoPlace) => `${p.id} | ${p.name} | ${p.categoryName} | ${p.address}`;
  const fixedLines = fixed.map(line).join("\n") || "(없음)";
  const candLines = candidates.map(line).join("\n");

  return `[사용자 조건]
- 프로필: ${req.profileName}
- 취향 카드: ${req.tasteCards.join(", ") || "(없음)"}
- 코스 제목: ${req.title}
- 지역: ${req.region}
- 요일: ${req.day}요일
- 시간대: ${req.timeSlot} (첫 장소는 ${startHHMM}에 시작)

[필수 방문 장소] (id | 이름 | 카테고리 | 주소) — 모두 fixed=true로 반드시 포함
${fixedLines}

[실제 매장 목록] (id | 이름 | 카테고리 | 주소) — 카카오맵에서 검색한 실제 매장
${candLines}

[할 일]
1. 반드시 제공된 리스트의 id 중에서만 A안 ${freeStops}곳(fixed=false)을 골라. 리스트에 없는 매장은 절대 지어내지 마.
   필수 방문 장소는 fixed=true인 stop으로 넣고, 동선이 자연스러운 자리에 배치해.
   stops는 방문 순서대로 정렬하고, 주소가 가까운 곳끼리 이어서 이동을 짧게 해.
   점심(12~13시)·저녁(18~19시) 시간에는 음식점을 배치하고, 취향 카드에 맞는 곳을 우선해.
2. recommendedTime: 그 장소의 추천 방문 시간대를 "HH:MM-HH:MM"(24시간제)로. 장소 사이 이동 20분을 비워 두고, 한 곳에 30~180분.
3. 요일: 영업시간 데이터는 없으니 ${req.day}요일에 흔히 쉬는 곳(예: 국공립 박물관·미술관 월요일 휴관)은 피하고, 애매하면 tip에 "방문 전 영업일을 확인하세요"를 넣어.
4. alternatives: fixed=false인 stop마다 같은 역할(식사/카페/놀거리/술집)로 바꿔 갈 수 있는 예비안 B~E 4곳의 id. 반드시 리스트의 id 중에서만.
   fixed=true인 stop은 빈 배열. A안과 모든 예비안을 통틀어 같은 id는 한 번만.
5. summaries: stops와 alternatives에 쓴 모든 id마다 하나씩, 자연스러운 한국어 존댓말 한 문장씩.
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
        required: ["id", "fixed", "recommendedTime", "alternatives"],
        properties: {
          id: S("string"),
          fixed: S("boolean"),
          recommendedTime: S("string"),
          alternatives: S("array", { items: S("string") }),
        },
      },
    }),
    summaries: S("array", {
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "menu", "strength", "tip"],
        properties: { id: S("string"), menu: S("string"), strength: S("string"), tip: S("string") },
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

async function callGemini(prompt: string): Promise<string> {
  const base = process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com";
  let model = geminiResolvedModel || process.env.GEMINI_MODEL || GEMINI_DEFAULT_MODEL;
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.6,
      responseMimeType: "application/json",
      responseSchema: toGeminiSchema(JSON_SCHEMA),
    },
  });
  const send = (m: string) =>
    post(`${base}/v1beta/models/${m}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
      body,
    }, "Gemini API");

  /** 일시적 과부하(503)·한도(429)·서버 오류(500)는 잠깐 쉬었다가 재시도 */
  const sendWithRetry = async (m: string) => {
    let r = await send(m);
    for (const wait of [1500, 4000]) {
      if (!TRANSIENT.has(r.status)) break;
      console.warn(`[generate-course] Gemini ${r.status} (${m}) → ${wait}ms 뒤 재시도`);
      await new Promise((x) => setTimeout(x, wait));
      r = await send(m);
    }
    return r;
  };

  const tried = [model];
  let cacheable = true; // 붐벼서 잠깐 바꾼 모델은 기억하지 않음
  let res = await sendWithRetry(model);
  if (res.status === 404 || TRANSIENT.has(res.status)) {
    // 모델 종료(404) 또는 재시도해도 계속 붐빔 → 다른 사용 가능 모델로 한 번 더
    const status = res.status;
    const errText = await apiErrorText(res);
    const next = process.env.GEMINI_FALLBACK_MODEL && !tried.includes(process.env.GEMINI_FALLBACK_MODEL)
      ? process.env.GEMINI_FALLBACK_MODEL
      : await findGeminiModel(base, status === 404 ? errText : "", tried);
    if (!next) {
      throw new CourseGenError(
        "AI_API",
        status === 404
          ? `Gemini 모델 '${model}'을(를) 쓸 수 없어요: ${errText}. GEMINI_MODEL 환경변수로 모델 이름을 지정해 주세요.`
          : `Gemini 서버가 지금 붐벼서 응답하지 못했어요 (${status}, 모델 ${model}). 잠시 뒤 다시 시도해 주세요.`,
        status === 404 ? 502 : 503,
      );
    }
    console.warn(`[generate-course] Gemini '${model}' ${status} → '${next}'로 전환`);
    if (status !== 404) cacheable = false;
    model = next;
    tried.push(next);
    res = await sendWithRetry(model);
  }
  if (!res.ok) {
    if (TRANSIENT.has(res.status)) {
      throw new CourseGenError("AI_API", `Gemini 서버가 지금 붐벼서 응답하지 못했어요 (${res.status}, 모델 ${tried.join(" → ")}). 잠시 뒤 다시 시도해 주세요.`, 503);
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

async function callOpenAI(prompt: string): Promise<string> {
  const base = process.env.OPENAI_BASE_URL || "https://api.openai.com";
  const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";
  const res = await post(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: JSON.stringify({
      model,
      temperature: 0.6,
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: prompt },
      ],
      response_format: { type: "json_schema", json_schema: { name: "course", strict: true, schema: JSON_SCHEMA } },
    }),
  }, "OpenAI API");
  if (!res.ok) {
    const hint = res.status === 401 ? " OPENAI_API_KEY가 올바른지 확인해 주세요." : "";
    throw new CourseGenError("AI_API", `OpenAI API 오류 (${res.status}): ${(await apiErrorText(res)).replace(/[.\s]+$/, "")}.${hint}`, 502);
  }
  const json = await res.json();
  const text = json?.choices?.[0]?.message?.content;
  if (!text) throw new CourseGenError("AI_API", "OpenAI 응답이 비어 있어요", 502);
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

export async function askCourse(prompt: string): Promise<AiCourse> {
  const provider = aiProvider();
  if (!provider) throw new CourseGenError("MISSING_KEYS", "GEMINI_API_KEY 또는 OPENAI_API_KEY가 설정되지 않았어요", 500);
  const call = provider === "gemini" ? callGemini : callOpenAI;
  // JSON이 깨진 경우 1회 재시도
  try {
    return parse(await call(prompt));
  } catch (e) {
    if (e instanceof CourseGenError && e.code === "AI_FORMAT") return parse(await call(prompt));
    // Gemini가 붐비고 OpenAI 키도 있으면 OpenAI로 한 번 더
    if (provider === "gemini" && process.env.OPENAI_API_KEY && e instanceof CourseGenError && e.status === 503) {
      console.warn("[generate-course] Gemini 과부하 → OpenAI로 전환");
      return parse(await callOpenAI(prompt));
    }
    throw e;
  }
}
