"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RotateCcw, Undo2 } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { CenterBar, NearbyStores, NeedCenter, useGameCenter } from "@/components/games/common";
import { GROUP_HUE, WORLDCUP_SIZE, buildDeck, roundName, shuffle, type MenuCard } from "@/lib/games";
import { cn } from "@/lib/utils";

/** 이만큼 넘게 밀면 그쪽 카드를 골라요 */
const PICK_PX = 70;
const PICK_MS = 360;
const BANNER_MS = 1300;

/**
 * 음식 월드컵: 메뉴 두 장 중 하나를 골라요 (더 끌리는 쪽으로 밀거나 눌러서, PC는 ← →).
 * 32강 16판이 끝나면 자동으로 16강 → 8강 → 4강 → 결승 (라운드마다 무작위로 다시 짝지어요, 모두 31판).
 * 우승 메뉴는 기준 위치 근처의 실제 가게를 가까운 순으로 보여 줘요.
 */
export function WorldCupGame() {
  const app = useApp();
  const gc = useGameCenter();
  const avoidKey = app.profiles[0]?.taste.avoidFoods.join(",") ?? "";

  const [round, setRound] = useState<MenuCard[]>([]);
  const [match, setMatch] = useState(0);
  const [winners, setWinners] = useState<MenuCard[]>([]);
  /** 고른 쪽 (0 왼쪽 · 1 오른쪽), 고르는 애니메이션 동안만 */
  const [picked, setPicked] = useState<0 | 1 | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [champ, setChamp] = useState<MenuCard | null>(null);
  /** 지금까지 끝낸 판 수 (전체 31판 중) */
  const [played, setPlayed] = useState(0);

  /** 한 번 고르면 다음 카드가 나올 때까지 잠가요 (빠르게 두 번 눌러도 한 판만) */
  const lock = useRef(false);
  /** 끌어서 고른 뒤 따라오는 클릭은 무시해요 */
  const suppressClick = useRef(false);

  const start = useCallback(() => {
    lock.current = false;
    setRound(buildDeck(avoidKey ? avoidKey.split(",") : []));
    setMatch(0);
    setWinners([]);
    setPicked(null);
    setBanner(null);
    setChamp(null);
    setPlayed(0);
    window.scrollTo({ top: 0 });
  }, [avoidKey]);
  useEffect(() => start(), [start]);

  const pair = useMemo(() => (round.length >= 2 ? [round[match * 2], round[match * 2 + 1]] : []), [round, match]);
  const busy = picked !== null || banner !== null || !!champ;

  const choose = useCallback(
    (side: 0 | 1) => {
      if (busy || lock.current || pair.length < 2) return;
      lock.current = true;
      setPicked(side);
      navigator.vibrate?.(8);
      const card = pair[side];
      setTimeout(() => {
        setPicked(null);
        setPlayed((p) => p + 1);
        const w = [...winners, card];
        if (match + 1 < round.length / 2) {
          setWinners(w);
          setMatch(match + 1);
          lock.current = false;
          return;
        }
        if (w.length === 1) {
          setChamp(w[0]);
          navigator.vibrate?.([10, 40, 10]);
          window.scrollTo({ top: 0 });
          return;
        }
        // 라운드가 끝나면 자동으로 다음 라운드 (무작위로 다시 짝지어요)
        setBanner(`${roundName(w.length)} 시작!`);
        setTimeout(() => {
          setRound(shuffle(w));
          setWinners([]);
          setMatch(0);
          setBanner(null);
          lock.current = false;
        }, BANNER_MS);
      }, PICK_MS);
    },
    [busy, pair, winners, match, round.length],
  );

  const undo = () => {
    if (busy || match === 0) return;
    setWinners(winners.slice(0, -1));
    setMatch(match - 1);
    setPlayed((p) => p - 1);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") choose(0);
      else if (e.key === "ArrowRight") choose(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [choose]);

  /* ---------- 끌어서 고르기 ---------- */
  const [dx, setDx] = useState(0);
  const drag = useRef<{ x: number; moved: boolean } | null>(null);
  const lean = Math.max(-1, Math.min(1, dx / PICK_PX));

  if (!gc.ready) return null;

  if (champ) {
    return (
      <div className="px-4 pt-3 pb-12">
        <div className="animate-pop-in text-center">
          <p className="text-[13px] font-semibold text-stone">🎉 {WORLDCUP_SIZE}강을 뚫은 오늘의 우승 메뉴</p>
          <div className="mx-auto mt-6 h-[220px] max-w-[260px]">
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
          <RotateCcw size={15} /> 새 메뉴로 다시 하기
        </button>
        {gc.sheets}
      </div>
    );
  }

  const total = WORLDCUP_SIZE - 1;
  return (
    <div className="px-4 pt-3 pb-12">
      {/* 라운드 */}
      <div className="text-center">
        <p className="text-[22px] font-extrabold tracking-[-0.03em]">{round.length ? roundName(round.length) : ""}</p>
        <p className="font-num text-[13px] text-stone">{round.length === 2 ? "마지막 한 판" : `${match + 1} / ${round.length / 2}`}</p>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-sand" aria-label={`전체 ${total}판 중 ${played}판`}>
        <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${(played / total) * 100}%` }} />
      </div>

      {/* 두 장: 더 끌리는 쪽으로 밀거나 눌러요 */}
      <div
        className="relative mt-6 touch-pan-y select-none"
        onPointerDown={(e) => {
          if (busy) return;
          drag.current = { x: e.clientX, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const v = e.clientX - d.x;
          if (Math.abs(v) > 8) {
            d.moved = true;
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId);
          }
          if (d.moved) setDx(v);
        }}
        onPointerUp={() => {
          const d = drag.current;
          drag.current = null;
          if (d?.moved) {
            suppressClick.current = true;
            setTimeout(() => (suppressClick.current = false), 50);
            if (Math.abs(dx) > PICK_PX) choose(dx < 0 ? 0 : 1);
          }
          setDx(0);
        }}
        onPointerCancel={() => {
          drag.current = null;
          setDx(0);
        }}
      >
        <div key={`${round.length}-${match}`} className="grid animate-pop-in grid-cols-2 gap-3">
          {pair.map((c, i) => {
            const side = i as 0 | 1;
            // 끌수록 그쪽 카드가 커지고 다른 쪽은 흐려져요
            const toward = side === 0 ? -lean : lean;
            const chosen = picked === side;
            const lost = picked !== null && !chosen;
            return (
              <button
                key={c.id}
                onClick={() => !suppressClick.current && choose(side)}
                disabled={busy}
                aria-label={`${c.label} 고르기`}
                className={cn("h-[260px] transition duration-300", lost && "translate-y-3 scale-90 opacity-0")}
                style={{
                  transform: chosen ? "scale(1.06)" : lost ? undefined : `scale(${1 + Math.max(0, toward) * 0.05}) translateX(${dx * 0.15}px)`,
                  opacity: lost ? 0 : 1 - Math.max(0, -toward) * 0.45,
                  transition: drag.current?.moved ? "none" : undefined,
                }}
              >
                <MenuFace card={c} picked={chosen} />
              </button>
            );
          })}
        </div>
        <span className="font-ordinal pointer-events-none absolute top-1/2 left-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-paper text-[18px] text-primary">
          vs
        </span>
        {banner && (
          <div className="absolute inset-0 z-10 flex animate-pop-in items-center justify-center">
            <span className="rounded-2xl bg-ink px-6 py-4 text-[22px] font-extrabold tracking-[-0.03em] text-white shadow-lg">🎉 {banner}</span>
          </div>
        )}
      </div>

      <p className="mt-5 text-center text-[12px] text-stone/80">
        <span className="animate-nudge-left">←</span> 더 끌리는 쪽으로 밀거나 눌러서 골라요 <span className="animate-nudge-right">→</span>
      </p>
      <div className="mt-3 flex items-center justify-center gap-5 text-[13px] font-semibold text-stone">
        <button onClick={undo} disabled={busy || match === 0} className="flex h-10 items-center gap-1 disabled:opacity-40">
          <Undo2 size={15} /> 되돌리기
        </button>
        <button onClick={start} disabled={picked !== null} className="flex h-10 items-center gap-1 disabled:opacity-40">
          <RotateCcw size={15} /> 새 메뉴로
        </button>
      </div>
      {gc.sheets}
    </div>
  );
}

/** 메뉴 카드 앞면 (종이 톤) */
function MenuFace({ card, crown, picked }: { card: MenuCard; crown?: boolean; picked?: boolean }) {
  const h = GROUP_HUE[card.group];
  return (
    <div
      className={cn("relative flex h-full w-full flex-col items-center justify-center rounded-[26px] border", picked ? "border-primary" : "border-line")}
      style={{ background: `hsl(${h} 38% 94%)`, boxShadow: "0 10px 24px -18px rgba(30,29,27,0.45)" }}
    >
      <span className="absolute top-3 left-3 rounded-full bg-white/85 px-2 py-0.5 text-[11px] font-semibold text-stone">{card.group}</span>
      {crown && <span className="absolute -top-6 text-4xl">👑</span>}
      {picked && <span className="absolute top-3 right-3 rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-white">PICK</span>}
      <span className={crown ? "text-[84px]" : "text-[60px]"} aria-hidden>
        {card.emoji}
      </span>
      <span className={cn("mt-2 px-2 text-center font-extrabold tracking-[-0.03em] break-keep", crown ? "text-[26px]" : "text-[19px]")}>{card.label}</span>
    </div>
  );
}
