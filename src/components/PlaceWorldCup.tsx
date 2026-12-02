"use client";

import { useEffect, useMemo, useState } from "react";
import { Crown, Loader2, RefreshCw, RotateCcw, Undo2 } from "lucide-react";
import type { Place } from "@/lib/types";
import { categoryLabel, cn } from "@/lib/utils";
import { MockPhoto } from "./ui";

export interface CupMeta {
  /** 카드 아래 작은 정보 (예: "350m", "이동 +4분") */
  chips: { text: string; tone?: "good" | "bad" }[];
  /** 그 시간에 문을 닫거나 쉬는 날이면 경고 한 줄 */
  warn?: string;
}

/** 카드 아래 한 줄 소개 (기본 문구는 빼고, 없으면 분류) */
function blurbOf(p: Place) {
  const generic = /매장이에요$|동선에 잘 맞는 곳이에요$/;
  const cands = [p.blurb, p.summary?.[0], p.reason];
  return cands.find((t) => t && !generic.test(t))?.trim() || categoryLabel(p.category);
}

/** out = 대결에서 진 후보 (정하면 다시는 추천하지 않아요) */
type State = { champ: number; queue: number[]; round: number; out: number[] };

/**
 * 장소 바꾸기 월드컵: 지금 장소 vs 예비안 하나씩. 고른 쪽이 남고, 다음 후보가 도전해요.
 * 후보 순서는 서버가 정한 순서 그대로 (식사: 1순위 → 2순위 → 새 계열 → 또 새 계열 → 랜덤).
 */
export function PlaceWorldCup({
  options,
  selected,
  pending,
  failed,
  metaOf,
  onRetry,
  onChoose,
  onMore,
}: {
  options: Place[];
  /** 지금 코스에 들어 있는 장소 (options 인덱스) */
  selected: number;
  /** 예비안을 찾는 중 */
  pending?: boolean;
  failed?: boolean;
  metaOf: (k: number) => CupMeta;
  onRetry: () => void;
  /** 우승한 장소로 정하기. lost = 대결에서 진 후보 (다시 추천하지 않아요), 아직 대결 안 한 후보는 그대로 남아요 */
  onChoose: (k: number, lost: number[]) => void;
  /** 새 후보 받기 (지금 예비안은 버리고 다시 찾아요) */
  onMore?: () => void;
}) {
  const challengers = useMemo(() => options.map((_, k) => k).filter((k) => k !== selected), [options, selected]);
  const fresh = (): State => ({ champ: selected, queue: challengers, round: 1, out: [] });
  const [st, setSt] = useState<State>(fresh);
  const [history, setHistory] = useState<State[]>([]);
  /** 방금 진 쪽 (사라지는 애니메이션용) */
  const [leaving, setLeaving] = useState<"left" | "right" | null>(null);

  // 예비안이 새로 도착하면(찾는 중 → 다 받음) 처음부터
  const sig = options.map((o) => o.id).join("|");
  useEffect(() => {
    setSt(fresh());
    setHistory([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, selected]);

  const total = challengers.length;
  const challenger = st.queue[0];
  const done = challenger === undefined;

  const pick = (side: "left" | "right") => {
    if (done || leaving) return;
    navigator.vibrate?.(8);
    setLeaving(side === "left" ? "right" : "left");
    setTimeout(() => {
      setHistory((h) => [...h, st]);
      setSt((s) => ({
        champ: side === "left" ? s.champ : s.queue[0],
        queue: s.queue.slice(1),
        round: s.round + 1,
        out: [...s.out, side === "left" ? s.queue[0] : s.champ],
      }));
      setLeaving(null);
    }, 220);
  };
  const undo = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    setSt(prev);
  };
  const restart = () => {
    setHistory([]);
    setSt(fresh());
  };

  // PC: ← → 키로도 고를 수 있어요
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") pick("left");
      if (e.key === "ArrowRight") pick("right");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!total) {
    return (
      <div className="px-5 pb-2">
        {pending && !failed ? (
          <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-[22px] border border-dashed border-line-strong text-sm text-stone">
            <Loader2 size={20} className="animate-spin text-primary" />
            대결할 후보를 찾고 있어요
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-[22px] bg-sand px-4 py-6 text-center text-sm text-gray-600">
            {failed ? "후보를 불러오지 못했어요" : "근처에서 대신 갈 만한 곳을 찾지 못했어요"}
            <button onClick={onRetry} className="flex h-10 items-center gap-1 rounded-full bg-primary-soft px-4 text-[13px] font-bold text-primary">
              <RefreshCw size={13} /> 다시 찾기
            </button>
          </div>
        )}
      </div>
    );
  }

  if (done) {
    const winner = options[st.champ];
    const changed = st.champ !== selected;
    return (
      <div className="px-5 pb-2">
        <p className="mb-3 flex items-center justify-center gap-1.5 text-[13px] font-bold text-primary">
          <Crown size={15} /> {changed ? "최종 우승" : "지금 장소가 끝까지 살아남았어요"}
        </p>
        <div className="mx-auto w-[62%] min-w-[190px] animate-pop-in">
          <CupCard place={winner} tag={changed ? winner.altTag : "지금 장소"} meta={metaOf(st.champ)} highlight />
        </div>
        <div className="mt-5 flex flex-col gap-2">
          {changed ? (
            <button onClick={() => onChoose(st.champ, st.out)} className="h-13 rounded-2xl bg-primary py-3.5 text-[15px] font-bold text-white active:bg-primary-strong">
              {winner.name}(으)로 바꾸기
            </button>
          ) : (
            <button onClick={() => onChoose(selected, st.out)} className="h-13 rounded-2xl bg-primary py-3.5 text-[15px] font-bold text-white active:bg-primary-strong">
              그대로 두기
            </button>
          )}
          <p className="text-center text-[11.5px] text-stone">진 후보는 다시 추천하지 않고, 다음엔 새 후보로 대결해요</p>
          <div className="flex gap-2">
            <button onClick={restart} className="flex h-11 flex-1 items-center justify-center gap-1 rounded-2xl bg-sand text-[13px] font-semibold text-gray-600">
              <RotateCcw size={14} /> 처음부터 다시
            </button>
            {onMore && (
              <button onClick={onMore} className="flex h-11 flex-1 items-center justify-center gap-1 rounded-2xl border border-line text-[13px] font-semibold text-stone">
                <RefreshCw size={14} /> 새 후보 받기
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const left = options[st.champ];
  const right = options[challenger];
  return (
    <div className="px-4 pb-2">
      {/* 진행: 1 / 5 라운드 */}
      <div className="mb-3 flex items-center gap-3 px-1">
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-line">
          <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${((st.round - 1) / total) * 100}%` }} />
        </div>
        <span className="font-num text-[12px] font-medium text-stone">
          <span className="text-foreground">{String(st.round).padStart(2, "0")}</span> / {String(total).padStart(2, "0")}
        </span>
      </div>
      <div className="relative grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => pick("left")}
          aria-label={`${left.name} 고르기`}
          className={cn("text-left transition duration-200", leaving === "left" && "-translate-x-6 scale-95 opacity-0")}
        >
          <CupCard place={left} tag={st.champ === selected ? "지금 장소" : left.altTag} meta={metaOf(st.champ)} side="A" crown={st.round > 1} />
        </button>
        <button
          key={right.id}
          type="button"
          onClick={() => pick("right")}
          aria-label={`${right.name} 고르기`}
          className={cn("animate-pop-in text-left transition duration-200", leaving === "right" && "translate-x-6 scale-95 opacity-0")}
        >
          <CupCard place={right} tag={right.altTag} meta={metaOf(challenger)} side="B" />
        </button>
        <span className="font-ordinal pointer-events-none absolute top-[34%] left-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-surface text-[13px] text-stone shadow-sm">
          vs
        </span>
      </div>
      <div className="mt-3 flex items-center justify-center gap-4 text-[12.5px] font-semibold text-stone">
        <span>더 끌리는 곳을 눌러 주세요</span>
        <button onClick={undo} disabled={!history.length} className="flex items-center gap-1 rounded-full px-2 py-1.5 disabled:opacity-30">
          <Undo2 size={13} /> 되돌리기
        </button>
        {st.champ !== selected && (
          <button onClick={() => onChoose(st.champ, st.out)} className="rounded-full px-2 py-1.5 text-primary">
            여기서 정하기
          </button>
        )}
      </div>
    </div>
  );
}

/** 길쭉한 트럼프 카드: 위는 사진, 아래는 한 줄 소개 */
function CupCard({
  place,
  tag,
  meta,
  side,
  crown,
  highlight,
}: {
  place: Place;
  tag?: string;
  meta: CupMeta;
  side?: "A" | "B";
  crown?: boolean;
  highlight?: boolean;
}) {
  return (
    <span
      className={cn(
        "flex aspect-[5/8] w-full flex-col overflow-hidden rounded-[22px] border bg-surface shadow-[0_12px_32px_rgba(30,29,27,0.06)] active:scale-[0.98]",
        highlight ? "border-primary ring-4 ring-primary-soft" : "border-line",
      )}
    >
      <MockPhoto place={place} className="h-[52%] w-full shrink-0" emojiSize="text-5xl">
        {side && (
          <span
            className={cn(
              "font-ordinal absolute top-2 left-2 flex h-7 w-7 items-center justify-center rounded-full bg-surface/90 text-[14px]",
              side === "A" ? "text-primary" : "text-sage-ink",
            )}
          >
            {crown ? <Crown size={14} /> : side}
          </span>
        )}
      </MockPhoto>
      <span className="flex min-h-0 flex-1 flex-col p-3">
        {tag && (
          <span className="mb-1 self-start truncate rounded-full bg-sand px-2 py-0.5 text-[10.5px] font-semibold text-stone max-w-full">{tag}</span>
        )}
        <span className="line-clamp-2 text-[15px] leading-snug font-bold tracking-[-0.02em] break-keep">{place.name}</span>
        <span className="mt-1 line-clamp-3 text-[12px] leading-snug text-gray-600 break-keep">{blurbOf(place)}</span>
        <span className="mt-auto flex flex-wrap gap-1 pt-1.5">
          {meta.warn && <span className="rounded-full bg-[#fbf3e8] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#8a5a24]">{meta.warn}</span>}
          {meta.chips.map((c) => (
            <span
              key={c.text}
              className={cn(
                "font-num rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold",
                c.tone === "good" ? "bg-sage text-sage-ink" : c.tone === "bad" ? "bg-[#fbf3e8] text-[#8a5a24]" : "bg-sand text-stone",
              )}
            >
              {c.text}
            </span>
          ))}
        </span>
      </span>
    </span>
  );
}
