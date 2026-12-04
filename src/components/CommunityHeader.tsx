"use client";

import { forwardRef } from "react";
import { CommunityTabs } from "@/components/CommunityTabs";
import { RefreshButton } from "@/components/PullToRefresh";
import { cn } from "@/lib/utils";

/**
 * [코스]·[직장인] 커뮤니티가 같이 쓰는 머리 (두 화면을 오갈 때 글자 크기·줄 높이·위치가 그대로예요)
 *  1줄: 맘대로 로고 ─ 오른쪽 위치 버튼(`place`)
 *  2줄: [코스] [직장인] 전환 + [↻] ─ 오른쪽 '…만 보기' 토글(`toggle`)
 *  3줄: 탭·필터(`children`)
 */
export function CommunityHeader({
  active,
  place,
  toggle,
  children,
}: {
  active: "course" | "office";
  place: React.ReactNode;
  toggle: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <header className="sticky top-0 z-20 border-b border-line/70 bg-background/90 px-5 pt-4 pb-3 backdrop-blur">
      <div className="flex h-9 items-center justify-between gap-3">
        <h1 className="flex shrink-0 items-baseline gap-1 text-[24px] font-extrabold tracking-[-0.04em] text-foreground">
          맘대로<span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
        </h1>
        <div className="flex min-w-0 items-center gap-1.5">{place}</div>
      </div>
      <div className="mt-2.5 flex h-9 items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <CommunityTabs active={active} />
          <RefreshButton className="-mt-1.5" />
        </div>
        {toggle}
      </div>
      <div className="mt-2 flex h-9 items-center gap-2">{children}</div>
    </header>
  );
}

/** 1줄 오른쪽 위치 버튼 (지역·내 위치·기준 위치) */
export const HeaderPill = forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }>(function HeaderPill(
  { on, className, children, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      {...rest}
      className={cn(
        "flex h-9 min-w-0 items-center gap-1 rounded-full border px-3 text-[13px] font-semibold transition",
        on ? "border-primary bg-primary-soft text-primary" : "border-line bg-surface text-foreground",
        className,
      )}
    >
      {children}
    </button>
  );
});

/** 2줄 오른쪽 '…만 보기' 토글 */
export function ToggleChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        "flex h-8 shrink-0 items-center gap-1 rounded-full border px-3 text-[12px] font-semibold transition",
        on ? "border-primary bg-primary-soft text-primary" : "border-line bg-surface text-stone",
      )}
    >
      {children}
    </button>
  );
}

/** 3줄 왼쪽 세 칸 탭 (둘러보기·인기순·최신순 / 전체·식당·카페) */
export function Segmented<K extends string>({ value, onChange, items }: { value: K; onChange: (k: K) => void; items: readonly (readonly [K, string])[] }) {
  return (
    <div className="flex h-9 shrink-0 items-center rounded-full bg-sand p-1 text-[13px] font-semibold">
      {items.map(([k, label]) => (
        <button
          key={k}
          onClick={() => onChange(k)}
          aria-pressed={value === k}
          className={cn("h-7 rounded-full px-3 transition", value === k ? "bg-surface text-foreground shadow-sm" : "text-stone")}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
