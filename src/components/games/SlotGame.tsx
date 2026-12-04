"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, LockOpen, Sparkles } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { mixSummary } from "@/lib/courseMix";
import { NEW_COURSE_DRAFT_KEY, SLOT_REELS, isSlotCombo, slotDraft, spinSlot, type SlotCombo, type SlotItem } from "@/lib/games";
import { rangeLabel } from "@/lib/timeRange";
import type { CourseMix } from "@/lib/types";
import { cn } from "@/lib/utils";

const STORE_KEY = "mamdaero:course-slot:v1";
/** 릴 한 칸 높이(px). 창에는 3칸이 보이고 가운데 칸이 결과예요 */
const H = 64;
/** 릴마다 멈추는 시각(ms): 왼쪽부터 하나씩 */
const STOP_MS = [1500, 2200, 2900];
/** 돌 때 지나가는 칸 수 */
const SPIN_ROWS = [16, 22, 28];

interface Reel {
  strip: SlotItem[];
  /** 가운데 칸에 오는 strip 위치 */
  k: number;
  dur: number;
}

const itemOf = (reel: number, id: string) => SLOT_REELS[reel].items.find((it) => it.id === id) ?? SLOT_REELS[reel].items[0];
const randomItem = (reel: number, not?: string) => {
  const list = SLOT_REELS[reel].items.filter((it) => it.id !== not);
  return list[Math.floor(Math.random() * list.length)];
};
/** 가만히 있을 때: 위·아래 칸은 아무거나 */
const restReel = (reel: number, id: string): Reel => ({ strip: [randomItem(reel, id), itemOf(reel, id), randomItem(reel, id)], k: 1, dur: 0 });

function readDraft(): unknown {
  try {
    return JSON.parse(localStorage.getItem(NEW_COURSE_DRAFT_KEY) ?? "null");
  } catch {
    return null;
  }
}

/**
 * 코스 슬롯머신: 지역 × 분위기 × 할 것 릴 3개가 돌다가 왼쪽부터 하나씩 멈춰요.
 * 마음에 드는 칸은 고정하고 나머지만 다시 돌릴 수 있고, [이 조합으로 코스 만들기]를 누르면
 * 새 코스 만들기 임시 저장에 지역·코스 구성·직접 입력 메모를 채워 /my-courses/new로 넘어가요 (로그인 필요).
 */
export function SlotGame() {
  const app = useApp();
  const router = useRouter();
  const [combo, setCombo] = useState<SlotCombo | null>(null);
  const [reels, setReels] = useState<Reel[] | null>(null);
  const [locked, setLocked] = useState([false, false, false]);
  const [phase, setPhase] = useState<"idle" | "spinning" | "done">("idle");
  const [stopped, setStopped] = useState([true, true, true]);
  const timers = useRef<number[]>([]);

  // 지난번 조합 (로그인하러 다녀와도 그대로)
  useEffect(() => {
    let saved: unknown = null;
    try {
      saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null");
    } catch {}
    if (isSlotCombo(saved)) {
      setCombo(saved);
      setReels(saved.map((id, i) => restReel(i, id)));
      setPhase("done");
    } else {
      const c = spinSlot(null);
      setReels(c.map((id, i) => restReel(i, id)));
    }
    const list = timers.current;
    return () => list.forEach((t) => window.clearTimeout(t));
  }, []);

  const spin = () => {
    if (phase === "spinning" || !reels) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const next = spinSlot(combo, locked);
    // 1) 지금 칸에서 시작하는 긴 띠를 깔고 (움직임 없이)
    const strips = reels.map((r, i) => {
      if (combo && locked[i]) return r;
      const cur = r.strip[r.k];
      const fill = Array.from({ length: reduce ? 3 : SPIN_ROWS[i] }, () => randomItem(i));
      const strip = [r.strip[r.k - 1] ?? randomItem(i), cur, ...fill, itemOf(i, next[i]), randomItem(i, next[i])];
      return { strip, k: 1, dur: 0 };
    });
    setReels(strips);
    setStopped(strips.map((_, i) => !!combo && locked[i]));
    setPhase("spinning");
    const durOf = (i: number) => (combo && locked[i] ? 0 : reduce ? 300 : STOP_MS[i]);
    const longest = Math.max(...SLOT_REELS.map((_, i) => durOf(i)));
    // 다 멈췄을 때
    const done = () => {
      setPhase("done");
      setCombo(next);
      setStopped([true, true, true]);
      setReels((list) => list?.map((r, i) => ({ strip: [r.strip[r.k - 1] ?? randomItem(i), itemOf(i, next[i]), r.strip[r.k + 1] ?? randomItem(i)], k: 1, dur: 0 })) ?? list);
      navigator.vibrate?.([12, 40, 12]);
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(next));
      } catch {}
    };
    // 2) 다음 그림에서 끝 칸으로 미끄러지고, 가장 늦은 릴이 멈출 때 결과 (transitionend가 안 오는 기기도 있어서 시간으로)
    timers.current.forEach((t) => window.clearTimeout(t));
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        setReels((list) => list?.map((r, i) => (durOf(i) ? { ...r, k: r.strip.length - 2, dur: durOf(i) } : r)) ?? list);
        timers.current = [window.setTimeout(done, longest + 120)];
      }),
    );
  };

  const stopOne = (i: number) => {
    setStopped((s) => (s[i] ? s : s.map((v, j) => (j === i ? true : v))));
    navigator.vibrate?.(8);
  };

  const toggleLock = (i: number) => {
    if (phase === "spinning" || !combo) return;
    const next = locked.map((v, j) => (j === i ? !v : v));
    if (next.every(Boolean)) return app.toast("하나는 돌려야 해요");
    setLocked(next);
  };

  /** 넘겨줄 임시 저장 미리 보기 (프로필·날짜·시간대는 지난번 입력 그대로) */
  const preview = useMemo(() => {
    if (!combo) return null;
    const d = slotDraft(readDraft(), combo);
    return { draft: d, time: rangeLabel(d.startMin as number, d.endMin as number), mix: mixSummary(d.mix as CourseMix), note: d.note as string };
  }, [combo]);

  const makeCourse = () => {
    if (!combo) return;
    app.requireLogin(() => {
      try {
        localStorage.setItem(NEW_COURSE_DRAFT_KEY, JSON.stringify(slotDraft(readDraft(), combo)));
      } catch {}
      router.push("/my-courses/new?from=slot");
    });
  };

  if (!reels) return null;
  const items = combo?.map((id, i) => itemOf(i, id));
  return (
    <div className="px-4 pt-4 pb-12">
      <p className="text-center text-[13px] text-stone">어디서 뭐 하지? 돌려서 나온 조합으로 AI가 하루 코스를 짜 드려요</p>

      {/* 기계 */}
      <div className="mt-4 rounded-[28px] border-[1.6px] border-ink bg-surface p-3">
        <div className="flex items-center justify-center gap-1.5 pb-2.5" aria-hidden>
          {Array.from({ length: 9 }, (_, i) => (
            <span
              key={i}
              className={cn("h-2 w-2 rounded-full", i % 2 ? "bg-sand" : "bg-primary", phase === "spinning" && "animate-pulse")}
              style={phase === "spinning" ? { animationDelay: `${(i % 3) * 160}ms` } : undefined}
            />
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {reels.map((r, i) => (
            <div key={SLOT_REELS[i].title} className="min-w-0">
              <p className="mb-1 text-center text-[11px] font-semibold text-stone">{SLOT_REELS[i].title}</p>
              <div
                className={cn("relative overflow-hidden rounded-2xl border bg-paper", locked[i] && combo ? "border-primary" : "border-line")}
                style={{ height: H * 3 }}
                aria-live="polite"
                aria-label={`${SLOT_REELS[i].title}: ${phase === "spinning" && !stopped[i] ? "도는 중" : r.strip[r.k]?.label}`}
              >
                <div
                  style={{
                    transform: `translateY(${(1 - r.k) * H}px)`,
                    transition: r.dur ? `transform ${r.dur}ms cubic-bezier(0.2, 0.75, 0.3, 1.04)` : "none",
                  }}
                  onTransitionEnd={() => stopOne(i)}
                >
                  {r.strip.map((it, j) => (
                    <div
                      key={j}
                      className={cn("flex flex-col items-center justify-center px-1.5 text-center", j !== r.k && "opacity-35")}
                      style={{ height: H }}
                    >
                      <span className="text-[22px] leading-none" aria-hidden>
                        {it.emoji}
                      </span>
                      <span className="mt-1 line-clamp-2 text-[12px] leading-[1.2] font-bold break-keep">{it.label}</span>
                    </div>
                  ))}
                </div>
                {/* 가운데 결과 칸 */}
                <div className="pointer-events-none absolute inset-x-0 border-y border-dashed border-primary/60" style={{ top: H, height: H }} />
                <div className="pointer-events-none absolute inset-x-0 top-0 h-6 bg-gradient-to-b from-paper to-transparent" />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-paper to-transparent" />
              </div>
              <button
                onClick={() => toggleLock(i)}
                disabled={phase === "spinning" || !combo}
                aria-pressed={locked[i]}
                className={cn(
                  "mt-1.5 flex h-10 w-full items-center justify-center gap-1 rounded-full text-[12px] font-semibold disabled:opacity-40",
                  locked[i] && combo ? "bg-primary-soft text-primary" : "text-stone active:bg-sand",
                )}
              >
                {locked[i] && combo ? <Lock size={13} /> : <LockOpen size={13} />}
                {locked[i] && combo ? "고정됨" : "고정"}
              </button>
            </div>
          ))}
        </div>
      </div>

      <button
        onClick={spin}
        disabled={phase === "spinning"}
        className="mt-4 h-12 w-full rounded-2xl bg-ink text-[15px] font-bold text-white active:opacity-90 disabled:bg-line-strong disabled:text-stone"
      >
        {phase === "spinning" ? "돌아가는 중…" : combo ? (locked.some(Boolean) ? "고정한 칸 빼고 다시 돌리기" : "다시 돌리기") : "슬롯 돌리기"}
      </button>

      {combo && items && preview && phase === "done" && (
        <section className="card mt-6 animate-pop-in p-4">
          <p className="text-center text-[13px] font-semibold text-stone">🎉 오늘의 조합</p>
          <h2 className="mt-1 text-center text-[20px] leading-snug font-extrabold tracking-[-0.03em] break-keep">
            {items[0].label}에서 {items[1].label},<br />
            {items[2].label}까지
          </h2>
          <div className="mt-3 flex flex-wrap justify-center gap-1.5">
            {items.map((it, i) => (
              <span key={i} className={cn("flex h-8 items-center gap-1 rounded-full px-3 text-[12px] font-semibold", i === 0 ? "bg-sage text-sage-ink" : "bg-sand")}>
                <span aria-hidden>{it.emoji}</span> {it.label}
              </span>
            ))}
          </div>
          <dl className="mt-4 space-y-2 border-t border-dashed border-line-strong pt-3 text-[13px]">
            <div className="flex gap-3">
              <dt className="w-16 shrink-0 text-stone">지역</dt>
              <dd className="font-semibold">{items[0].label}</dd>
            </div>
            <div className="flex gap-3">
              <dt className="w-16 shrink-0 text-stone">시간대</dt>
              <dd className="font-num font-semibold">{preview.time}</dd>
            </div>
            <div className="flex gap-3">
              <dt className="w-16 shrink-0 text-stone">코스 구성</dt>
              <dd className="font-semibold">{preview.mix}</dd>
            </div>
            <div className="flex gap-3">
              <dt className="w-16 shrink-0 text-stone">요청 메모</dt>
              <dd className="leading-snug">{preview.note}</dd>
            </div>
          </dl>
          <p className="mt-3 text-[11px] leading-relaxed text-stone">취향 프로필·날짜·시간대는 지난번 입력을 이어서 쓰고, 다음 화면에서 모두 바꿀 수 있어요</p>
          <button
            onClick={makeCourse}
            className="mt-4 flex h-12 w-full items-center justify-center gap-1.5 rounded-2xl bg-primary text-[15px] font-bold text-white active:bg-primary-strong"
          >
            <Sparkles size={17} /> 이 조합으로 코스 만들기
          </button>
        </section>
      )}
    </div>
  );
}
