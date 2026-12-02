/**
 * 코스 구성의 [직접 입력] 요청 해석 (서버 전용).
 * "점심 뜨끈한거 ㄱㄱ 보겜도 하고 싶음" 같은 대충 쓴 문장을 AI가 읽고
 * ① 코스에 반영할 한두 문장 요약 ② 카카오맵에서 함께 찾을 검색어(최대 3개)로 바꿔요.
 * AI가 안 되면 원문을 그대로 프롬프트에 넣고 검색어 없이 진행해요.
 */
import { askQuickJson } from "./ai";
import type { TasteQuery } from "./tasteRules";

export interface NoteHint {
  /** 원문 */
  note: string;
  /** AI가 정리한 요청 (없으면 원문) */
  summary: string;
  keywords: { keyword: string; bucket: TasteQuery["bucket"] }[];
}

const SYSTEM = `너는 하루 코스 앱 '맘대로'의 요청 해석기야. 사용자가 대충 쓴 요청(오타·줄임말·초성·은어 포함)을 정확히 이해해서 코스 조건으로 정리해. 응답은 JSON 하나만.`;
const BUCKETS = new Set(["food", "cafe", "play", "bar"]);

export async function interpretNote(note: string, region: string): Promise<NoteHint> {
  const fallback: NoteHint = { note, summary: note, keywords: [] };
  if (!note.trim()) return fallback;
  try {
    const r = await askQuickJson<{ summary?: unknown; keywords?: unknown }>(
      SYSTEM,
      `지역: ${region}
요청: "${note}"

아래 모양의 JSON으로 답해:
{"summary": "코스를 짤 때 반영할 점을 한국어 존댓말 없이 한두 문장으로 (예: 점심은 국밥처럼 따뜻한 국물 요리, 오후에 보드게임 카페 1곳)",
 "keywords": [{"keyword": "카카오맵에서 검색할 짧은 장소 검색어 (예: 보드게임카페, 국밥, 한강공원, 루프탑바)", "bucket": "food|cafe|play|bar 중 하나"}]}
- keywords는 요청에 장소 종류가 드러날 때만 최대 3개, 지역 이름은 넣지 마. 장소와 관계없는 요청(예: 천천히 다니고 싶어)이면 빈 배열.
- 요청을 이해할 수 없으면 summary에 원문을 그대로 넣어.`,
      6000,
    );
    const summary = typeof r.summary === "string" && r.summary.trim() ? r.summary.trim().slice(0, 200) : note;
    const keywords = (Array.isArray(r.keywords) ? r.keywords : [])
      .map((k) => k as { keyword?: unknown; bucket?: unknown })
      .map((k) => ({
        keyword: typeof k.keyword === "string" ? k.keyword.replace(/[^\p{L}\p{N} ]/gu, "").trim().slice(0, 20) : "",
        bucket: (BUCKETS.has(String(k.bucket)) ? String(k.bucket) : "play") as TasteQuery["bucket"],
      }))
      .filter((k) => k.keyword)
      .slice(0, 3);
    return { note, summary, keywords };
  } catch (e) {
    console.warn("[generate-course] 직접 입력 요청 해석 실패, 원문으로 진행:", e instanceof Error ? e.message : e);
    return fallback;
  }
}
