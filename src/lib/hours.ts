import type { OpeningHours, Place } from "./types";

/** "월"~"일" → Google 요일 번호 (0=일) */
export const DAY_INDEX: Record<string, number> = { 일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6 };

const WEEK = 7 * 1440;
const toWeekMin = (p: { day: number; hour: number; minute: number }) => p.day * 1440 + p.hour * 60 + p.minute;

/** 일주일을 분 단위 구간 목록으로 (자정 넘는 영업 포함) */
function intervals(h: OpeningHours): [number, number][] {
  const out: [number, number][] = [];
  for (const { open, close } of h.periods) {
    if (!close) return [[0, WEEK * 2]]; // 24시간
    const s = toWeekMin(open);
    let e = toWeekMin(close);
    if (e <= s) e += WEEK;
    out.push([s - WEEK, e - WEEK], [s, e], [s + WEEK, e + WEEK]); // 주 경계(토→일) 처리
  }
  return out;
}

export type OpenStatus = "open" | "closedDay" | "outsideHours" | "unknown";

/** 그 요일·시간대([startMin, endMin], 하루 기준 분)에 영업하는지 */
export function openStatus(place: Place, dayLabel: string, startMin: number, endMin: number): OpenStatus {
  const h = place.openingHours;
  const day = DAY_INDEX[dayLabel];
  if (!h || day === undefined || !h.periods.length) return "unknown";
  const iv = intervals(h);
  const dayStart = day * 1440;
  // 그날 하루 중 1분이라도 영업하는지 (전날 밤부터 이어진 영업은 새벽 6시 이전이면 제외)
  const opensThatDay = iv.some(([s, e]) => s < dayStart + 1440 && e > dayStart + 360);
  if (!opensThatDay) return "closedDay";
  const vs = dayStart + startMin;
  const ve = dayStart + Math.min(endMin, startMin + 1440);
  // 머무는 시간의 절반 이상이 영업시간 안이면 OK
  const overlap = iv.reduce((sum, [s, e]) => sum + Math.max(0, Math.min(e, ve) - Math.max(s, vs)), 0);
  return overlap >= (ve - vs) / 2 ? "open" : "outsideHours";
}

/** 해당 요일의 영업시간 문구 ("토요일: 오전 11:00~오후 9:00" → "오전 11:00~오후 9:00") */
export function hoursTextFor(place: Place, dayLabel: string): string | null {
  const h = place.openingHours;
  const day = DAY_INDEX[dayLabel];
  if (!h || day === undefined) return null;
  // weekdayText 는 월요일부터 시작
  const line = h.weekdayText[(day + 6) % 7];
  if (!line) return null;
  return line.replace(/^[^:]+:\s*/, "");
}
