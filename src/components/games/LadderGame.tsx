"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus, RotateCcw, Share2, Shuffle } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import {
  LADDER_LEVELS,
  LADDER_MAX,
  LADDER_MIN,
  LADDER_NAME_MAX,
  LADDER_RESULT_DEFAULTS,
  LADDER_RESULT_MAX,
  buildLadder,
  traceLadder,
} from "@/lib/games";
import { cn } from "@/lib/utils";

const STORE_KEY = "mamdaero:ladder:v1";
const COL_W = 56;
const TOP = 8;
const GAP = 30;
const HEIGHT = TOP * 2 + GAP * (LADDER_LEVELS + 1);
/** 참가자마다 선 색 (종이 위 색연필 느낌) */
const COLORS = ["#E85D3F", "#4F7A5A", "#3E6FA8", "#B9862F", "#8A5BA8", "#C24F7A"];

/**
 * 사다리 타기: 2~6명, 이름·결과는 직접 써요 (이 기기에 기억).
 * 이름을 누르면 그 사람 길이 그려지며 내려가고, 결과는 도착하면 열려요. [모두 공개]로 한 번에.
 */
export function LadderGame() {
  const app = useApp();
  const [count, setCount] = useState(4);
  const [names, setNames] = useState<string[]>(Array(LADDER_MAX).fill(""));
  const [results, setResults] = useState<string[]>(LADDER_RESULT_DEFAULTS);
  const [rungs, setRungs] = useState<boolean[][] | null>(null);
  /** 길을 그린 참가자 순서 */
  const [traced, setTraced] = useState<number[]>([]);
  /** 도착해서 결과가 열린 세로줄 */
  const [opened, setOpened] = useState<Set<number>>(new Set());

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null");
      if (s && typeof s.count === "number") {
        setCount(Math.min(LADDER_MAX, Math.max(LADDER_MIN, s.count)));
        if (Array.isArray(s.names)) setNames(Array.from({ length: LADDER_MAX }, (_, i) => String(s.names[i] ?? "").slice(0, LADDER_NAME_MAX)));
        if (Array.isArray(s.results)) setResults(Array.from({ length: LADDER_MAX }, (_, i) => String(s.results[i] ?? LADDER_RESULT_DEFAULTS[i]).slice(0, LADDER_RESULT_MAX)));
      }
    } catch {}
  }, []);

  const nameOf = (i: number) => names[i].trim() || `${i + 1}번`;
  const resultOf = (i: number) => results[i].trim() || "통과";

  const make = () => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ count, names, results }));
    } catch {}
    setRungs(buildLadder(count));
    setTraced([]);
    setOpened(new Set());
    window.scrollTo({ top: 0 });
  };

  const paths = useMemo(() => (rungs ? Array.from({ length: count }, (_, i) => traceLadder(rungs, i)) : []), [rungs, count]);
  const done = rungs && traced.length === count;

  const trace = (i: number) => {
    if (!rungs || traced.includes(i)) return;
    setTraced((t) => [...t, i]);
  };

  if (!rungs) {
    return (
      <div className="px-4 pt-4 pb-12">
        <section className="card p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold">몇 명이 탈까요?</h2>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setCount((c) => Math.max(LADDER_MIN, c - 1))}
                disabled={count <= LADDER_MIN}
                aria-label="한 명 빼기"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-line disabled:opacity-40"
              >
                <Minus size={16} />
              </button>
              <span className="font-num w-8 text-center text-[17px] font-bold">{count}</span>
              <button
                onClick={() => setCount((c) => Math.min(LADDER_MAX, c + 1))}
                disabled={count >= LADDER_MAX}
                aria-label="한 명 더"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-line disabled:opacity-40"
              >
                <Plus size={16} />
              </button>
            </div>
          </div>
          <ul className="mt-4 flex flex-col gap-2">
            {Array.from({ length: count }, (_, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: COLORS[i] }} aria-hidden />
                <input
                  value={names[i]}
                  onChange={(e) => setNames((l) => l.map((v, j) => (j === i ? e.target.value.slice(0, LADDER_NAME_MAX) : v)))}
                  placeholder={`참가자 ${i + 1}`}
                  aria-label={`${i + 1}번 참가자 이름`}
                  className="h-11 w-[40%] min-w-0 rounded-2xl border border-line bg-paper px-3 text-[14px] outline-none focus:border-foreground"
                />
                <span className="text-stone" aria-hidden>
                  →
                </span>
                <input
                  value={results[i]}
                  onChange={(e) => setResults((l) => l.map((v, j) => (j === i ? e.target.value.slice(0, LADDER_RESULT_MAX) : v)))}
                  placeholder="통과"
                  aria-label={`${i + 1}번 결과`}
                  className="h-11 min-w-0 flex-1 rounded-2xl border border-line bg-paper px-3 text-[14px] outline-none focus:border-foreground"
                />
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[12px] text-stone">결과는 사다리를 만들면 섞여요. 누가 어디로 갈지는 아무도 몰라요</p>
        </section>
        <button onClick={make} className="mt-5 h-12 w-full rounded-2xl bg-primary text-[15px] font-bold text-white active:bg-primary-strong">
          사다리 만들기
        </button>
      </div>
    );
  }

  const width = COL_W * count;
  const xOf = (c: number) => COL_W / 2 + c * COL_W;
  const yOf = (level: number) => TOP + GAP * (level + 1);
  const endOwner = new Map(traced.map((i) => [paths[i].end, i]));

  return (
    <div className="px-4 pt-4 pb-12">
      <p className="text-center text-[13px] text-stone">이름을 누르면 길을 따라 내려가요</p>
      <div className="mx-auto mt-4" style={{ width }}>
        {/* 이름 */}
        <div className="flex">
          {Array.from({ length: count }, (_, i) => (
            <div key={i} className="flex justify-center" style={{ width: COL_W }}>
              <button
                onClick={() => trace(i)}
                disabled={traced.includes(i)}
                className={cn(
                  "h-10 w-[50px] truncate rounded-xl border-2 px-1 text-[12px] font-bold transition",
                  traced.includes(i) ? "text-white" : "bg-surface active:scale-95",
                )}
                style={{ borderColor: COLORS[i], background: traced.includes(i) ? COLORS[i] : undefined }}
              >
                {nameOf(i)}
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
            <TracePath
              key={i}
              d={pathD(i, paths[i].steps, xOf, yOf)}
              color={COLORS[i]}
              onEnd={() => setOpened((s) => new Set(s).add(paths[i].end))}
            />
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
                    open ? "animate-pop-in border-transparent text-white" : "border-line bg-sand text-stone",
                  )}
                  style={open && owner !== undefined ? { background: COLORS[owner] } : undefined}
                >
                  {open ? resultOf(c) : "?"}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {!done && (
        <button
          onClick={() => setTraced((t) => [...t, ...Array.from({ length: count }, (_, i) => i).filter((i) => !t.includes(i))])}
          className="mt-6 h-12 w-full rounded-2xl bg-primary text-[15px] font-bold text-white active:bg-primary-strong"
        >
          모두 공개
        </button>
      )}

      {done && opened.size === count && (
        <section className="mt-6 animate-pop-in">
          <h2 className="px-1 text-[15px] font-bold">결과</h2>
          <ul className="card mt-2 divide-y divide-line">
            {Array.from({ length: count }, (_, i) => (
              <li key={i} className="flex items-center gap-2 px-4 py-3 text-[14px]">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COLORS[i] }} aria-hidden />
                <span className="min-w-0 flex-1 truncate font-semibold">{nameOf(i)}</span>
                <span className="shrink-0 font-bold">{resultOf(paths[i].end)}</span>
              </li>
            ))}
          </ul>
          <button
            onClick={() => {
              const text = `🔀 사다리 결과\n${Array.from({ length: count }, (_, i) => `${nameOf(i)} → ${resultOf(paths[i].end)}`).join("\n")}`;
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
          <RotateCcw size={15} /> 이름·결과 고치기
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
