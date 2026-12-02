"use client";

import { useRef, useState } from "react";
import { cn, formatDuration, formatMin } from "@/lib/utils";

/**
 * 장소 하나의 머무는 시간을 두 손잡이로 드래그해서 정하는 슬라이더 (10분 단위).
 * - 왼쪽 손잡이: 도착 시각. 앞으로 당기면 빨리 시작, 뒤로 밀면 그 앞에 '여유 시간'이 생겨요
 * - 오른쪽 손잡이: 떠나는 시각. 늘리면 뒤 장소들이 그만큼 밀려요
 * free(앞 장소에서 이동해 도착할 수 있는 가장 빠른 시각)부터 시작 손잡이까지는 여유 시간으로 표시해요.
 */
export function StopTimeSlider({
  start,
  end,
  min,
  max,
  free,
  step = 10,
  minSpan = 30,
  onChange,
  onStart,
  onCommit,
}: {
  start: number;
  end: number;
  /** 슬라이더 왼쪽 끝 (분) */
  min: number;
  /** 슬라이더 오른쪽 끝 (분) */
  max: number;
  /** 이 시각부터 시작 손잡이까지를 '여유 시간'으로 표시 (없으면 표시 안 함) */
  free?: number;
  step?: number;
  minSpan?: number;
  onChange: (start: number, end: number) => void;
  /** 드래그를 시작할 때 (되돌리기용으로 지금 상태를 기억) */
  onStart?: () => void;
  /** 손을 뗐을 때 (저장·토스트용) */
  onCommit?: () => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef<"start" | "end" | null>(null);
  // 드래그 중인 손잡이: 위에 시각 말풍선을 띄워요 (손가락에 가려도 보이게)
  const [active, setActive] = useState<"start" | "end" | null>(null);
  // 드래그하는 동안에는 눈금 범위를 고정해서 손잡이 아래 시간이 흔들리지 않게
  const frozen = useRef<{ min: number; max: number } | null>(null);
  const lo = frozen.current?.min ?? min;
  const hi = frozen.current?.max ?? max;
  const pct = (m: number) => ((Math.min(Math.max(m, lo), hi) - lo) / (hi - lo)) * 100;

  const valueAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    return Math.round((lo + ratio * (hi - lo)) / step) * step;
  };

  const move = (which: "start" | "end", v: number) => {
    if (which === "start") onChange(Math.min(Math.max(lo, v), end - minSpan), end);
    else onChange(start, Math.max(Math.min(hi, v), start + minSpan));
  };

  const onPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    frozen.current = { min, max };
    const v = valueAt(e.clientX);
    const which = Math.abs(v - start) <= Math.abs(v - end) || v < start ? "start" : "end";
    dragging.current = which;
    setActive(which);
    onStart?.();
    track.current!.setPointerCapture(e.pointerId);
    move(which, v);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (dragging.current) move(dragging.current, valueAt(e.clientX));
  };
  const onPointerUp = () => {
    if (!dragging.current) return;
    dragging.current = null;
    frozen.current = null;
    setActive(null);
    onCommit?.();
  };

  const onKey = (which: "start" | "end") => (e: React.KeyboardEvent) => {
    const cur = which === "start" ? start : end;
    const delta = e.key === "ArrowLeft" || e.key === "ArrowDown" ? -step : e.key === "ArrowRight" || e.key === "ArrowUp" ? step : 0;
    if (!delta) return;
    e.preventDefault();
    move(which, cur + delta);
  };

  const gap = free !== undefined ? Math.max(0, start - free) : 0;

  return (
    <div>
      <div
        ref={track}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="relative h-11 cursor-pointer touch-none select-none"
      >
        <div className="absolute top-1/2 right-0 left-0 h-1.5 -translate-y-1/2 rounded-full bg-gray-200" />
        {gap > 0 && free !== undefined && (
          <div
            className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-[repeating-linear-gradient(90deg,var(--primary)_0_3px,transparent_3px_6px)] opacity-40"
            style={{ left: `${pct(free)}%`, width: `${pct(start) - pct(free)}%` }}
            aria-hidden
          />
        )}
        <div
          className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-primary"
          style={{ left: `${pct(start)}%`, width: `${pct(end) - pct(start)}%` }}
        />
        {(["start", "end"] as const).map((which) => {
          const v = which === "start" ? start : end;
          return (
            <div
              key={which}
              role="slider"
              tabIndex={0}
              aria-label={which === "start" ? "도착 시각" : "떠나는 시각"}
              aria-valuemin={lo}
              aria-valuemax={hi}
              aria-valuenow={v}
              aria-valuetext={formatMin(v)}
              onKeyDown={onKey(which)}
              className={cn(
                "absolute top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-primary bg-white shadow-md outline-none",
                "focus-visible:ring-4 focus-visible:ring-primary-soft",
              )}
              style={{ left: `${pct(v)}%` }}
            >
              {active === which && (
                <span className="font-num pointer-events-none absolute bottom-[calc(100%+8px)] left-1/2 -translate-x-1/2 rounded-lg bg-foreground px-2 py-1 text-[13px] font-semibold whitespace-nowrap text-white shadow-md">
                  {formatMin(v)}
                  <span className="absolute top-full left-1/2 -translate-x-1/2 border-x-[5px] border-t-[5px] border-x-transparent border-t-foreground" />
                </span>
              )}
            </div>
          );
        })}
      </div>
      <div className="font-num flex justify-between text-[11px] text-stone">
        <span>{formatMin(lo)}</span>
        <span>
          머무는 시간 {formatDuration(end - start)}
          {gap > 0 && <span className="text-primary"> · 앞에 여유 {formatDuration(gap)}</span>}
        </span>
        <span>{formatMin(hi)}</span>
      </div>
    </div>
  );
}
