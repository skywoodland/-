/**
 * 코스 시간대 (2026-12-01 개편)
 * 예전에는 '오전/오후/저녁/하루 종일' 4가지만 있었는데, 이제는 슬라이더로 원하는 시간 범위를 고릅니다.
 * 저장·전송 형식은 "HH:MM~HH:MM" (예: "10:00~21:00", 끝은 24:00까지). 예전 라벨도 그대로 읽어요.
 */
import { TIME_SLOTS } from "./mock";
import { formatMin } from "./utils";

export const DAY_START = 0; // 오전 12시(자정)
export const DAY_END = 24 * 60; // 밤 12시
export const TIME_STEP = 30;
/** 코스로 짜려면 최소 1시간은 있어야 해요 (2026-12-02: 2시간 → 1시간) */
export const MIN_SPAN = 60;

export interface TimeRange {
  label: string;
  start: number;
  end: number;
  slots: number[];
}

const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

export function rangeLabel(start: number, end: number) {
  return `${hhmm(start)}~${hhmm(end)}`;
}

/** 시간 범위가 걸치는 구간(0 아침·1 점심·2 카페/오후·3 저녁)으로 목업 장소 슬롯을 정해요 */
function slotsOf(start: number, end: number) {
  const parts: [number, number, number][] = [
    [0, 0, 690], // 아침~오전
    [1, 690, 900], // 점심
    [2, 900, 1050], // 오후 카페
    [3, 1050, DAY_END], // 저녁
  ];
  const s = parts.filter(([, a, b]) => start < b && end > a).map(([i]) => i);
  return s.length ? s : [1];
}

/** "10:00~21:00" 또는 예전 라벨("오전" 등)을 시간 범위로 바꿔요. 올바르지 않으면 null */
export function parseTimeRange(label: string): TimeRange | null {
  const legacy = TIME_SLOTS.find((t) => t.label === label);
  if (legacy) return { label: legacy.label, start: legacy.start, end: legacy.end, slots: legacy.slots };
  const m = /^(\d{2}):(\d{2})~(\d{2}):(\d{2})$/.exec(label.trim());
  if (!m) return null;
  const start = Number(m[1]) * 60 + Number(m[2]);
  const end = Number(m[3]) * 60 + Number(m[4]);
  if (start < DAY_START || end > DAY_END || end - start < MIN_SPAN || start % TIME_STEP || end % TIME_STEP) return null;
  return { label: rangeLabel(start, end), start, end, slots: slotsOf(start, end) };
}

/** 저녁 시간이 들어가면 술집 후보도 찾아요 (예전 '저녁'·'하루 종일'과 같은 기준) */
export function includesEvening(label: string) {
  const r = parseTimeRange(label);
  return !!r && r.end >= 19 * 60;
}

/** 분 → "오전 10시", "오후 9시 30분", 1440 → "밤 12시" */
export function formatHour(min: number) {
  if (min >= DAY_END) return "밤 12시";
  const [ampm, rest] = formatMin(min).split(" ");
  const [h, mm] = rest.split(":");
  return `${ampm} ${h}시${mm === "00" ? "" : ` ${Number(mm)}분`}`;
}

/** 화면 표시용: "10:00~21:00" → "오전 10시 ~ 오후 9시". 예전 라벨은 그대로 */
export function timeSlotText(label: string) {
  const r = parseTimeRange(label);
  if (!r || TIME_SLOTS.some((t) => t.label === label)) return label;
  return `${formatHour(r.start)} ~ ${formatHour(r.end)}`;
}
