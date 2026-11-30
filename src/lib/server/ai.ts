/**
 * LLM 호출 (Gemini 우선, 없으면 OpenAI). 서버 전용.
 * 실제 매장 목록(카카오 로컬 결과)만 넘기고, 반드시 JSON으로 받습니다.
 */
import type { GenerateCourseRequest } from "@/lib/types";
import type { KakaoPlace } from "./kakao";

export interface AiStop {
  placeId: string;
  fixed: boolean;
  role: string;
  stayMinutes: number;
  alternatives: string[];
}
export interface AiSummary {
  placeId: string;
  menu: string;
  strength: string;
  tip: string;
}
export interface AiCourse {
  courseSummary: string;
  stops: AiStop[];
  summaries: AiSummary[];
}

export class AiError extends Error {}

export function aiProvider(): "gemini" | "openai" | null {
  const forced = process.env.AI_PROVIDER?.toLowerCase();
  if (forced === "openai" && process.env.OPENAI_API_KEY) return "openai";
  if (forced === "gemini" && process.env.GEMINI_API_KEY) return "gemini";
  if (process.env.GEMINI_API_KEY) return "gemini";
  if (process.env.OPENAI_API_KEY) return "openai";
  return null;
}

/* ------------------------------ 프롬프트 ------------------------------ */

const SYSTEM = `너는 한국 여행·데이트 하루 코스를 짜는 '맘대로'의 코스 플래너야.
반드시 사용자가 준 [후보 장소 목록] 안의 장소만 placeId로 골라야 하고, 목록에 없는 장소를 지어내면 안 돼.
응답은 지정된 JSON 스키마 하나만 출력해. 설명 문장, 마크다운, 코드블록은 쓰지 마.`;

export function buildPrompt(
  req: GenerateCourseRequest,
  fixed: KakaoPlace[],
  candidates: KakaoPlace[],
  freeStops: number,
) {
  const line = (id: string, p: KakaoPlace) =>
    `${id} | ${p.name} | ${p.categoryName} | ${p.address}`;
  const fixedLines = fixed.map((p, i) => line(`F${i + 1}`, p)).join("\n") || "(없음)";
  const candLines = candidates.map((p, i) => line(`P${String(i + 1).padStart(2, "0")}`, p)).join("\n");

  return `[사용자 조건]
- 프로필: ${req.profileName}
- 취향 카드: ${req.tasteCards.join(", ") || "(없음)"}
- 코스 제목: ${req.title}
- 지역: ${req.region}
- 요일: ${req.day}요일
- 시간대: ${req.timeSlot}

[필수 방문 장소 (반드시 포함, fixed=true)]
${fixedLines}

[후보 장소 목록] (placeId | 이름 | 카테고리 | 주소)
${candLines}

[해야 할 일]
1. 후보 목록에서 시간대와 취향 카드에 가장 잘 맞는 장소 ${freeStops}곳을 골라 A안을 만들어.
   필수 방문 장소(F로 시작하는 placeId)는 모두 fixed=true인 stop으로 넣고, 동선이 자연스러운 위치에 배치해.
   stops 배열은 실제 방문 순서대로 정렬해. 식사 시간(점심 12~13시, 저녁 18~19시)에는 식당을 배치해.
2. 동선: 주소와 위치가 가까운 곳끼리 이어서 이동이 짧게 만들어.
3. 요일: 카카오 데이터에는 영업시간이 없어. ${req.day}요일에 흔히 쉬는 곳(예: 국공립 박물관·미술관 월요일 휴관, 월요일 휴무가 많은 소규모 가게)은 피하고,
   확실하지 않은 곳은 tip에 "방문 전 영업일을 확인하세요"를 넣어.
4. fixed=false인 각 stop마다 같은 역할(식사/카페/놀거리/술집 등)로 대체 가능한 예비안 4곳(B, C, D, E)을 alternatives에 placeId로 넣어.
   fixed=true인 stop의 alternatives는 빈 배열로 둬.
   A안과 모든 예비안을 통틀어 같은 placeId가 두 번 나오면 안 돼.
5. stayMinutes: 그 장소에 머무를 시간(30~180분, 10분 단위).
6. summaries: stops에 쓴 모든 장소(A안, 예비안, 필수 장소 전부)마다 하나씩, 자연스러운 한국어 존댓말 한 문장씩 작성해.
   - menu: 대표 메뉴나 즐길 거리. 이름·카테고리로 추정하는 것이니 단정하지 말고 "~가 주력인 곳이에요"처럼 써.
   - strength: 이 코스와 취향에 맞는 핵심 장점.
   - tip: 방문 팁 (추천 시간대, 웨이팅, 예약, 휴무 확인 등).
7. courseSummary: 코스 전체를 한 문장으로 소개.`;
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
        required: ["placeId", "fixed", "role", "stayMinutes", "alternatives"],
        properties: {
          placeId: S("string"),
          fixed: S("boolean"),
          role: S("string"),
          stayMinutes: S("integer"),
          alternatives: S("array", { items: S("string") }),
        },
      },
    }),
    summaries: S("array", {
      items: {
        type: "object",
        additionalProperties: false,
        required: ["placeId", "menu", "strength", "tip"],
        properties: { placeId: S("string"), menu: S("string"), strength: S("string"), tip: S("string") },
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

async function callGemini(prompt: string): Promise<string> {
  const base = process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com";
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const res = await fetch(`${base}/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.6,
        responseMimeType: "application/json",
        responseSchema: toGeminiSchema(JSON_SCHEMA),
      },
    }),
    signal: AbortSignal.timeout(50000),
  });
  if (!res.ok) throw new AiError(`Gemini API 오류 (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const json = await res.json();
  const text = json?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("");
  if (!text) throw new AiError("Gemini 응답이 비어 있어요");
  return text;
}

async function callOpenAI(prompt: string): Promise<string> {
  const base = process.env.OPENAI_BASE_URL || "https://api.openai.com";
  const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";
  const res = await fetch(`${base}/v1/chat/completions`, {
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
    signal: AbortSignal.timeout(50000),
  });
  if (!res.ok) throw new AiError(`OpenAI API 오류 (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const json = await res.json();
  const text = json?.choices?.[0]?.message?.content;
  if (!text) throw new AiError("OpenAI 응답이 비어 있어요");
  return text;
}

function parse(text: string): AiCourse {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "");
  let data: unknown;
  try {
    data = JSON.parse(cleaned);
  } catch {
    throw new AiError("AI 응답이 JSON 형식이 아니에요");
  }
  const d = data as Partial<AiCourse>;
  if (!Array.isArray(d.stops) || !Array.isArray(d.summaries)) throw new AiError("AI 응답에 stops/summaries 가 없어요");
  return { courseSummary: String(d.courseSummary ?? ""), stops: d.stops, summaries: d.summaries };
}

export async function askCourse(prompt: string): Promise<AiCourse> {
  const provider = aiProvider();
  if (!provider) throw new AiError("GEMINI_API_KEY 또는 OPENAI_API_KEY 가 없어요");
  const call = provider === "gemini" ? callGemini : callOpenAI;
  // JSON이 깨진 경우 1회 재시도
  try {
    return parse(await call(prompt));
  } catch (e) {
    if (e instanceof AiError && e.message.includes("JSON")) return parse(await call(prompt));
    throw e;
  }
}
