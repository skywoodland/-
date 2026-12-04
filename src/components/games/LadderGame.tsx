"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Minus, Pencil, Plus, RotateCcw, Share2, Shuffle } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import {
  LADDER_LEVELS,
  LADDER_MAX,
  LADDER_MIN,
  LADDER_MODES,
  LADDER_NAME_MAX,
  LADDER_PASS,
  LADDER_PEOPLE,
  LADDER_RESULT_MAX,
  buildLadder,
  ladderResults,
  traceLadder,
  type LadderModeId,
} from "@/lib/games";
import { cn } from "@/lib/utils";

const STORE_KEY = "mamdaero:ladder:v2";
const COL_W = 56;
const TOP = 8;
const GAP = 30;
const HEIGHT = TOP * 2 + GAP * (LADDER_LEVELS + 1);
/** 참가자마다 선 색 (종이 위 색연필 느낌) */
const COLORS = ["#E85D3F", "#4F7A5A", "#3E6FA8", "#B9862F", "#8A5BA8", "#C24F7A"];

interface Setup {
  mode: LadderModeId;
  count: number;
  winners: number;
  names: string[];
  custom: string[];
}

const DEFAULT_SETUP: Setup = { mode: "coffee", count: 4, winners: 1, names: Array(LADDER_MAX).fill(""), custom: Array(LADDER_MAX).fill("") };

function readSetup(): Setup {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null") as Partial<Setup> | null;
    if (!s) return DEFAULT_SETUP;
    const fill = (v: unknown, max: number) => Array.from({ length: LADDER_MAX }, (_, i) => String((Array.isArray(v) ? v[i] : "") ?? "").slice(0, max));
    return {
      mode: LADDER_MODES.some((m) => m.id === s.mode) ? (s.mode as LadderModeId) : "coffee",
      count: Math.min(LADDER_MAX, Math.max(LADDER_MIN, Number(s.count) || 4)),
      winners: Math.max(1, Number(s.winners) || 1),
      names: fill(s.names, LADDER_NAME_MAX),
      custom: fill(s.custom, LADDER_RESULT_MAX),
    };
  } catch {
    return DEFAULT_SETUP;
  }
}

/**
 * 사다리 타기: 왜 타는지(커피 내기·밥값 몰아주기·메뉴 고를 사람·역할 나누기·순서 정하기·직접 쓰기)만 고르면 결과가 채워져요.
 * 참가자는 동물 이름으로 바로 시작하고, 원하면 이름만 바꿔요 (이 기기에 기억).
 * 이름을 누르면 길이 그려지며 내려가고, 결과는 도착하면 열려요. [모두 공개]로 한 번에.
 */
export function LadderGame() {
  const app = useApp();
  const [setup, setSetup] = useState<Setup>(DEFAULT_SETUP);
  const [editNames, setEditNames] = useState(false);
  const [rungs, setRungs] = useState<boolean[][] | null>(null);
  /** 길을 그린 참가자 순서 */
  const [traced, setTraced] = useState<number[]>([]);
  /** 도착해서 결과가 열린 세로줄 */
  const [opened, setOpened] = useState<Set<number>>(new Set());

  useEffect(() => setSetup(readSetup()), []);
  const update = (patch: Partial<Setup>) =>
    setSetup((s) => {
      const next = { ...s, ...patch };
      next.winners = Math.min(Math.max(1, next.winners), next.count - 1);
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });

  const { mode, count, winners } = setup;
  const modeDef = LADDER_MODES.find((m) => m.id === mode)!;
  const results = useMemo(() => ladderResults(mode, count, winners, setup.custom), [mode, count, winners, setup.custom]);
  const person = (i: number) => ({ emoji: LADDER_PEOPLE[i].emoji, name: setup.names[i].trim() || LADDER_PEOPLE[i].name });

  const make = () => {
    setRungs(buildLadder(count));
    setTraced([]);
    setOpened(new Set());
    window.scrollTo({ top: 0 });
  };

  const paths = useMemo(() => (rungs ? Array.from({ length: count }, (_, i) => traceLadder(rungs, i)) : []), [rungs, count]);
  const allOpen = !!rungs && opened.size === count;

  /* ---------- 고르기 화면 ---------- */
  if (!rungs) {
    const summary = modeDef.prize ? `${modeDef.prize} ${Math.min(winners, count - 1)}명 · ${LADDER_PASS} ${count - Math.min(winners, count - 1)}명` : results.join(" · ");
    return (
      <div className="px-4 pt-4 pb-12">
        <h2 className="px-1 text-[15px] font-bold">왜 사다리를 탈까요?</h2>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {LADDER_MODES.map((m) => (
            <button
              key={m.id}
              onClick={() => update({ mode: m.id })}
              aria-pressed={mode === m.id}
              className={cn(
                "flex flex-col items-start rounded-2xl border px-3.5 py-3 text-left transition",
                mode === m.id ? "border-primary bg-primary-soft" : "border-line bg-surface",
              )}
            >
              <span className="text-[22px]" aria-hidden>
                {m.emoji}
              </span>
              <span className={cn("mt-1 text-[14px] font-bold", mode === m.id && "text-primary-strong")}>{m.title}</span>
              <span className="text-[11px] leading-snug text-stone">{m.desc}</span>
            </button>
          ))}
        </div>

        <section className="card mt-4 divide-y divide-line">
          <Stepper label="몇 명이 탈까요?" value={count} min={LADDER_MIN} max={LADDER_MAX} onChange={(v) => update({ count: v })} />
          {modeDef.prize && (
            <Stepper label={`${modeDef.prize} 당첨`} value={Math.min(winners, count - 1)} min={1} max={count - 1} onChange={(v) => update({ winners: v })} suffix="명" />
          )}
          <div className="px-4 py-3">
            <div className="flex items-center justify-between">
              <span className="text-[14px] font-bold">참가자</span>
              <button onClick={() => setEditNames((v) => !v)} className="flex h-8 items-center gap-1 rounded-full px-2 text-[12px] font-semibold text-stone active:bg-sand">
                <Pencil size={12} /> {editNames ? "다 바꿨어요" : "이름 바꾸기"}
              </button>
            </div>
            {editNames ? (
              <ul className="mt-2 flex flex-col gap-1.5">
                {Array.from({ length: count }, (_, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <span className="w-7 text-center text-xl" aria-hidden>
                      {LADDER_PEOPLE[i].emoji}
                    </span>
                    <input
                      value={setup.names[i]}
                      onChange={(e) => update({ names: setup.names.map((v, j) => (j === i ? e.target.value.slice(0, LADDER_NAME_MAX) : v)) })}
                      placeholder={LADDER_PEOPLE[i].name}
                      aria-label={`${i + 1}번 참가자 이름`}
                      className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-paper px-3 text-[14px] outline-none focus:border-foreground"
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {Array.from({ length: count }, (_, i) => (
                  <span key={i} className="flex h-8 items-center gap-1 rounded-full border-2 bg-surface px-2.5 text-[13px] font-semibold" style={{ borderColor: COLORS[i] }}>
                    {person(i).emoji} {person(i).name}
                  </span>
                ))}
              </div>
            )}
          </div>
          {mode === "custom" ? (
            <div className="px-4 py-3">
              <span className="text-[14px] font-bold">결과</span>
              <ul className="mt-2 flex flex-col gap-1.5">
                {Array.from({ length: count }, (_, i) => (
                  <li key={i}>
                    <input
                      value={setup.custom[i]}
                      onChange={(e) => update({ custom: setup.custom.map((v, j) => (j === i ? e.target.value.slice(0, LADDER_RESULT_MAX) : v)) })}
                      placeholder={`${i + 1}번 결과 (비우면 ${LADDER_PASS})`}
                      aria-label={`${i + 1}번 결과`}
                      className="h-10 w-full rounded-xl border border-line bg-paper px-3 text-[14px] outline-none focus:border-foreground"
                    />
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="px-4 py-3">
              <span className="text-[14px] font-bold">결과</span>
              <p className="mt-1 text-[13px] text-stone">{summary}</p>
            </div>
          )}
        </section>
        <p className="mt-3 px-1 text-[12px] text-stone">결과는 사다리를 만들면 섞여요. 누가 어디로 갈지는 아무도 몰라요</p>
        <button onClick={make} className="mt-4 h-12 w-full rounded-2xl bg-primary text-[15px] font-bold text-white active:bg-primary-strong">
          {modeDef.emoji} 사다리 만들기
        </button>
      </div>
    );
  }

  /* ---------- 사다리 ---------- */
  const width = COL_W * count;
  const xOf = (c: number) => COL_W / 2 + c * COL_W;
  const yOf = (level: number) => TOP + GAP * (level + 1);
  const endOwner = new Map(traced.map((i) => [paths[i].end, i]));
  const isPrize = (r: string) => (modeDef.prize ? r === modeDef.prize : r !== LADDER_PASS);
  const winnersList = Array.from({ length: count }, (_, i) => i).filter((i) => modeDef.prize && results[paths[i].end] === modeDef.prize);

  return (
    <div className="px-4 pt-4 pb-12">
      <p className="text-center text-[13px] font-semibold">
        {modeDef.emoji} {modeDef.title}
      </p>
      <p className="mt-0.5 text-center text-[12px] text-stone">이름을 누르면 길을 따라 내려가요</p>
      <div className="mx-auto mt-4" style={{ width }}>
        {/* 이름 */}
        <div className="flex">
          {Array.from({ length: count }, (_, i) => (
            <div key={i} className="flex justify-center" style={{ width: COL_W }}>
              <button
                onClick={() => !traced.includes(i) && setTraced((t) => [...t, i])}
                disabled={traced.includes(i)}
                className={cn(
                  "flex h-[52px] w-[50px] flex-col items-center justify-center rounded-xl border-2 px-0.5 transition",
                  traced.includes(i) ? "text-white" : "bg-surface active:scale-95",
                )}
                style={{ borderColor: COLORS[i], background: traced.includes(i) ? COLORS[i] : undefined }}
              >
                <span className="text-[18px] leading-none" aria-hidden>
                  {person(i).emoji}
                </span>
                <span className="mt-0.5 w-full truncate text-[11px] font-bold">{person(i).name}</span>
              </button>
            </div>
          ))}
        </div>
        {/* 사다리 */}
        <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} className="block" aria-hidden>
          {Array.from({ length: count }, (_, c) => (
            <line key={c} x1={xOf(c)} y1={0} x2={xOf(c)} y2={HEIGHT} stroke="#DDD7CD" strokeWidth="3" strokeLinecap="round" />
          ))}
          {rungs.map((row, l) =>
            row.map((on, c) =>
              on ? <line key={`${l}-${c}`} x1={xOf(c)} y1={yOf(l)} x2={xOf(c + 1)} y2={yOf(l)} stroke="#DDD7CD" strokeWidth="3" strokeLinecap="round" /> : null,
            ),
          )}
          {traced.map((i) => (
            <TracePath key={i} d={pathD(i, paths[i].steps, xOf, yOf)} color={COLORS[i]} onEnd={() => setOpened((s) => new Set(s).add(paths[i].end))} />
          ))}
        </svg>
        {/* 결과 (도착하면 열려요) */}
        <div className="flex">
          {Array.from({ length: count }, (_, c) => {
            const owner = endOwner.get(c);
            const open = opened.has(c);
            return (
              <div key={c} className="flex justify-center" style={{ width: COL_W }}>
                <span
                  className={cn(
                    "flex h-12 w-[50px] items-center justify-center rounded-xl border px-1 text-center text-[11px] leading-tight font-semibold break-keep",
                    !open ? "border-line bg-sand text-stone" : isPrize(results[c]) ? "animate-pop-in border-transparent text-white" : "animate-pop-in border-line bg-surface text-stone",
                  )}
                  style={open && owner !== undefined && isPrize(results[c]) ? { background: COLORS[owner] } : undefined}
                >
                  {open ? results[c] : "?"}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {!allOpen && (
        <button
          onClick={() => setTraced((t) => [...t, ...Array.from({ length: count }, (_, i) => i).filter((i) => !t.includes(i))])}
          disabled={traced.length === count}
          className="mt-6 h-12 w-full rounded-2xl bg-primary text-[15px] font-bold text-white active:bg-primary-strong disabled:bg-line-strong disabled:text-stone"
        >
          {traced.length === count ? "내려가는 중…" : "모두 공개"}
        </button>
      )}

      {allOpen && (
        <section className="mt-6 animate-pop-in">
          {winnersList.length > 0 && (
            <p className="mb-3 text-center text-[18px] font-extrabold tracking-[-0.03em]">
              🎉 {winnersList.map((i) => person(i).name).join(", ")} 당첨! <span className="text-primary">{modeDef.prize}</span>
            </p>
          )}
          <ul className="card divide-y divide-line">
            {Array.from({ length: count }, (_, i) => {
              const r = results[paths[i].end];
              return (
                <li key={i} className="flex items-center gap-2 px-4 py-3 text-[14px]">
                  <span aria-hidden>{person(i).emoji}</span>
                  <span className="min-w-0 flex-1 truncate font-semibold">{person(i).name}</span>
                  <span className={cn("shrink-0 font-bold", isPrize(r) ? "text-primary" : "text-stone")}>{r}</span>
                </li>
              );
            })}
          </ul>
          <button
            onClick={() => {
              const lines = Array.from({ length: count }, (_, i) => `${person(i).emoji} ${person(i).name} → ${results[paths[i].end]}`);
              const text = `🔀 사다리 결과 · ${modeDef.title}\n${lines.join("\n")}`;
              if (navigator.share) navigator.share({ text }).catch(() => {});
              else navigator.clipboard?.writeText(text).then(() => app.toast("복사했어요. 단톡방에 붙여 넣어 보세요"));
            }}
            className="mt-3 flex h-11 w-full items-center justify-center gap-1.5 rounded-full bg-sand text-sm font-semibold"
          >
            <Share2 size={15} /> 결과 보내기
          </button>
        </section>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2">
        <button onClick={make} className="flex h-11 items-center justify-center gap-1 rounded-full border border-line bg-surface text-sm font-semibold text-stone">
          <Shuffle size={15} /> 다시 섞기
        </button>
        <button onClick={() => setRungs(null)} className="flex h-11 items-center justify-center gap-1 rounded-full border border-line bg-surface text-sm font-semibold text-stone">
          <RotateCcw size={15} /> 모드·인원 바꾸기
        </button>
      </div>
    </div>
  );
}

function Stepper({ label, value, min, max, onChange, suffix }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; suffix?: string }) {
  return (
    <div className="flex items-center justify-between px-4 py-2.5">
      <span className="text-[14px] font-bold">{label}</span>
      <div className="flex items-center gap-1">
        <button
          onClick={() => onChange(Math.max(min, value - 1))}
          disabled={value <= min}
          aria-label={`${label} 줄이기`}
          className="flex h-10 w-10 items-center justify-center rounded-full border border-line disabled:opacity-40"
        >
          <Minus size={16} />
        </button>
        <span className="font-num w-10 text-center text-[16px] font-bold">
          {value}
          {suffix}
        </span>
        <button
          onClick={() => onChange(Math.min(max, value + 1))}
          disabled={value >= max}
          aria-label={`${label} 늘리기`}
          className="flex h-10 w-10 items-center justify-center rounded-full border border-line disabled:opacity-40"
        >
          <Plus size={16} />
        </button>
      </div>
    </div>
  );
}

function pathD(start: number, steps: { level: number; from: number; to: number }[], xOf: (c: number) => number, yOf: (l: number) => number) {
  let d = `M${xOf(start)} 0`;
  for (const s of steps) d += ` L${xOf(s.from)} ${yOf(s.level)} L${xOf(s.to)} ${yOf(s.level)}`;
  const end = steps.length ? steps[steps.length - 1].to : start;
  return `${d} L${xOf(end)} ${HEIGHT}`;
}

/** 길이 위에서부터 그려지는 선 (다 그려지면 onEnd) */
function TracePath({ d, color, onEnd }: { d: string; color: string; onEnd: () => void }) {
  const ref = useRef<SVGPathElement>(null);
  const endRef = useRef(onEnd);
  endRef.current = onEnd;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const len = el.getTotalLength();
    const ms = Math.min(2400, Math.max(900, len * 2.2));
    el.style.strokeDasharray = `${len}`;
    el.style.strokeDashoffset = `${len}`;
    el.getBoundingClientRect();
    el.style.transition = `stroke-dashoffset ${ms}ms linear`;
    el.style.strokeDashoffset = "0";
    const t = setTimeout(() => endRef.current(), ms);
    return () => clearTimeout(t);
  }, [d]);
  return <path ref={ref} d={d} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />;
}
