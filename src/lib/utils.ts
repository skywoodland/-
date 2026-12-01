import type { EditorStop, MyCourse } from "./types";
import { DEFAULT_TRAVEL_MIN, gapOf, legMinutes } from "./itinerary";

/** 이동 조건이 없는 예전 코스·커뮤니티 코스의 장소 사이 이동 시간(분) */
export const TRAVEL_MIN = DEFAULT_TRAVEL_MIN;

export function cn(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

/** 분 → "오후 1:30" */
export function formatMin(total: number) {
  const m = ((total % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, "0");
  const ampm = h < 12 ? "오전" : "오후";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${ampm} ${h12}:${mm}`;
}

/** "13:00" → "오후 1:00" */
export function formatHHMM(t: string) {
  const [h, m] = t.split(":").map(Number);
  return formatMin(h * 60 + m);
}

export function formatDuration(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h && m) return `${h}시간 ${m}분`;
  if (h) return `${h}시간`;
  return `${m}분`;
}

/** 각 장소의 시작 시각(분) 목록 = 앞 장소 끝 + 이동 시간(구간 거리·이동 수단, 예전 코스는 20분) + 비워 둔 여유 시간 */
export function stopStartTimes(startMin: number, stops: EditorStop[]) {
  const legs = legMinutes(stops);
  const out: number[] = [];
  let t = startMin;
  stops.forEach((s, i) => {
    t += gapOf(stops, i);
    out.push(t);
    t += s.duration + (legs[i] ?? TRAVEL_MIN);
  });
  return out;
}

export function coverOf(c: MyCourse) {
  const s = c.stops.find((x) => !x.fixed) ?? c.stops[0];
  return s.options[s.selected];
}

export function formatCount(n: number) {
  if (n >= 10000) return `${(n / 10000).toFixed(1)}만`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}천`;
  return String(n);
}
