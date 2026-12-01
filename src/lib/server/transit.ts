/**
 * 대중교통 길찾기 (ODsay LAB API) — 버스·지하철 노선, 정거장 수, 걸리는 시간. 서버 전용.
 * https://lab.odsay.com/guide/releaseReference#searchPubTransPathT
 * ODSAY_API_KEY 가 없으면 꺼져 있고, 화면은 거리로 계산한 예상 시간 + 카카오맵 길찾기 링크를 보여 줘요.
 */
import type { TransitRoute, TransitStep } from "@/lib/itinerary";

const BASE = process.env.ODSAY_BASE_URL || "https://api.odsay.com/v1/api";

export const transitEnabled = () => !!process.env.ODSAY_API_KEY;

interface OdsayLane {
  name?: string; // 지하철: "수도권 2호선"
  busNo?: string; // 버스: "2016"
}
interface OdsaySubPath {
  trafficType: number; // 1 지하철 · 2 버스 · 3 도보
  sectionTime: number;
  stationCount?: number;
  lane?: OdsayLane[];
  startName?: string;
  endName?: string;
}
interface OdsayPath {
  info: { totalTime: number; payment?: number };
  subPath: OdsaySubPath[];
}

/** "수도권 2호선" → "2호선", "부산 1호선" → "1호선" */
function subwayName(name = "") {
  return name.replace(/^(수도권|부산|대구|광주|대전)\s*/, "").trim() || "지하철";
}

function toRoute(p: OdsayPath): TransitRoute {
  const steps: TransitStep[] = [];
  for (const s of p.subPath) {
    const minutes = Math.max(0, Math.round(s.sectionTime || 0));
    if (s.trafficType === 3) {
      if (minutes > 0) steps.push({ kind: "walk", minutes });
      continue;
    }
    const lanes = s.lane ?? [];
    const line =
      s.trafficType === 1
        ? subwayName(lanes[0]?.name)
        : lanes
            .map((l) => l.busNo)
            .filter(Boolean)
            .slice(0, 2)
            .map((n) => `${n}번`)
            .join("·") || "버스";
    steps.push({
      kind: s.trafficType === 1 ? "subway" : "bus",
      minutes,
      line,
      from: s.startName ? `${s.startName}${s.trafficType === 1 ? "역" : ""}` : undefined,
      to: s.endName ? `${s.endName}${s.trafficType === 1 ? "역" : ""}` : undefined,
      stops: s.stationCount || undefined,
    });
  }
  return { totalMinutes: Math.round(p.info.totalTime), steps, fare: p.info.payment || undefined };
}

/**
 * 두 지점(x 경도, y 위도) 사이 가장 빠른 대중교통 경로.
 * 700m 안쪽이거나 경로가 없으면 null (그 구간은 걸어가면 돼요).
 */
export async function findTransitRoute(sx: number, sy: number, ex: number, ey: number): Promise<TransitRoute | null> {
  const key = process.env.ODSAY_API_KEY;
  if (!key) return null;
  const params = new URLSearchParams({ SX: String(sx), SY: String(sy), EX: String(ex), EY: String(ey), apiKey: key });
  const res = await fetch(`${BASE}/searchPubTransPathT?${params}`, { signal: AbortSignal.timeout(6000), cache: "no-store" });
  if (!res.ok) throw new Error(`ODsay API 오류 (${res.status})`);
  const json = (await res.json()) as { result?: { path?: OdsayPath[] }; error?: unknown };
  if (json.error) {
    const err = (Array.isArray(json.error) ? json.error[0] : json.error) as { code?: string | number; message?: string; msg?: string };
    // -98: 출발·도착이 700m 이내 / 3·4·5·6: 경로 없음 → 정상적으로 '경로 없음'
    if (["-98", "3", "4", "5", "6"].includes(String(err?.code))) return null;
    throw new Error(`ODsay API 오류: ${err?.message ?? err?.msg ?? JSON.stringify(json.error).slice(0, 120)}`);
  }
  const paths = json.result?.path ?? [];
  if (!paths.length) return null;
  const best = [...paths].sort((a, b) => a.info.totalTime - b.info.totalTime)[0];
  return toRoute(best);
}
