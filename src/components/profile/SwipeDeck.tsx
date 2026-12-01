"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Undo2 } from "lucide-react";
import { SWIPE_CARDS, type SwipeAnswer } from "@/lib/taste";
import { cn } from "@/lib/utils";

const COMMIT_PX = 90;

/**
 * 밸런스 게임 6장: 왼쪽으로 밀면 A, 오른쪽으로 밀면 B (터치·마우스 드래그 모두)
 * 하단 버튼 [A] [상관없음] [B], PC는 ← ↓ → 키로도 고를 수 있어요.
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
  const [dragging, setDragging] = useState(false);
  const [leaving, setLeaving] = useState<SwipeAnswer | null>(null);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const card = SWIPE_CARDS[pos];
  const next = SWIPE_CARDS[pos + 1];

  const commit = (a: SwipeAnswer) => {
    if (leaving) return;
    setDragging(false);
    setLeaving(a);
    window.setTimeout(() => {
      onAnswer(a);
      setLeaving(null);
      setDx(0);
    }, 230);
  };

  // 키보드 (PC)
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
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragging(true);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!start.current || start.current.id !== e.pointerId) return;
    setDx(e.clientX - start.current.x);
  };
  const onUp = (e: React.PointerEvent) => {
    if (!start.current || start.current.id !== e.pointerId) return;
    start.current = null;
    setDragging(false);
    if (dx <= -COMMIT_PX) commit("A");
    else if (dx >= COMMIT_PX) commit("B");
    else setDx(0);
  };

  const x = leaving === "A" ? -520 : leaving === "B" ? 520 : dx;
  const y = leaving === "any" ? 60 : 0;
  const lean = x < -24 ? "A" : x > 24 ? "B" : null;
  const strength = Math.min(1, Math.abs(x) / COMMIT_PX);

  return (
    <div className="flex flex-1 flex-col">
      {/* 진행률 + 되돌리기 */}
      <div className="flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100">
          <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${((pos + 1) / SWIPE_CARDS.length) * 100}%` }} />
        </div>
        <span className="w-9 text-right text-sm font-bold text-gray-500 tabular-nums">
          {pos + 1}/{SWIPE_CARDS.length}
        </span>
        <button
          onClick={onUndo}
          disabled={pos === 0 || !!leaving}
          className="flex items-center gap-1 rounded-full bg-gray-100 px-3 py-1.5 text-xs font-semibold text-gray-600 disabled:opacity-30"
        >
          <Undo2 size={14} /> 되돌리기
        </button>
      </div>

      <p className="mt-5 text-center text-sm text-gray-500">카드를 좋아하는 쪽으로 밀어 주세요</p>

      {/* 카드 더미 */}
      <div className="relative mx-auto mt-4 h-[340px] w-full max-w-[360px] select-none">
        {next && (
          <div className="absolute inset-0 translate-y-3 scale-[0.94] rounded-3xl bg-white opacity-70 shadow-md ring-1 ring-black/5">
            <CardFace card={next} />
          </div>
        )}
        <div
          key={card.key}
          role="group"
          aria-label={`${card.title}: ${card.a.label} 또는 ${card.b.label}`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          className={cn(
            "absolute inset-0 animate-pop-in cursor-grab rounded-3xl bg-white shadow-xl ring-1 ring-black/5 active:cursor-grabbing",
            !dragging && "transition-[transform,opacity] duration-200 ease-out",
          )}
          style={{
            transform: `translate(${x}px, ${y}px) rotate(${x / 16}deg)`,
            opacity: leaving ? 0 : 1,
            touchAction: "pan-y",
          }}
        >
          <CardFace card={card} lean={lean} strength={strength} />
          {lean && (
            <span
              className={cn(
                "absolute top-5 rounded-xl border-2 px-3 py-1 text-sm font-extrabold shadow-sm",
                lean === "A" ? "right-5 rotate-12 border-amber-500 bg-amber-50 text-amber-600" : "left-5 -rotate-12 border-primary bg-primary-soft text-primary",
              )}
              style={{ opacity: 0.4 + strength * 0.6 }}
            >
              {lean} · {lean === "A" ? card.a.short : card.b.short}
            </span>
          )}
        </div>
      </div>

      {/* 버튼 */}
      <div className="mt-auto grid grid-cols-[1fr_auto_1fr] gap-2 pt-8">
        <button
          onClick={() => commit("A")}
          className="flex h-14 items-center justify-center gap-1.5 rounded-2xl border-2 border-amber-400 bg-amber-50 font-bold text-amber-700 active:bg-amber-100"
        >
          <ArrowLeft size={18} strokeWidth={2.6} /> A
        </button>
        <button onClick={() => commit("any")} className="h-14 rounded-2xl bg-gray-100 px-4 text-sm font-semibold text-gray-600 active:bg-gray-200">
          상관없음
        </button>
        <button
          onClick={() => commit("B")}
          className="flex h-14 items-center justify-center gap-1.5 rounded-2xl border-2 border-primary bg-primary-soft font-bold text-primary active:opacity-80"
        >
          B <ArrowRight size={18} strokeWidth={2.6} />
        </button>
      </div>
    </div>
  );
}

function CardFace({
  card,
  lean,
  strength = 0,
}: {
  card: (typeof SWIPE_CARDS)[number];
  lean?: "A" | "B" | null;
  strength?: number;
}) {
  return (
    <div className="flex h-full flex-col p-5">
      <p className="text-center text-xs font-bold tracking-wide text-gray-400">밸런스 게임</p>
      <p className="mt-0.5 text-center text-xl font-extrabold">{card.title}</p>
      <div className="relative mt-4 grid flex-1 grid-cols-2 gap-3">
        {(["A", "B"] as const).map((side) => {
          const s = side === "A" ? card.a : card.b;
          const on = lean === side;
          const off = lean && lean !== side;
          return (
            <div
              key={side}
              className={cn(
                "flex flex-col items-center justify-center rounded-2xl px-2 text-center transition-all",
                side === "A" ? "bg-amber-50" : "bg-primary-soft",
                on && (side === "A" ? "ring-2 ring-amber-400" : "ring-2 ring-primary"),
              )}
              style={{ opacity: off ? 1 - strength * 0.6 : 1, transform: on ? `scale(${1 + strength * 0.04})` : undefined }}
            >
              <span className={cn("mb-2 rounded-full px-2 py-0.5 text-[11px] font-extrabold text-white", side === "A" ? "bg-amber-500" : "bg-primary")}>
                {side}
              </span>
              <span className="text-5xl">{s.emoji}</span>
              <span className="mt-3 text-[15px] leading-snug font-bold break-keep">{s.label}</span>
            </div>
          );
        })}
        <span className="absolute top-1/2 left-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-xs font-black text-gray-500 shadow-md">
          VS
        </span>
      </div>
    </div>
  );
}
