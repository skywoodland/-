"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw, Undo2 } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { CenterBar, NearbyStores, NeedCenter, useGameCenter } from "@/components/games/common";
import { GROUP_HUE, SWIPE_DECK, SWIPE_KEEP, buildDeck, roundName, shuffle, type MenuCard } from "@/lib/games";
import { cn } from "@/lib/utils";

type Phase = "swipe" | "ready" | "cup" | "win";

/**
 * 싫은 것부터 빼기: 메뉴 카드 32장을 왼쪽(별로)·오른쪽(좋아)으로 밀어 16장만 남겨요.
 * 남긴 16장은 무작위로 짝지어 16강 → 8강 → 4강 → 결승 (라운드마다 다시 무작위 매칭).
 * 우승 메뉴는 기준 위치 근처의 실제 가게를 가까운 순으로 보여 줘요.
 */
export function SwipeGame() {
  const app = useApp();
  const gc = useGameCenter();
  const avoid = app.profiles[0]?.taste.avoidFoods ?? [];

  const [deck, setDeck] = useState<MenuCard[]>([]);
  const [idx, setIdx] = useState(0);
  const [kept, setKept] = useState<MenuCard[]>([]);
  const [dropped, setDropped] = useState<MenuCard[]>([]);
  const [phase, setPhase] = useState<Phase>("swipe");
  // 월드컵
  const [round, setRound] = useState<MenuCard[]>([]);
  const [match, setMatch] = useState(0);
  const [winners, setWinners] = useState<MenuCard[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [champ, setChamp] = useState<MenuCard | null>(null);

  const start = useCallback(() => {
    setDeck(buildDeck(avoid));
    setIdx(0);
    setKept([]);
    setDropped([]);
    setRound([]);
    setMatch(0);
    setWinners([]);
    setPicked(null);
    setChamp(null);
    setPhase("swipe");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avoid.join(",")]);
  useEffect(() => start(), [start]);

  /* ---------- 1단계: 32장 밀기 ---------- */
  const decide = useCallback(
    (keep: boolean) => {
      if (phase !== "swipe" || idx >= deck.length) return;
      const card = deck[idx];
      const k = keep ? [...kept, card] : kept;
      const d = keep ? dropped : [...dropped, card];
      // 16장이 다 차면 나머지는 자동으로 정해져요
      if (k.length >= SWIPE_KEEP || d.length >= SWIPE_KEEP) {
        const rest = deck.slice(idx + 1);
        setKept(k.length >= SWIPE_KEEP ? k : [...k, ...rest]);
        setDropped(k.length >= SWIPE_KEEP ? [...d, ...rest] : d);
        setIdx(deck.length);
        setPhase("ready");
        return;
      }
      setKept(k);
      setDropped(d);
      setIdx(idx + 1);
    },
    [phase, idx, deck, kept, dropped],
  );
  const undo = () => {
    if (phase !== "swipe" || idx === 0) return;
    const prev = deck[idx - 1];
    if (kept[kept.length - 1]?.id === prev.id) setKept(kept.slice(0, -1));
    else setDropped(dropped.slice(0, -1));
    setIdx(idx - 1);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (phase !== "swipe") return;
      if (e.key === "ArrowLeft") decide(false);
      else if (e.key === "ArrowRight") decide(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, decide]);

  /* ---------- 2단계: 월드컵 ---------- */
  const startCup = () => {
    setRound(shuffle(kept.slice(0, SWIPE_KEEP)));
    setMatch(0);
    setWinners([]);
    setPhase("cup");
    window.scrollTo({ top: 0 });
  };
  const choose = (card: MenuCard) => {
    if (picked) return;
    setPicked(card.id);
    setTimeout(() => {
      setPicked(null);
      const w = [...winners, card];
      if (match + 1 < round.length / 2) {
        setWinners(w);
        setMatch(match + 1);
        return;
      }
      if (w.length === 1) {
        setChamp(w[0]);
        setPhase("win");
        navigator.vibrate?.([10, 40, 10]);
        window.scrollTo({ top: 0 });
        return;
      }
      // 다음 라운드는 다시 무작위로 짝지어요
      setRound(shuffle(w));
      setWinners([]);
      setMatch(0);
    }, 380);
  };
  const undoMatch = () => {
    if (picked || match === 0) return;
    setWinners(winners.slice(0, -1));
    setMatch(match - 1);
  };

  if (!gc.ready) return null;
  const keptN = Math.min(kept.length, SWIPE_KEEP);
  const droppedN = Math.min(dropped.length, SWIPE_KEEP);

  return (
    <div className="px-4 pt-3 pb-12">
      {phase === "swipe" && (
        <>
          <p className="text-center text-[13px] text-stone">
            메뉴 <b className="font-num text-foreground">{SWIPE_DECK}</b>장 중 <b className="font-num text-foreground">{SWIPE_KEEP}</b>장만 남겨요
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Meter label="← 별로" n={droppedN} tone="stone" />
            <Meter label="좋아 →" n={keptN} tone="primary" />
          </div>
          <div className="relative mx-auto mt-5 h-[380px] w-full max-w-[330px]">
            {deck.slice(idx, idx + 3).reverse().map((card, i, arr) => {
              const depth = arr.length - 1 - i;
              return depth === 0 ? (
                <SwipeCard key={card.id} card={card} hint={idx === 0} onDecide={decide} />
              ) : (
                <div
                  key={card.id}
                  className="absolute inset-0"
                  style={{ transform: `translateY(${depth * 10}px) scale(${1 - depth * 0.04})`, opacity: 1 - depth * 0.25 }}
                >
                  <MenuFace card={card} />
                </div>
              );
            })}
          </div>
          <div className="mt-6 flex items-center justify-center gap-6 text-[13px] font-semibold text-stone">
            <button onClick={undo} disabled={idx === 0} className="flex h-10 items-center gap-1 disabled:opacity-40">
              <Undo2 size={15} /> 되돌리기
            </button>
            <span className="font-num">
              {idx + 1} / {deck.length}
            </span>
          </div>
          <p className="mt-2 text-center text-[12px] text-stone/80">카드를 왼쪽으로 밀면 빼고, 오른쪽으로 밀면 남겨요</p>
        </>
      )}

      {phase === "ready" && (
        <div className="animate-pop-in pt-4 text-center">
          <p className="text-4xl">🏆</p>
          <h2 className="mt-2 text-[20px] font-extrabold tracking-[-0.03em]">16장이 남았어요!</h2>
          <p className="mt-1 text-[13px] text-stone">무작위로 짝지어 16강부터 하나씩 골라요</p>
          <div className="mt-5 grid grid-cols-4 gap-2">
            {kept.slice(0, SWIPE_KEEP).map((c) => (
              <span key={c.id} className="flex flex-col items-center gap-0.5 rounded-2xl border border-line bg-surface py-2.5">
                <span className="text-2xl" aria-hidden>
                  {c.emoji}
                </span>
                <span className="w-full truncate px-1 text-[11px] font-semibold">{c.label}</span>
              </span>
            ))}
          </div>
          <button onClick={startCup} className="mt-6 h-12 w-full rounded-2xl bg-primary text-[15px] font-bold text-white active:bg-primary-strong">
            16강 시작하기
          </button>
          <button onClick={start} className="mt-2 h-11 w-full text-[13px] font-semibold text-stone">
            처음부터 다시 밀기
          </button>
        </div>
      )}

      {phase === "cup" && round.length >= 2 && (
        <>
          <div className="text-center">
            <p className="text-[20px] font-extrabold tracking-[-0.03em]">{roundName(round.length)}</p>
            <p className="font-num text-[13px] text-stone">
              {round.length === 2 ? "마지막 한 판" : `${match + 1} / ${round.length / 2}`}
            </p>
          </div>
          <div className="mt-4 flex flex-col items-center gap-3">
            {[round[match * 2], round[match * 2 + 1]].map((c, i) => (
              <div key={`${round.length}-${match}-${c.id}`} className="w-full">
                {i === 1 && <p className="font-ordinal -mt-1 mb-2 text-center text-[22px] text-primary">vs</p>}
                <button
                  onClick={() => choose(c)}
                  className={cn(
                    "block h-[170px] w-full transition duration-300",
                    picked === c.id && "scale-[1.03]",
                    picked && picked !== c.id && "scale-95 opacity-30",
                  )}
                >
                  <MenuFace card={c} compact />
                </button>
              </div>
            ))}
          </div>
          <div className="mt-5 flex justify-center">
            <button onClick={undoMatch} disabled={match === 0} className="flex h-10 items-center gap-1 text-[13px] font-semibold text-stone disabled:opacity-40">
              <Undo2 size={15} /> 이전 대결로
            </button>
          </div>
        </>
      )}

      {phase === "win" && champ && (
        <>
          <div className="animate-pop-in text-center">
            <p className="text-[13px] font-semibold text-stone">🎉 오늘의 우승 메뉴</p>
            <div className="mx-auto mt-3 h-[220px] max-w-[300px]">
              <MenuFace card={champ} crown />
            </div>
            <h2 className="mt-4 text-[22px] font-extrabold tracking-[-0.03em]">오늘 점심은 {champ.label}!</h2>
          </div>
          <div className="mt-4 flex justify-center">
            <CenterBar center={gc.center} radius={gc.radius} onPick={gc.openPicker} />
          </div>
          {gc.center ? (
            <NearbyStores center={gc.center} radius={gc.radius} query={champ.query} title={`근처 ${champ.label} 가게`} />
          ) : (
            <NeedCenter onPick={gc.openPicker} what={`${champ.label} 가게`} />
          )}
          <button onClick={start} className="mt-6 flex h-11 w-full items-center justify-center gap-1 rounded-full border border-line bg-surface text-sm font-semibold text-stone">
            <RotateCcw size={15} /> 처음부터 다시
          </button>
        </>
      )}
      {gc.sheets}
    </div>
  );
}

function Meter({ label, n, tone }: { label: string; n: number; tone: "stone" | "primary" }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-3 py-2">
      <div className="flex items-baseline justify-between text-[12px] font-semibold">
        <span className={tone === "primary" ? "text-primary" : "text-stone"}>{label}</span>
        <span className="font-num">
          {n}/{SWIPE_KEEP}
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-sand">
        <div className={cn("h-full rounded-full transition-all", tone === "primary" ? "bg-primary" : "bg-stone/50")} style={{ width: `${(n / SWIPE_KEEP) * 100}%` }} />
      </div>
    </div>
  );
}

/** 메뉴 카드 앞면 (종이 톤) */
function MenuFace({ card, compact, crown }: { card: MenuCard; compact?: boolean; crown?: boolean }) {
  const h = GROUP_HUE[card.group];
  return (
    <div
      className="relative flex h-full w-full flex-col items-center justify-center rounded-[28px] border border-line"
      style={{ background: `hsl(${h} 38% 94%)`, boxShadow: "0 10px 24px -18px rgba(30,29,27,0.45)" }}
    >
      <span className="absolute top-3.5 left-4 rounded-full bg-white/85 px-2.5 py-1 text-[11px] font-semibold text-stone">{card.group}</span>
      {crown && <span className="absolute -top-5 text-4xl">👑</span>}
      <span className={compact ? "text-[56px]" : "text-[96px]"} aria-hidden>
        {card.emoji}
      </span>
      <span className={cn("font-extrabold tracking-[-0.03em]", compact ? "mt-1 text-[22px]" : "mt-3 text-[28px]")}>{card.label}</span>
    </div>
  );
}

/** 맨 위 카드: 끌어서 왼쪽(빼기)·오른쪽(남기기) */
function SwipeCard({ card, hint, onDecide }: { card: MenuCard; hint: boolean; onDecide: (keep: boolean) => void }) {
  const [dx, setDx] = useState(0);
  const [dy, setDy] = useState(0);
  const [leaving, setLeaving] = useState<0 | 1 | -1>(0);
  const start = useRef<{ x: number; y: number } | null>(null);

  const release = () => {
    if (!start.current) return;
    start.current = null;
    if (Math.abs(dx) > 90) {
      const dir = dx > 0 ? 1 : -1;
      setLeaving(dir);
      setTimeout(() => onDecide(dir > 0), 200);
    } else {
      setDx(0);
      setDy(0);
    }
  };

  const x = leaving ? leaving * 480 : dx;
  const stamp = Math.min(1, Math.abs(dx) / 90);
  return (
    <div
      className={cn("absolute inset-0 cursor-grab touch-none select-none active:cursor-grabbing", hint && !dx && !leaving && "animate-swipe-hint")}
      style={{
        transform: `translate(${x}px, ${leaving ? dy : dy * 0.4}px) rotate(${x / 18}deg)`,
        transition: start.current ? "none" : "transform 220ms ease-out",
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        setDx(e.clientX - start.current.x);
        setDy(e.clientY - start.current.y);
      }}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <MenuFace card={card} />
      <span
        className="absolute top-8 right-6 rotate-12 rounded-xl border-[3px] border-stone px-3 py-1 text-[20px] font-extrabold text-stone"
        style={{ opacity: dx < 0 ? stamp : 0 }}
      >
        별로
      </span>
      <span
        className="absolute top-8 left-6 -rotate-12 rounded-xl border-[3px] border-primary px-3 py-1 text-[20px] font-extrabold text-primary"
        style={{ opacity: dx > 0 ? stamp : 0 }}
      >
        좋아
      </span>
    </div>
  );
}
