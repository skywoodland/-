"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { CenterBar, NearbyStores, NeedCenter, useGameCenter } from "@/components/games/common";
import { WHEEL_DEFAULTS, WHEEL_LABEL_MAX, WHEEL_MAX, wheelQuery, type WheelItem } from "@/lib/games";
import { cn } from "@/lib/utils";

/** v2: 기본 6칸으로 바뀌면서 새 키 (0칸도 그대로 기억) */
const STORE_KEY = "mamdaero:menu-wheel:v2";
const SPIN_MS = 4600;
/** 칸 색 (종이 톤 네 가지를 돌려 써요) */
const FILLS = ["#FFFFFF", "#F2EFE9", "#FBE3DC", "#EDF2EC"];
const SIZE = 300;
const RAD = 140;

function readItems(): WheelItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null");
    if (Array.isArray(raw)) {
      const list = raw
        .filter((i) => i && typeof i.label === "string" && i.label.trim())
        .map((i) => ({ label: String(i.label).slice(0, WHEEL_LABEL_MAX), emoji: typeof i.emoji === "string" ? i.emoji : undefined }))
        .slice(0, WHEEL_MAX);
      return list;
    }
  } catch {}
  return WHEEL_DEFAULTS;
}

/** 원점 기준 각도(위쪽 0도, 시계 방향)의 점 */
const pt = (deg: number, r: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [SIZE / 2 + r * Math.cos(a), SIZE / 2 + r * Math.sin(a)] as const;
};

/**
 * 메뉴 돌림판: 기본은 음식 종류 6칸, 칸은 직접 넣고 뺄 수 있어요 (0~12칸, 이 기기에 기억). [초기화]는 기본 6칸으로.
 * 멈출 때 칸을 지날 때마다 바늘이 '틱' 하고 튕겨요. 결과는 근처 실제 가게로 이어져요.
 */
export function WheelGame() {
  const app = useApp();
  const gc = useGameCenter();
  const [items, setItems] = useState<WheelItem[]>(WHEEL_DEFAULTS);
  const [angle, setAngle] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<WheelItem | null>(null);
  const [tick, setTick] = useState(0);
  const [text, setText] = useState("");
  const angleRef = useRef(0);

  useEffect(() => setItems(readItems()), []);
  const saveItems = (list: WheelItem[]) => {
    setItems(list);
    setResult(null);
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(list));
    } catch {}
  };

  const n = items.length;
  const seg = 360 / n;
  const indexAt = (a: number) => Math.floor((((360 - (a % 360)) % 360) / seg)) % n;

  const spin = () => {
    if (spinning || n === 0) return;
    setSpinning(true);
    setResult(null);
    const k = Math.floor(Math.random() * n);
    const off = (0.15 + Math.random() * 0.7) * seg;
    const from = angleRef.current;
    const want = (360 - (k * seg + off)) % 360;
    const to = from + 360 * 6 + ((want - (from % 360) + 720) % 360);
    const t0 = performance.now();
    let last = indexAt(from);
    const frame = (now: number) => {
      const t = Math.min(1, (now - t0) / SPIN_MS);
      const e = 1 - Math.pow(1 - t, 4);
      const a = from + (to - from) * e;
      angleRef.current = a;
      setAngle(a);
      const i = indexAt(a);
      if (i !== last) {
        last = i;
        setTick((v) => v + 1);
      }
      if (t < 1) requestAnimationFrame(frame);
      else {
        setSpinning(false);
        setResult(items[indexAt(to)]);
        navigator.vibrate?.([10, 40, 10]);
      }
    };
    requestAnimationFrame(frame);
  };

  const add = () => {
    const label = text.replace(/\s+/g, " ").trim().slice(0, WHEEL_LABEL_MAX);
    if (!label) return;
    if (items.length >= WHEEL_MAX) return app.toast(`칸은 ${WHEEL_MAX}개까지 넣을 수 있어요`);
    if (items.some((i) => i.label === label)) return app.toast("이미 있는 메뉴예요");
    saveItems([...items, { label }]);
    setText("");
  };

  if (!gc.ready) return null;
  return (
    <div className="px-4 pt-4 pb-12">
      {/* 돌림판 */}
      <div className="relative mx-auto" style={{ width: SIZE, height: SIZE + 14 }}>
        {/* 바늘 */}
        <span key={tick} className={cn("absolute top-0 left-1/2 z-10 -translate-x-1/2", tick > 0 && "animate-wheel-tick")} style={{ transformOrigin: "50% 20%" }} aria-hidden>
          <svg width="30" height="38" viewBox="0 0 30 38">
            <path d="M15 36 L3 8 A12 12 0 0 1 27 8 Z" fill="var(--primary)" stroke="#1E1D1B" strokeWidth="1.5" strokeLinejoin="round" />
            <circle cx="15" cy="11" r="4" fill="#FAF8F5" />
          </svg>
        </span>
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} className="absolute top-[14px] left-0" role="img" aria-label={`돌림판 ${items.map((i) => i.label).join(", ")}`}>
          <circle cx={SIZE / 2} cy={SIZE / 2} r={RAD + 6} fill="#FAF8F5" stroke="#1E1D1B" strokeWidth="1.6" />
          <g transform={`rotate(${angle} ${SIZE / 2} ${SIZE / 2})`}>
            {items.map((it, i) => {
              const a0 = i * seg, a1 = (i + 1) * seg;
              const [x0, y0] = pt(a0, RAD);
              const [x1, y1] = pt(a1, RAD);
              const mid = a0 + seg / 2;
              const [tx, ty] = pt(mid, RAD * (n > 8 ? 0.64 : 0.6));
              const [ex, ey] = pt(mid, RAD * 0.84);
              // 마지막 칸이 첫 칸과 같은 색이 되면 다른 색으로
              const fill = FILLS[i === n - 1 && n % FILLS.length === 1 ? 2 : i % FILLS.length];
              return (
                <g key={`${it.label}-${i}`}>
                  {n === 1 ? (
                    <circle cx={SIZE / 2} cy={SIZE / 2} r={RAD} fill={fill} stroke="#1E1D1B" strokeWidth="1.2" />
                  ) : (
                    <path
                      d={`M${SIZE / 2} ${SIZE / 2} L${x0} ${y0} A${RAD} ${RAD} 0 ${seg > 180 ? 1 : 0} 1 ${x1} ${y1} Z`}
                      fill={fill}
                      stroke="#1E1D1B"
                      strokeWidth="1.2"
                      strokeLinejoin="round"
                    />
                  )}
                  <text
                    x={tx}
                    y={ty}
                    transform={`rotate(${mid > 180 ? mid + 90 : mid - 90} ${tx} ${ty})`}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={n > 8 ? 12 : 14}
                    fontWeight="700"
                    fill="#1E1D1B"
                  >
                    {it.label.length > 7 ? `${it.label.slice(0, 6)}…` : it.label}
                  </text>
                  {it.emoji && n <= 10 && (
                    <text x={ex} y={ey} textAnchor="middle" dominantBaseline="central" fontSize="18">
                      {it.emoji}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
          {n === 0 && (
            <>
              <circle cx={SIZE / 2} cy={SIZE / 2} r={RAD} fill="#FFFFFF" stroke="#DDD7CD" strokeWidth="1.4" strokeDasharray="5 5" />
              <text x={SIZE / 2} y={SIZE / 2 + 46} textAnchor="middle" fontSize="14" fontWeight="600" fill="#78736A">
                아래에서 메뉴를 넣어 주세요
              </text>
            </>
          )}
          <circle cx={SIZE / 2} cy={SIZE / 2} r="22" fill="#FAF8F5" stroke="#1E1D1B" strokeWidth="1.6" />
        </svg>
        <button
          onClick={spin}
          disabled={spinning || n === 0}
          aria-label="돌림판 돌리기"
          className="absolute left-1/2 z-10 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-primary text-[12px] font-extrabold text-white"
          style={{ top: 14 + SIZE / 2 }}
        >
          GO
        </button>
      </div>

      <button
        onClick={spin}
        disabled={spinning || n === 0}
        className="mt-6 h-12 w-full rounded-2xl bg-primary text-[15px] font-bold text-white active:bg-primary-strong disabled:bg-line-strong disabled:text-stone"
      >
        {n === 0 ? "메뉴를 먼저 넣어 주세요" : spinning ? "돌아가는 중…" : result ? "한 번 더 돌리기" : "돌림판 돌리기"}
      </button>

      {result && (
        <section className="mt-6 animate-pop-in">
          <div className="text-center">
            <p className="text-[13px] font-semibold text-stone">🎉 돌림판이 골랐어요</p>
            <h2 className="mt-1 text-[24px] font-extrabold tracking-[-0.03em]">
              {result.emoji} 오늘은 {result.label}!
            </h2>
          </div>
          <div className="mt-3 flex justify-center">
            <CenterBar center={gc.center} radius={gc.radius} onPick={gc.openPicker} />
          </div>
          {gc.center ? (
            <NearbyStores center={gc.center} radius={gc.radius} query={wheelQuery(result.label)} title={`근처 ${result.label} 가게`} />
          ) : (
            <NeedCenter onPick={gc.openPicker} what={`${result.label} 가게`} />
          )}
        </section>
      )}

      {/* 칸 고치기 */}
      <section className="card mt-8 p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-[15px] font-bold">
            돌림판 칸 <span className="font-num text-[13px] font-semibold text-stone">{n}/{WHEEL_MAX}</span>
          </h3>
          <div className="flex items-center">
            <button
              onClick={() => saveItems([])}
              disabled={spinning || n === 0}
              className="flex h-9 items-center gap-1 rounded-full px-2 text-[12px] font-semibold text-stone active:bg-sand disabled:opacity-40"
            >
              <Trash2 size={13} /> 모두 지우기
            </button>
            <button
              onClick={() => saveItems(WHEEL_DEFAULTS)}
              disabled={spinning}
              className="flex h-9 items-center gap-1 rounded-full px-2 text-[12px] font-semibold text-stone active:bg-sand disabled:opacity-40"
            >
              <RotateCcw size={13} /> 초기화
            </button>
          </div>
        </div>
        <p className="mt-0.5 text-[12px] text-stone">팀원들이 말한 메뉴를 넣고 돌려 보세요 · [초기화]는 기본 6칸으로</p>
        {n === 0 && <p className="mt-3 rounded-2xl border border-dashed border-line-strong px-3 py-3 text-center text-[13px] text-stone">아직 칸이 없어요. 아래에 메뉴를 넣어 보세요</p>}
        <div className={cn("flex flex-wrap gap-1.5", n > 0 && "mt-3")}>
          {items.map((it, i) => (
            <span key={`${it.label}-${i}`} className="flex h-9 items-center gap-1 rounded-full bg-sand pr-1 pl-3 text-[13px] font-medium">
              {it.emoji} {it.label}
              <button
                onClick={() => saveItems(items.filter((_, j) => j !== i))}
                disabled={spinning}
                aria-label={`${it.label} 빼기`}
                className="flex h-7 w-7 items-center justify-center rounded-full text-stone active:bg-white"
              >
                <X size={14} />
              </button>
            </span>
          ))}
        </div>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, WHEEL_LABEL_MAX))}
            placeholder="메뉴 넣기 (예: 마라탕)"
            enterKeyHint="done"
            className="h-11 min-w-0 flex-1 rounded-2xl border border-line bg-paper px-3 text-[14px] outline-none focus:border-foreground"
          />
          <button type="submit" disabled={spinning || !text.trim()} className="flex h-11 shrink-0 items-center gap-1 rounded-2xl bg-ink px-4 text-[13px] font-bold text-white disabled:opacity-40">
            <Plus size={15} /> 넣기
          </button>
        </form>
      </section>
      {gc.sheets}
    </div>
  );
}
