"use client";

import { useRef } from "react";
import { DAY_END, DAY_START, MIN_SPAN, TIME_STEP, formatHour } from "@/lib/timeRange";
import { cn, formatDuration } from "@/lib/utils";

/** 오전 12시 ~ 밤 12시 사이에서 시작·끝을 드래그로 고르는 두 손잡이 슬라이더 (30분 단위) */
export function TimeRangeSlider({
  start,
  end,
  onChange,
}: {
  start: number;
  end: number;
  onChange: (start: number, end: number) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef<"start" | "end" | null>(null);
  const pct = (m: number) => ((m - DAY_START) / (DAY_END - DAY_START)) * 100;

  const valueAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    return Math.round((DAY_START + ratio * (DAY_END - DAY_START)) / TIME_STEP) * TIME_STEP;
  };

  const move = (which: "start" | "end", v: number) => {
    if (which === "start") onChange(Math.min(Math.max(DAY_START, v), end - MIN_SPAN), end);
    else onChange(start, Math.max(Math.min(DAY_END, v), start + MIN_SPAN));
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const v = valueAt(e.clientX);
    // 누른 곳에서 더 가까운 손잡이를 잡아요 (가운데면 누른 방향 쪽)
    const which = Math.abs(v - start) < Math.abs(v - end) || (v < start) ? "start" : "end";
    dragging.current = which;
    track.current!.setPointerCapture(e.pointerId);
    move(which, v);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (dragging.current) move(dragging.current, valueAt(e.clientX));
  };
  const onPointerUp = () => {
    dragging.current = null;
  };

  const onKey = (which: "start" | "end") => (e: React.KeyboardEvent) => {
    const cur = which === "start" ? start : end;
    const delta = e.key === "ArrowLeft" || e.key === "ArrowDown" ? -TIME_STEP : e.key === "ArrowRight" || e.key === "ArrowUp" ? TIME_STEP : 0;
    if (!delta) return;
    e.preventDefault();
    move(which, cur + delta);
  };

  return (
    <div>
      <div className="mb-3 flex items-baseline justify-between">
        <p className="text-[17px] font-bold text-primary">
          {formatHour(start)} ~ {formatHour(end)}
        </p>
        <span className="text-xs text-gray-500">{formatDuration(end - start)}</span>
      </div>
      <div
        ref={track}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="relative h-10 cursor-pointer touch-none select-none"
      >
        <div className="absolute top-1/2 right-0 left-0 h-2 -translate-y-1/2 rounded-full bg-gray-100" />
        <div
          className="absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-primary"
          style={{ left: `${pct(start)}%`, width: `${pct(end) - pct(start)}%` }}
        />
        {(["start", "end"] as const).map((which) => {
          const v = which === "start" ? start : end;
          return (
            <div
              key={which}
              role="slider"
              tabIndex={0}
              aria-label={which === "start" ? "시작 시간" : "끝 시간"}
              aria-valuemin={DAY_START}
              aria-valuemax={DAY_END}
              aria-valuenow={v}
              aria-valuetext={formatHour(v)}
              onKeyDown={onKey(which)}
              className={cn(
                "absolute top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-primary bg-white shadow-md outline-none",
                "focus-visible:ring-4 focus-visible:ring-primary-soft",
              )}
              style={{ left: `${pct(v)}%` }}
            />
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-gray-400">
        <span>오전 12시</span>
        <span>오전 6시</span>
        <span>오후 12시</span>
        <span>오후 6시</span>
        <span>밤 12시</span>
      </div>
    </div>
  );
}
