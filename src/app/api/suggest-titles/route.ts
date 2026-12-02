import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { askQuickJson } from "@/lib/server/ai";
import { jsonError, withUser } from "@/lib/server/session";
import { readJson } from "@/lib/server/validate";
import { AGE_GROUPS, SWIPE_CARDS, companionSummary, labelOf, readStoredTaste } from "@/lib/taste";
import { TITLE_TEMPLATE_COUNT, exampleTitle } from "@/lib/regions";
import { parseTimeRange, timeSlotText } from "@/lib/timeRange";
import { DAYS } from "@/lib/mock";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 20;

const SYSTEM = `너는 하루 코스 앱 '맘대로'의 카피라이터야. 짧고 센스 있는 한국어 코스 제목을 지어. 응답은 JSON 하나만.`;

/** 이모지·따옴표·마침표 빼고 30자까지 */
const clean = (t: string) =>
  t
    .replace(/[\p{Extended_Pictographic}‍️]/gu, "")
    .replace(/["'“”‘’「」『』.!]+/g, "")
    .replace(/\s+/g, " ")
    // "수요 산책"처럼 요일을 줄여 쓴 건 "수요일 산책"으로
    .replace(/(^|\s)([월화수목금토일])요(?=\s|$)/g, "$1$2요일")
    .trim()
    .slice(0, 30);

/**
 * POST { region, timeSlot, day?, profileId, exclude? } → { titles: [3개], source: "ai" | "template" }
 * 지역·시간대·함께하는 사람(프로필)으로 코스 제목 3개. AI가 안 되면 지역 이름 예시 제목으로 채워요.
 */
export const POST = withUser(async (user, _ctx, req) => {
  const b = await readJson(req, 4 * 1024);
  if (!b) return jsonError(400, "요청 형식이 올바르지 않아요");
  // 지역은 최대 2곳 ("성수동, 강남역"). 예시 제목에는 첫 번째 지역 이름을 넣어요
  const region = String(b.region ?? "").trim().slice(0, 62);
  const firstRegion = region.split(",")[0].trim();
  const timeSlot = String(b.timeSlot ?? "").trim().slice(0, 20);
  if (!region) return jsonError(400, "지역을 먼저 골라 주세요");
  const day = DAYS.includes(String(b.day)) ? String(b.day) : "";
  const exclude = Array.isArray(b.exclude) ? b.exclude.map((x) => String(x).slice(0, 30)).slice(0, 9) : [];

  // 함께하는 사람·연령대·분위기는 DB에 저장된 내 프로필에서 읽어요
  let who = "";
  let companion: string | undefined;
  if (typeof b.profileId === "string") {
    const p = await db().profile.findFirst({ where: { id: b.profileId, userId: user.id }, select: { tasteCards: true } }).catch(() => null);
    if (p) {
      const t = readStoredTaste(p.tasteCards).taste;
      companion = t.companionType;
      const mood = SWIPE_CARDS.filter((c) => c.key === "mood" || c.key === "pace")
        .map((c) => (t.swipes[c.key] === "A" ? c.a.short : t.swipes[c.key] === "B" ? c.b.short : ""))
        .filter(Boolean);
      who = [companionSummary(t), labelOf(AGE_GROUPS, t.ageGroup), ...mood].filter(Boolean).join(", ");
    }
  }

  const prompt = `아래 조건의 하루 코스 제목 3개를 지어서 JSON으로 줘.
- 지역: ${region}
- 요일: ${day ? `${day}요일${day === "토" || day === "일" ? " (주말)" : " (평일)"}` : "미정"}
- 시간대: ${timeSlot ? timeSlotText(timeSlot) : "미정"}
- 함께하는 사람·취향: ${who || "정보 없음"}

규칙:
- 각 제목은 8~18자, 자연스러운 한국어. 3개 중 2개 이상에 지역 이름을 자연스럽게 넣어.
- 3개는 서로 다른 느낌으로: 감성적인 것 하나, 위트 있는 것 하나, 무엇을 하는지 바로 보이는 것 하나.
- 함께하는 사람(연인·친구·가족 등)과 요일·시간대(오전·오후·저녁·하루 종일)의 분위기를 살려. 요일·시간대와 어긋나는 말(주말인데 "퇴근 후", 낮인데 "야경" 등)은 쓰지 마.
- 요일은 "수요일"처럼 끝까지 써. "수요", "수욜"처럼 줄이지 마.
- 이모지, 따옴표, 마침표, 해시태그는 쓰지 마. 과장하거나 거짓 정보를 넣지 마.
${exclude.length ? `- 이미 보여 준 제목과 겹치지 않게: ${exclude.join(" / ")}\n` : ""}
출력 JSON 형식: {"titles":["제목1","제목2","제목3"]}`;

  let titles: string[] = [];
  let source: "ai" | "template" = "ai";
  try {
    const r = await askQuickJson<{ titles?: unknown }>(SYSTEM, prompt);
    titles = (Array.isArray(r.titles) ? r.titles : []).map((t) => clean(String(t))).filter((t) => t.length >= 2);
  } catch {
    source = "template";
  }
  // 모자라면 요일·시간대·함께하는 사람에 맞는 지역 예시 제목으로 채워요
  const range = parseTimeRange(timeSlot);
  const ctx = { day, startMin: range?.start, endMin: range?.end, companion };
  const seed = Math.floor(Math.random() * TITLE_TEMPLATE_COUNT);
  for (let i = 0; titles.length < 3 && i < TITLE_TEMPLATE_COUNT; i++) {
    const t = exampleTitle(firstRegion, seed + i, ctx);
    if (!titles.includes(t) && !exclude.includes(t)) titles.push(t);
  }
  return NextResponse.json({ titles: [...new Set(titles)].slice(0, 3), source });
});
