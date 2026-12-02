"use client";

import { useEffect, useRef, useState } from "react";
import { Undo2 } from "lucide-react";
import { SWIPE_CARDS, type SwipeAnswer } from "@/lib/taste";
import { cn } from "@/lib/utils";

/** 이만큼 밀면 선택 */
const COMMIT_PX = 84;
/** 짧게 휙 던져도 선택 (px/ms) */
const FLING_V = 0.5;
const FLING_MIN_PX = 28;
const LEAVE_MS = 300;

/**
 * 밸런스 게임 6장 — 100% 스와이프 전용.
 * 왼쪽으로 밀면 A, 오른쪽으로 밀면 B (터치·마우스 드래그). A/B 버튼은 없고,
 * 아래에 작은 [되돌리기]·[상관없음] 텍스트 링크만 둡니다. PC는 ← ↓ → 키로도 고를 수 있어요(접근성).
 */
export function SwipeDeck({
  pos,
  onAnswer,
  onUndo,
}: {
  /** 지금 보고 있는 카드 (0~5) */
  pos: number;
  onAnswer: (a: SwipeAnswer) => void;
  onUndo: () => void;
}) {
  const [dx, setDx] = useState(0);
  const [dy, setDy] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [leaving, setLeaving] = useState<SwipeAnswer | null>(null);
  /** 한 번이라도 카드를 잡았으면 흔들림 힌트를 멈춰요 */
  const [touched, setTouched] = useState(false);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const track = useRef<{ x: number; t: number }[]>([]);
  const buzzed = useRef(false);
  const card = SWIPE_CARDS[pos];
  const next = SWIPE_CARDS[pos + 1];

  const commit = (a: SwipeAnswer) => {
    if (leaving) return;
    setTouched(true);
    setDragging(false);
    setLeaving(a);
    window.setTimeout(() => {
      onAnswer(a);
      setLeaving(null);
      setDx(0);
      setDy(0);
    }, LEAVE_MS);
  };

  // 키보드 (PC 접근성)
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === "ArrowLeft") commitRef.current("A");
      else if (e.key === "ArrowRight") commitRef.current("B");
      else if (e.key === "ArrowDown") commitRef.current("any");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!card) return null;

  const onDown = (e: React.PointerEvent) => {
    if (leaving) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    track.current = [{ x: e.clientX, t: e.timeStamp }];
    buzzed.current = false;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragging(true);
    setTouched(true);
  };
  const onMove = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const nx = e.clientX - s.x;
    setDx(nx);
    setDy((e.clientY - s.y) * 0.18);
    track.current.push({ x: e.clientX, t: e.timeStamp });
    if (track.current.length > 6) track.current.shift();
    // 선택선을 넘는 순간 살짝 '톡'
    if (Math.abs(nx) >= COMMIT_PX && !buzzed.current) {
      buzzed.current = true;
      navigator.vibrate?.(8);
    } else if (Math.abs(nx) < COMMIT_PX) buzzed.current = false;
  };
  const onUp = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    start.current = null;
    setDragging(false);
    const pts = track.current;
    const first = pts[0];
    const last = pts[pts.length - 1];
    const v = first && last && last.t > first.t ? (last.x - first.x) / (last.t - first.t) : 0;
    const flung = Math.abs(v) >= FLING_V && Math.abs(dx) >= FLING_MIN_PX && Math.sign(v) === Math.sign(dx);
    if (dx <= -COMMIT_PX || (flung && dx < 0)) commit("A");
    else if (dx >= COMMIT_PX || (flung && dx > 0)) commit("B");
    else {
      setDx(0);
      setDy(0);
    }
  };

  const x = leaving === "A" ? -560 : leaving === "B" ? 560 : leaving === "any" ? 0 : dx;
  const y = leaving === "any" ? 90 : leaving ? dy + 24 : dy;
  const rot = Math.max(-18, Math.min(18, x / 14));
  const lean: "A" | "B" | null = x < -16 ? "A" : x > 16 ? "B" : null;
  const strength = Math.min(1, Math.abs(x) / COMMIT_PX);
  const showHint = pos === 0 && !touched;

  return (
    <div className="flex flex-1 flex-col">
      {/* 진행률 */}
      <div className="flex items-center gap-3">
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-line">
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out"
            style={{ width: `${((pos + 1) / SWIPE_CARDS.length) * 100}%` }}
          />
        </div>
        <span className="font-num text-[12px] font-medium text-stone">
          <span className="text-foreground">{String(pos + 1).padStart(2, "0")}</span> / {String(SWIPE_CARDS.length).padStart(2, "0")}
        </span>
      </div>

      {/* 카드 더미 */}
      <div className="relative mx-auto mt-6 h-[372px] w-full max-w-[340px] select-none">
        {next && (
          <div
            className={cn(
              "absolute inset-0 rounded-[22px] border border-line bg-surface p-3 pb-14",
              !dragging && "transition-[transform,opacity] duration-300 ease-out",
            )}
            style={{
              transform: `translateY(${14 - 14 * strength}px) scale(${0.93 + 0.07 * strength}) rotate(${(1 - strength) * 1.5}deg)`,
              opacity: 0.55 + 0.45 * strength,
            }}
            aria-hidden
          >
            <CardFace card={next} index={pos + 1} />
          </div>
        )}

        {/* 첫 카드는 좌우로 살짝 흔들어 '밀 수 있다'는 힌트 */}
        <div key={card.key} className={cn("absolute inset-0 animate-pop-in", showHint && "animate-swipe-hint")}>
          <div
            role="group"
            aria-roledescription="스와이프 카드"
            aria-label={`${card.title}: 왼쪽으로 밀면 ${card.a.label}, 오른쪽으로 밀면 ${card.b.label}`}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            className="absolute inset-0 cursor-grab rounded-[22px] border border-line bg-surface p-3 pb-14 shadow-[0_12px_32px_rgba(30,29,27,0.06)] active:cursor-grabbing"
            style={{
              transform: `translate3d(${x}px, ${y}px, 0) rotate(${rot}deg)`,
              transformOrigin: "50% 115%",
              opacity: leaving ? 0 : 1,
              touchAction: "pan-y",
              willChange: "transform",
              transition: dragging
                ? "none"
                : leaving
                  ? `transform ${LEAVE_MS}ms cubic-bezier(0.2, 0.7, 0.3, 1), opacity ${LEAVE_MS}ms ease-in`
                  : "transform 460ms cubic-bezier(0.34, 1.56, 0.64, 1), opacity 200ms ease-out",
            }}
          >
            <CardFace card={card} index={pos} lean={lean} strength={strength} />

            {/* 선택 스탬프 */}
            {lean && (
              <span
                aria-hidden
                className={cn(
                  "pointer-events-none absolute top-7 rounded-lg border-[2.5px] bg-white/85 px-3 py-1 text-[13px] font-extrabold tracking-[-0.01em]",
                  lean === "A" ? "right-6 border-primary text-primary" : "left-6 border-sage-ink text-sage-ink",
                )}
                style={{
                  opacity: Math.min(1, 0.15 + strength),
                  transform: `rotate(${lean === "A" ? 10 : -10}deg) scale(${0.72 + strength * 0.28})`,
                }}
              >
                {lean} · {lean === "A" ? card.a.short : card.b.short}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 안내 문구 */}
      <p className="mt-5 text-center text-[12.5px] font-medium text-stone" aria-hidden>
        <span className="animate-nudge-left">←</span> 왼쪽 / 오른쪽으로 밀어서 선택 <span className="animate-nudge-right">→</span>
      </p>

      {/* 되돌리기 · 상관없음 (작은 텍스트 링크) */}
      <div className="mt-auto flex items-center justify-center gap-5 pt-8 text-[13px] font-semibold text-stone">
        <button
          onClick={onUndo}
          disabled={pos === 0 || !!leaving}
          className="flex items-center gap-1 rounded-full px-2 py-1.5 underline-offset-4 hover:underline disabled:opacity-30 disabled:hover:no-underline"
        >
          <Undo2 size={14} /> 되돌리기
        </button>
        <span className="h-3 w-px bg-line-strong" aria-hidden />
        <button
          onClick={() => commit("any")}
          disabled={!!leaving}
          className="rounded-full px-2 py-1.5 underline-offset-4 hover:underline disabled:opacity-30"
        >
          상관없음
        </button>
      </div>
    </div>
  );
}

function CardFace({
  card,
  index,
  lean,
  strength = 0,
}: {
  card: (typeof SWIPE_CARDS)[number];
  index: number;
  lean?: "A" | "B" | null;
  strength?: number;
}) {
  return (
    <div className="relative h-full">
      {/* 두 장의 사진 (A | B) */}
      <div className="relative grid h-full grid-cols-2 gap-2">
        {(["A", "B"] as const).map((side) => {
          const s = side === "A" ? card.a : card.b;
          const on = lean === side;
          const off = lean && lean !== side;
          return (
            <div
              key={side}
              className={cn(
                "flex flex-col items-center justify-center rounded-[14px] px-2 text-center transition-[box-shadow] duration-150",
                side === "A" ? "bg-primary-soft" : "bg-sage",
                on && (side === "A" ? "ring-2 ring-primary/70" : "ring-2 ring-sage-ink/60"),
              )}
              style={{
                opacity: off ? 1 - strength * 0.55 : 1,
                transform: on ? `scale(${1 + strength * 0.03})` : undefined,
              }}
            >
              <span className={cn("font-ordinal mb-2 text-[15px]", side === "A" ? "text-primary" : "text-sage-ink")}>{side}</span>
              <span className="text-[46px] leading-none">{s.emoji}</span>
              <span className="mt-3 text-[14.5px] leading-snug font-bold tracking-[-0.02em] break-keep">{s.label}</span>
              <span className="mt-2 text-[11px] text-stone">{side === "A" ? "← 왼쪽" : "오른쪽 →"}</span>
            </div>
          );
        })}
        <span className="font-ordinal absolute top-1/2 left-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-surface text-[13px] text-stone">
          vs
        </span>
      </div>
      {/* 폴라로이드 아래 여백의 손글씨 캡션 */}
      <div className="absolute inset-x-1 -bottom-11 flex items-baseline justify-between gap-2">
        <p className="truncate text-[17px] font-extrabold tracking-[-0.03em]">{card.title}</p>
        <span className="font-num shrink-0 text-[11px] text-stone">No.{String(index + 1).padStart(2, "0")}</span>
      </div>
    </div>
  );
}
