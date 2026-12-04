"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { CenterBar, NeedCenter, StoreRow, fetchGamePlaces, gameQuery, useGameCenter } from "@/components/games/common";
import { CAPSULE_REDRAWS, ballWeight, pickWeighted, shuffle, todayKst, type GamePlace } from "@/lib/games";
import { CATEGORY_EMOJI } from "@/lib/office";
import { cn } from "@/lib/utils";

/** 유리 돔 안쪽 반지름(px) */
const R = 132;
const MAX_BALLS = 30;
const MIX_MS = 1800;
const STORE_KEY = "mamdaero:lunch-capsule:v1";
/** 종이 톤 공 색 (hue) */
const HUES = [12, 32, 48, 95, 150, 190, 215, 330];

interface Ball {
  id: string;
  r: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hue: number;
  emoji: string;
}

interface Saved {
  day: string;
  ck: string;
  draws: GamePlace[];
}

const hueOf = (id: string) => HUES[[...id].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 997, 7) % HUES.length];
const ballBg = (hue: number) => `radial-gradient(circle at 32% 28%, hsl(${hue} 60% 97%), hsl(${hue} 42% 84%) 62%, hsl(${hue} 36% 74%))`;

/**
 * 점심 뽑기 기계: 공 = 기준 위치 반경 안의 실제 식당 (직장인 추천이 많을수록 큰 공 = 잘 뽑혀요).
 * 레버를 돌리면 공이 섞이다가 하나가 캡슐로 굴러 나와요. 처음 뽑기 + 다시 뽑기 3번 (하루·위치마다 이 기기에 기억).
 */
export function CapsuleGame() {
  const app = useApp();
  const gc = useGameCenter();
  const { center, radius } = gc;
  const avoid = app.profiles[0]?.taste.avoidFoods.join(",") ?? "";
  const ck = center ? `${center.x},${center.y},${radius}` : "";

  const [places, setPlaces] = useState<GamePlace[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draws, setDraws] = useState<GamePlace[]>([]);
  const [phase, setPhase] = useState<"idle" | "mixing" | "dropped" | "opened">("idle");
  const [turns, setTurns] = useState(0);

  // 오늘 이 위치에서 뽑은 기록
  useEffect(() => {
    if (!ck) return;
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null") as Saved | null;
      if (s && s.day === todayKst() && s.ck === ck && Array.isArray(s.draws) && s.draws.length) {
        setDraws(s.draws);
        setPhase("opened");
        return;
      }
    } catch {}
    setDraws([]);
    setPhase("idle");
  }, [ck]);
  const save = (list: GamePlace[]) => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ day: todayKst(), ck, draws: list } satisfies Saved));
    } catch {}
  };

  // 위치·반경·제외 음식이 실제로 바뀔 때만 다시 받아요 (주소 문자열로 비교). 받는 동안에도 지금 공은 그대로
  const url = center ? gameQuery(center, radius, { avoid }) : "";
  const lastCk = useRef("");
  useEffect(() => {
    if (!url) return;
    let alive = true;
    // 다른 위치로 바뀌었을 때만 돔을 비워요 (제외 음식만 바뀌면 있던 공은 그대로 두고 바꿔 끼워요)
    if (lastCk.current !== ck) setPlaces(null);
    lastCk.current = ck;
    setError(null);
    fetchGamePlaces(url)
      .then((list) => alive && setPlaces(list))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  /** 돔에 들어갈 공 (이미 뽑은 곳은 빼요). 많으면 추천 많은 곳을 먼저 넣고 나머지는 무작위 */
  const pool = useMemo(() => {
    if (!places) return [];
    const drawn = new Set(draws.map((d) => d.id));
    const left = places.filter((p) => !drawn.has(p.id));
    const recd = left.filter((p) => p.recs > 0);
    const rest = shuffle(left.filter((p) => p.recs === 0));
    return [...recd, ...rest].slice(0, MAX_BALLS);
    // 뽑을 때마다 다시 섞이지 않게 places·뽑은 수만 봐요
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, draws.length]);

  /* ---------- 공 움직임 (중력 + 섞을 때 바람) ---------- */
  const balls = useRef<Ball[]>([]);
  const nodes = useRef(new Map<string, HTMLSpanElement>());
  const mixing = useRef(false);
  const [ballList, setBallList] = useState<Ball[]>([]);

  useEffect(() => {
    const prev = new Map(balls.current.map((b) => [b.id, b]));
    const next = pool.map((p) => {
      const old = prev.get(p.id);
      if (old) return old;
      // 새 공은 돔 위쪽에서 하나씩 떨어져 쌓여요
      const r = 15 + Math.min(4, p.recs) * 2;
      return { id: p.id, r, x: (Math.random() - 0.5) * R, y: -R * (0.3 + Math.random() * 0.5), vx: 0, vy: 0, hue: hueOf(p.id), emoji: CATEGORY_EMOJI[p.officeCategory] };
    });
    balls.current = next;
    sleeping.current = false;
    setBallList(next);
  }, [pool]);

  /** 공이 다 멈추면 계산을 쉬어요 (쌓인 공이 떨리지 않게, 배터리도 아끼게). 섞거나 새 공이 들어오면 다시 움직여요 */
  const sleeping = useRef(false);
  useEffect(() => {
    let raf = 0;
    let still = 0;
    /** 마지막으로 섞거나 새 공이 들어온 뒤 지난 프레임 수 */
    let idle = 0;
    const step = () => {
      raf = requestAnimationFrame(step);
      const list = balls.current;
      const mix = mixing.current;
      if (sleeping.current && !mix) {
        idle = 0;
        return;
      }
      idle = mix ? 0 : idle + 1;
      const before = list.map((b) => [b.x, b.y]);
      // 한 프레임을 3번으로 나눠 계산해서 겹침·튕김이 부드러워요
      for (let sub = 0; sub < 3; sub++) {
        for (const b of list) {
          b.vy += 0.13;
          // 섞을 때: 아래에서 바람이 불어 공이 돔 안을 휘젓듯 날아다녀요
          if (mix && sub === 0 && Math.random() < (b.y > 0 ? 0.45 : 0.15)) {
            b.vy -= 3 + Math.random() * 7;
            b.vx += (Math.random() - 0.5) * 10;
          }
          const damp = mix ? 0.997 : 0.985;
          b.vx *= damp;
          b.vy *= damp;
          const sp = Math.hypot(b.vx, b.vy);
          if (sp > 15) {
            b.vx *= 15 / sp;
            b.vy *= 15 / sp;
          }
          b.x += b.vx / 3;
          b.y += b.vy / 3;
        }
        for (let i = 0; i < list.length; i++) {
          for (let j = i + 1; j < list.length; j++) {
            const a = list[i], c = list[j];
            const dx = c.x - a.x, dy = c.y - a.y;
            const min = a.r + c.r;
            if (Math.abs(dx) >= min || Math.abs(dy) >= min) continue;
            const d = Math.hypot(dx, dy) || 0.01;
            if (d >= min) continue;
            const nx = dx / d, ny = dy / d;
            const push = (min - d) / 2;
            a.x -= nx * push;
            a.y -= ny * push;
            c.x += nx * push;
            c.y += ny * push;
            const rv = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
            if (rv < 0) {
              const imp = (-(mix ? 1.4 : 1.1) * rv) / 2;
              a.vx -= imp * nx;
              a.vy -= imp * ny;
              c.vx += imp * nx;
              c.vy += imp * ny;
            }
          }
        }
        for (const b of list) {
          const d = Math.hypot(b.x, b.y) || 0.01;
          const lim = R - b.r;
          if (d > lim) {
            const nx = b.x / d, ny = b.y / d;
            b.x = nx * lim;
            b.y = ny * lim;
            const vn = b.vx * nx + b.vy * ny;
            if (vn > 0) {
              b.vx -= (mix ? 1.55 : 1.3) * vn * nx;
              b.vy -= (mix ? 1.55 : 1.3) * vn * ny;
            }
          }
        }
      }
      for (const b of list) {
        const el = nodes.current.get(b.id);
        if (el) el.style.transform = `translate(${R + b.x - b.r}px, ${R + b.y - b.r}px)`;
      }
      // 공이 거의 안 움직이는 프레임이 이어지거나, 섞은 뒤 4초(약 240프레임)가 지나면 잠들어요 (쌓인 공이 떨리지 않게)
      const moved = list.reduce((m, b, i) => Math.max(m, Math.abs(b.x - before[i][0]), Math.abs(b.y - before[i][1])), 0);
      still = !mix && moved < 0.25 ? still + 1 : 0;
      if (still > 30 || idle > 240) {
        for (const b of list) b.vx = b.vy = 0;
        sleeping.current = true;
        still = 0;
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);

  /* ---------- 뽑기 ---------- */
  const canDraw = draws.length <= CAPSULE_REDRAWS;
  const left = CAPSULE_REDRAWS - Math.max(0, draws.length - 1);
  const [winner, setWinner] = useState<GamePlace | null>(null);

  const draw = useCallback(() => {
    if (phase === "mixing" || phase === "dropped" || !canDraw || pool.length === 0) return;
    setPhase("mixing");
    setTurns((t) => t + 2);
    mixing.current = true;
    sleeping.current = false;
    navigator.vibrate?.(20);
    setTimeout(() => {
      mixing.current = false;
      const w = pickWeighted(pool, ballWeight)!;
      setWinner(w);
      // 뽑힌 공은 돔에서 빠져요
      balls.current = balls.current.filter((b) => b.id !== w.id);
      setBallList(balls.current);
      setPhase("dropped");
    }, MIX_MS);
  }, [phase, canDraw, pool]);

  const open = () => {
    if (phase !== "dropped" || !winner) return;
    const list = [...draws, winner];
    setDraws(list);
    save(list);
    setPhase("opened");
    navigator.vibrate?.([10, 40, 10]);
  };

  const current = phase === "opened" ? draws[draws.length - 1] : null;
  const capsuleHue = winner ? hueOf(winner.id) : 20;

  if (!gc.ready) return null;
  return (
    <div className="px-4 pt-3 pb-12">
      <div className="flex justify-center">
        <CenterBar center={center} radius={radius} onPick={gc.openPicker} />
      </div>
      {!center ? (
        <NeedCenter onPick={gc.openPicker} />
      ) : (
        <>
          {/* 기계 */}
          <div className="mx-auto mt-5 flex w-[296px] flex-col items-center">
            <div
              className="relative overflow-hidden rounded-full border-[3px] border-line-strong"
              style={{ width: R * 2 + 6, height: R * 2 + 6, background: "radial-gradient(circle at 50% 40%, #ffffff 0%, #fbf9f6 60%, #f1ece4 100%)" }}
              aria-label={places ? `식당 공 ${ballList.length}개` : "식당을 찾는 중"}
            >
              <div className="absolute inset-[3px]">
                {ballList.map((b) => (
                  <span
                    key={b.id}
                    ref={(el) => {
                      // 위치는 그리기 때 넣지 않고 움직임 계산이 직접 써요 (다시 그려도 공이 튀지 않게)
                      if (el && !nodes.current.has(b.id)) el.style.transform = `translate(${R + b.x - b.r}px, ${R + b.y - b.r}px)`;
                      if (el) nodes.current.set(b.id, el);
                      else nodes.current.delete(b.id);
                    }}
                    className="absolute top-0 left-0 flex items-center justify-center rounded-full will-change-transform"
                    style={{
                      width: b.r * 2,
                      height: b.r * 2,
                      background: ballBg(b.hue),
                      boxShadow: `inset 0 -2px 0 hsl(${b.hue} 30% 66% / 0.6), 0 1px 2px rgba(30,29,27,0.12)`,
                      fontSize: b.r * 0.95,
                    }}
                    aria-hidden
                  >
                    {b.emoji}
                  </span>
                ))}
              </div>
              {/* 유리 반사광 */}
              <span className="pointer-events-none absolute top-6 left-9 h-20 w-8 -rotate-[28deg] rounded-full bg-white/70 blur-[2px]" aria-hidden />
              {!places && !error && (
                <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-[13px] text-stone">
                  <Loader2 className="animate-spin text-gray-300" />
                  근처 식당을 담는 중
                </span>
              )}
            </div>

            {/* 몸통: 레버 + 캡슐 나오는 곳 */}
            <div className="relative -mt-4 flex h-[150px] w-[260px] items-center justify-between rounded-[30px] bg-primary px-6 shadow-[inset_0_-6px_0_rgba(0,0,0,0.08)]">
              <span className="absolute top-3 left-1/2 -translate-x-1/2 text-[11px] font-extrabold tracking-[0.3em] text-white/80">LUNCH</span>
              <button
                onClick={draw}
                disabled={!canDraw || phase === "mixing" || phase === "dropped" || !pool.length}
                aria-label="레버 돌리기"
                className="relative mt-3 flex h-[74px] w-[74px] items-center justify-center rounded-full bg-paper shadow-[inset_0_-3px_0_rgba(0,0,0,0.08)] disabled:opacity-90"
              >
                <span
                  className="relative block h-[74px] w-[74px]"
                  style={{ transform: `rotate(${turns * 360}deg)`, transition: `transform ${MIX_MS}ms cubic-bezier(0.45, 0, 0.2, 1)` }}
                  aria-hidden
                >
                  <span className="absolute top-1/2 left-1/2 h-3 w-[58px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink/85" />
                  <span className="absolute top-1/2 right-1 h-5 w-5 -translate-y-1/2 rounded-full border-2 border-ink/85 bg-primary-soft" />
                </span>
              </button>
              {/* 캡슐 나오는 곳 */}
              <div className="relative mt-3 flex h-[76px] w-[96px] items-end justify-center overflow-hidden rounded-2xl bg-ink/85 pb-2 shadow-[inset_0_4px_8px_rgba(0,0,0,0.35)]">
                {phase === "dropped" && winner && (
                  <button onClick={open} aria-label="캡슐 열기" className="animate-capsule-drop">
                    <Capsule hue={capsuleHue} />
                  </button>
                )}
              </div>
            </div>
            <div className="h-3 w-[230px] rounded-b-2xl bg-primary-strong/80" aria-hidden />
          </div>

          {/* 안내·버튼 */}
          <div className="mt-6 text-center">
            {error ? (
              <p className="rounded-2xl bg-primary-soft px-3 py-2.5 text-sm text-primary-strong">{error}</p>
            ) : places && places.length < 2 ? (
              <p className="text-[13px] text-stone">반경 안에 식당이 거의 없어요. 위치나 반경을 바꿔 보세요</p>
            ) : phase === "mixing" ? (
              <p className="text-[15px] font-bold">데구르르… 섞는 중</p>
            ) : phase === "dropped" ? (
              <p className="animate-pulse text-[15px] font-bold text-primary">캡슐을 눌러 열어 보세요!</p>
            ) : (
              <>
                <button
                  onClick={draw}
                  disabled={!canDraw || !pool.length}
                  className="h-12 w-full rounded-2xl bg-primary text-[15px] font-bold text-white active:bg-primary-strong disabled:bg-line-strong disabled:text-stone"
                >
                  {draws.length === 0 ? "레버 돌려 뽑기" : canDraw ? `다시 뽑기 · ${left}번 남음` : "오늘 점심은 운명이 정했어요"}
                </button>
                <p className="mt-2 text-[12px] text-stone">
                  {draws.length === 0
                    ? `공 ${ballList.length}개 · 직장인 추천이 많은 곳일수록 큰 공이라 잘 뽑혀요`
                    : canDraw
                      ? "다시 뽑기는 하루 3번까지예요"
                      : "다시 뽑기를 다 썼어요. 내일 또 뽑을 수 있어요"}
                </p>
              </>
            )}
          </div>

          {/* 결과 */}
          {current && (
            <section className="mt-6 animate-pop-in">
              <p className="text-center text-[13px] font-semibold text-stone">
                {draws.length === 1 ? "🎉 오늘의 점심" : `🎉 ${draws.length}번째 뽑기`}
              </p>
              <h2 className="mt-1 text-center text-[22px] font-extrabold tracking-[-0.03em]">{current.name}</h2>
              <div className="mt-3">
                <StoreRow place={current} origin={center} highlight />
              </div>
            </section>
          )}
          {draws.length > 1 && (
            <section className="mt-6">
              <h3 className="px-1 text-[13px] font-bold text-stone">오늘 뽑은 곳</h3>
              <ul className="mt-2 flex flex-col gap-2">
                {draws
                  .slice(0, -1)
                  .reverse()
                  .map((p, i) => (
                    <li key={p.id} className={cn("opacity-85")}>
                      <p className="mb-1 px-1 text-[11px] text-stone">{draws.length - 1 - i}번째</p>
                      <StoreRow place={p} origin={center} />
                    </li>
                  ))}
              </ul>
            </section>
          )}
        </>
      )}
      {gc.sheets}
    </div>
  );
}

/** 캡슐 (위 반쪽은 공 색, 아래는 크림) */
function Capsule({ hue }: { hue: number }) {
  return (
    <span className="relative block h-14 w-14 overflow-hidden rounded-full border-2 border-white/80 shadow-md">
      <span className="absolute inset-x-0 top-0 h-1/2" style={{ background: `hsl(${hue} 45% 78%)` }} />
      <span className="absolute inset-x-0 bottom-0 h-1/2 bg-paper" />
      <span className="absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 bg-ink/20" />
      <span className="absolute top-2 left-3 h-3 w-2 -rotate-[30deg] rounded-full bg-white/80" />
    </span>
  );
}
