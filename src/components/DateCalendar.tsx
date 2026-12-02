"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

const isoOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * 한 달씩 넘겨 보는 달력 (새 코스 만들기의 [달력 보기]).
 * 오늘 전 날짜와 maxDays 뒤 날짜는 누를 수 없어요.
 */
export function DateCalendar({
  value,
  onPick,
  maxDays = 180,
}: {
  /** 고른 날짜 YYYY-MM-DD */
  value: string;
  onPick: (iso: string) => void;
  maxDays?: number;
}) {
  const now = new Date();
  const today = isoOf(now);
  const last = isoOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + maxDays));
  const init = value ? new Date(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
  const [month, setMonth] = useState(init);

  const y = month.getFullYear();
  const m = month.getMonth();
  const firstDow = new Date(y, m, 1).getDay();
  const days = new Date(y, m + 1, 0).getDate();
  const cells: (number | null)[] = [...Array.from({ length: firstDow }, () => null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const canPrev = y > now.getFullYear() || (y === now.getFullYear() && m > now.getMonth());
  const lastDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + maxDays);
  const canNext = y < lastDate.getFullYear() || (y === lastDate.getFullYear() && m < lastDate.getMonth());

  return (
    <div className="pb-2">
      <div className="mb-3 flex items-center justify-between">
        <button
          onClick={() => setMonth(new Date(y, m - 1, 1))}
          disabled={!canPrev}
          aria-label="이전 달"
          className="flex h-10 w-10 items-center justify-center rounded-full text-stone active:bg-sand disabled:opacity-30"
        >
          <ChevronLeft size={20} />
        </button>
        <p className="font-num text-[16px] font-bold">
          {y}년 {m + 1}월
        </p>
        <button
          onClick={() => setMonth(new Date(y, m + 1, 1))}
          disabled={!canNext}
          aria-label="다음 달"
          className="flex h-10 w-10 items-center justify-center rounded-full text-stone active:bg-sand disabled:opacity-30"
        >
          <ChevronRight size={20} />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-y-1 text-center">
        {WEEKDAYS.map((w, i) => (
          <span key={w} className={cn("pb-1 text-[11px] font-medium", i === 0 ? "text-red-500" : i === 6 ? "text-sage-ink" : "text-stone")}>
            {w}
          </span>
        ))}
        {cells.map((d, i) => {
          if (!d) return <span key={`e${i}`} />;
          const iso = isoOf(new Date(y, m, d));
          const off = iso < today || iso > last;
          const on = iso === value;
          const dow = (firstDow + d - 1) % 7;
          return (
            <button
              key={iso}
              disabled={off}
              onClick={() => onPick(iso)}
              aria-pressed={on}
              aria-label={`${m + 1}월 ${d}일 ${WEEKDAYS[dow]}요일`}
              className={cn(
                "mx-auto flex h-11 w-11 flex-col items-center justify-center rounded-full font-num text-[15px] font-semibold",
                on ? "bg-primary text-white" : off ? "text-gray-300" : dow === 0 ? "text-red-500 active:bg-sand" : dow === 6 ? "text-sage-ink active:bg-sand" : "text-foreground active:bg-sand",
              )}
            >
              {d}
              {iso === today && <span className={cn("-mt-0.5 text-[9px] font-medium", on ? "text-white/85" : "text-primary")}>오늘</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
