"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, Loader2, RotateCw } from "lucide-react";
import { cn } from "@/lib/utils";

/** 하단 탭을 지금 보고 있는 화면에서 한 번 더 누르면 보내는 이벤트 (AppShell → 화면) */
export const TAB_RETAP_EVENT = "mamdaero:tab-retap";

/** 손가락을 이만큼(화면 px, 당김 저항 적용 후) 끌어야 새로고침돼요. 덜 당기고 놓으면 그냥 돌아가요 */
const THRESHOLD = 72;
const MAX_PULL = 120;
/** 손가락 이동의 절반만 따라와요 (실제로는 약 145px 끌어야 새로고침) */
const RESIST = 0.5;
/** 새로고침 표시를 최소 이 시간은 보여 줘요 (너무 빨리 사라지면 됐는지 몰라요) */
const MIN_SPIN_MS = 500;

/**
 * 맨 위에서 아래로 당겼다 놓으면 새로고침 + 하단 탭 다시 누르기 새로고침.
 * 화면 맨 위(스크롤 0)에서 시작한 세로 끌기만 받고, 열린 창(dialog)이 있으면 무시해요.
 */
export function PullToRefresh({ onRefresh, disabled }: { onRefresh: () => Promise<unknown> | void; disabled?: boolean }) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const pullRef = useRef(0);
  const cb = useRef(onRefresh);
  cb.current = onRefresh;

  const run = useRef(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const started = Date.now();
    try {
      await cb.current();
    } finally {
      const wait = MIN_SPIN_MS - (Date.now() - started);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      busyRef.current = false;
      setBusy(false);
      pullRef.current = 0;
      setPull(0);
    }
  });

  // 하단 탭 다시 누르기
  useEffect(() => {
    if (disabled) return;
    const onRetap = () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
      void run.current();
    };
    window.addEventListener(TAB_RETAP_EVENT, onRetap);
    return () => window.removeEventListener(TAB_RETAP_EVENT, onRetap);
  }, [disabled]);

  // 당겨서 새로고침
  useEffect(() => {
    if (disabled) return;
    const root = document.documentElement;
    const prevOverscroll = root.style.overscrollBehaviorY;
    // 브라우저 자체 당겨서 새로고침(페이지 전체 다시 불러오기)은 끄고 우리 것만
    root.style.overscrollBehaviorY = "contain";

    let startY = 0;
    let startX = 0;
    let tracking = false;
    let pulling = false;

    const set = (v: number) => {
      pullRef.current = v;
      setPull(v);
    };
    const onStart = (e: TouchEvent) => {
      if (busyRef.current || e.touches.length !== 1 || window.scrollY > 0) return;
      if (document.querySelector('[role="dialog"]')) return;
      const t = e.target as Element | null;
      if (t?.closest?.("[data-no-pull]")) return;
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      tracking = true;
      pulling = false;
    };
    const onMove = (e: TouchEvent) => {
      if (!tracking) return;
      const dy = e.touches[0].clientY - startY;
      const dx = e.touches[0].clientX - startX;
      if (!pulling) {
        if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
          tracking = false; // 가로 끌기(칩 목록 등)는 놓아 줘요
          return;
        }
        if (dy < 6 || window.scrollY > 0) {
          if (dy < -4) tracking = false;
          return;
        }
        pulling = true;
      }
      if (e.cancelable) e.preventDefault();
      set(Math.min(MAX_PULL, Math.max(0, dy * RESIST)));
    };
    const onEnd = () => {
      if (!tracking) return;
      tracking = false;
      if (!pulling) return;
      pulling = false;
      if (pullRef.current >= THRESHOLD) {
        set(THRESHOLD * 0.8);
        void run.current();
      } else set(0);
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      root.style.overscrollBehaviorY = prevOverscroll;
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [disabled]);

  const shown = busy ? Math.max(pull, THRESHOLD * 0.8) : pull;
  const ready = pull >= THRESHOLD;
  if (!shown && !busy) return null;
  return (
    <div
      className="pointer-events-none fixed top-0 left-1/2 z-40 flex w-full max-w-[430px] justify-center"
      style={{ transform: `translate(-50%, ${shown - 44}px)`, transition: pull && !busy ? "none" : "transform 200ms ease-out" }}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-1.5 rounded-full border border-line bg-surface py-2 pr-3.5 pl-2.5 text-[12px] font-semibold text-stone shadow-[0_6px_18px_-10px_rgba(30,29,27,0.35)]">
        {busy ? (
          <>
            <Loader2 size={16} className="animate-spin text-primary" />
            새로고침 중…
          </>
        ) : ready ? (
          <>
            <RotateCw size={16} className="text-primary" />
            <span className="text-foreground">놓으면 새로고침</span>
          </>
        ) : (
          <>
            <ArrowDown size={16} style={{ transform: `rotate(${(pull / THRESHOLD) * 180}deg)` }} className="transition-none" />
            조금 더 당겨 주세요
          </>
        )}
      </div>
    </div>
  );
}

/** 커뮤니티 머리의 새로고침 버튼 (탭 다시 누르기와 같은 동작: 맨 위로 + 새로고침 표시) */
export function RefreshButton({ className }: { className?: string }) {
  return (
    <button
      onClick={() => window.dispatchEvent(new Event(TAB_RETAP_EVENT))}
      aria-label="새로고침"
      title="새로고침"
      className={cn("flex h-8 w-8 items-center justify-center rounded-full text-stone transition hover:bg-sand active:bg-sand", className)}
    >
      <RotateCw size={16} />
    </button>
  );
}
