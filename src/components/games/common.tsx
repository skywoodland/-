"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Building2, ChevronDown, ChevronRight, Footprints, Globe, Loader2, LocateFixed, MapPin, ThumbsUp } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { BottomSheet } from "@/components/ui";
import { CenterSheet, WorkplaceSheet } from "@/components/office/sheets";
import { centerQuery, useOfficeCenter, useWorkplace } from "@/components/office/hooks";
import { PlaceThumb, meterText, originLabel } from "@/components/office/cards";
import { api } from "@/lib/api";
import { GAMES, kakaoWalkLink, type GamePlace } from "@/lib/games";
import { radiusLabel, walkMinutes, type OfficeCenter } from "@/lib/office";
import { cn } from "@/lib/utils";

/* ---------- 게임 고르기 ---------- */

/** 직장인 피드 맨 위 [🎲 오늘 뭐 먹지?] 줄 */
export function GamesEntry() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className="card flex w-full items-center gap-3 px-4 py-3 text-left active:bg-sand/40">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-2xl" aria-hidden>
          🎲
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold">오늘 뭐 먹지?</span>
          <span className="block truncate text-[12px] text-stone">뽑기·돌림판·음식 월드컵·사다리로 정해요</span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-stone" />
      </button>
      <GamesSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function GamesSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <BottomSheet open={open} onClose={onClose} title="오늘 뭐 먹지?">
      <ul className="flex flex-col gap-2 px-4 pb-6">
        {GAMES.map((g) => (
          <li key={g.id}>
            <Link href={`/community/office/games/${g.id}`} onClick={onClose} className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3.5 active:bg-sand/50">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-sand text-[26px]" aria-hidden>
                {g.emoji}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-bold">{g.title}</span>
                <span className="block text-[12px] leading-snug text-stone">{g.desc}</span>
              </span>
              <ChevronRight size={18} className="shrink-0 text-stone" />
            </Link>
          </li>
        ))}
      </ul>
    </BottomSheet>
  );
}

/* ---------- 기준 위치 (직장인 피드와 같은 값, 이 기기에 기억) ---------- */

/** 게임에서 쓰는 기준 위치. [전체 보기] 상태면 내 직장, 그것도 없으면 null (고르게 안내) */
export function useGameCenter() {
  const wp = useWorkplace();
  const c = useOfficeCenter(wp.workplace, wp.loading);
  const w = wp.workplace;
  // 값이 같으면 같은 객체를 돌려줘요 (그리기마다 새 객체면 근처 식당을 끝없이 다시 받아요)
  const center = useMemo<OfficeCenter | null>(
    () => c.center ?? (w ? { source: "workplace", name: w.areaName, x: w.x, y: w.y } : null),
    [c.center, w?.areaName, w?.x, w?.y], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [centerOpen, setCenterOpen] = useState(false);
  const [workplaceOpen, setWorkplaceOpen] = useState(false);
  const sheets = (
    <>
      <CenterSheet
        open={centerOpen}
        onClose={() => setCenterOpen(false)}
        center={c.center}
        radius={c.radius}
        all={c.all}
        workplace={wp.workplace}
        onPick={c.setCenter}
        onRadius={c.setRadius}
        onSetupWorkplace={() => {
          setCenterOpen(false);
          setWorkplaceOpen(true);
        }}
      />
      <WorkplaceSheet open={workplaceOpen} onClose={() => setWorkplaceOpen(false)} workplace={wp.workplace} onSave={wp.save} onRemove={wp.remove} />
    </>
  );
  return { ready: c.ready && !wp.loading, center, radius: c.radius, openPicker: () => setCenterOpen(true), sheets };
}

/** 게임 머리 아래 "🏢 판교역 · 1km 안 ▾" */
export function CenterBar({ center, radius, onPick, className }: { center: OfficeCenter | null; radius: number; onPick: () => void; className?: string }) {
  const Icon = !center ? Globe : center.source === "workplace" ? Building2 : center.source === "here" ? LocateFixed : MapPin;
  return (
    <button
      onClick={onPick}
      className={cn(
        "flex h-9 max-w-full items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold",
        center ? "border-line bg-surface" : "border-primary bg-primary-soft text-primary",
        className,
      )}
    >
      <Icon size={15} className="shrink-0 text-primary" />
      <span className="truncate">{center ? `${center.name} · ${radiusLabel(radius)} 안` : "어디 근처에서 먹을까요?"}</span>
      <ChevronDown size={15} className="shrink-0 text-stone" />
    </button>
  );
}

/** 기준 위치가 없을 때 */
export function NeedCenter({ onPick, what = "근처 식당" }: { onPick: () => void; what?: string }) {
  return (
    <div className="flex flex-col items-center px-8 py-10 text-center">
      <p className="text-4xl">🏢</p>
      <p className="mt-3 text-[15px] font-bold">어디 근처에서 먹을까요?</p>
      <p className="mt-1 text-[13px] leading-relaxed text-stone">내 직장·내 위치·역 이름으로 고르면 {what}을 찾아 드려요</p>
      <button onClick={onPick} className="mt-5 h-11 rounded-full bg-primary px-5 text-sm font-bold text-white active:bg-primary-strong">
        기준 위치 고르기
      </button>
    </div>
  );
}

/* ---------- 근처 가게 ---------- */

export function gameQuery(center: Pick<OfficeCenter, "x" | "y">, radius: number, extra: Record<string, string> = {}) {
  const p = new URLSearchParams(centerQuery({ source: "area", name: "", x: center.x, y: center.y }, radius));
  for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
  return `/api/games/lunch?${p}`;
}

/** 같은 주소는 10분 동안 다시 받지 않아요 (게임을 오가도 바로 보여요). 실패한 요청은 기억하지 않아요 */
const placeCache = new Map<string, { at: number; p: Promise<GamePlace[]> }>();
export function fetchGamePlaces(url: string): Promise<GamePlace[]> {
  const hit = placeCache.get(url);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.p;
  const p = api<{ places: GamePlace[] }>(url).then((d) => d.places);
  placeCache.set(url, { at: Date.now(), p });
  p.catch(() => placeCache.delete(url));
  return p;
}

/** 가게 한 줄: 사진 · 이름 · 분류 · 거리 · 직장인 추천 · [길찾기]·[카카오맵] */
export function StoreRow({ place, origin, highlight }: { place: GamePlace; origin?: OfficeCenter | null; highlight?: boolean }) {
  return (
    <div className={cn("card flex gap-3 p-3", highlight && "border-primary")}>
      <PlaceThumb id={place.id} category={place.officeCategory} className="h-[72px] w-[72px]" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-bold">{place.name}</p>
        <p className="mt-0.5 truncate text-[12px] text-stone">
          {place.category}
          {origin && (
            <>
              {" · "}
              <span className="font-num">
                {originLabel(origin)}에서 {meterText(place.distance)}
                {place.distance < 2000 && ` · 도보 ${walkMinutes(place.distance)}분`}
              </span>
            </>
          )}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {place.recs > 0 && (
            <Link
              href={`/community/office/place/${place.id}`}
              className="flex h-8 items-center gap-1 rounded-full bg-primary-soft px-2.5 text-[12px] font-semibold text-primary"
            >
              <ThumbsUp size={12} /> 직장인 추천 <span className="font-num">{place.recs}</span>
            </Link>
          )}
          <a
            href={kakaoWalkLink(place)}
            target="_blank"
            rel="noreferrer"
            className="flex h-8 items-center gap-1 rounded-full border border-line px-2.5 text-[12px] font-semibold"
          >
            <Footprints size={12} /> 길찾기
          </a>
          <a href={place.url} target="_blank" rel="noreferrer" className="flex h-8 items-center rounded-full border border-line px-2.5 text-[12px] font-semibold">
            카카오맵
          </a>
        </div>
      </div>
    </div>
  );
}

/** 고른 메뉴로 근처 실제 가게를 쭉 (가까운 순) */
export function NearbyStores({ center, radius, query, title }: { center: OfficeCenter; radius: number; query: string; title?: string }) {
  const app = useApp();
  const [places, setPlaces] = useState<GamePlace[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const url = gameQuery(center, radius, { q: query });
  useEffect(() => {
    let alive = true;
    setPlaces(null);
    setError(null);
    setShowAll(false);
    fetchGamePlaces(url)
      .then((list) => alive && setPlaces(list))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [url]);

  const shown = places ? (showAll ? places : places.slice(0, 6)) : [];
  const far = places?.length ? places[0].distance > radius : false;
  return (
    <section className="mt-6">
      <h2 className="px-1 text-[15px] font-bold">{title ?? `근처 '${query}' 가게`}</h2>
      <p className="mt-0.5 px-1 text-[12px] text-stone">
        {center.name} 근처 · 가까운 순{far && " (반경 안에 없어서 조금 더 넓게 찾았어요)"}
      </p>
      {error && <p className="mt-3 rounded-2xl bg-primary-soft px-3 py-2.5 text-sm text-primary-strong">{error}</p>}
      {!places && !error && (
        <div className="flex justify-center py-10">
          <Loader2 className="animate-spin text-gray-300" />
        </div>
      )}
      {places && places.length === 0 && (
        <p className="mt-3 rounded-2xl border border-dashed border-line-strong px-4 py-6 text-center text-[13px] text-stone">
          근처에서 &apos;{query}&apos; 가게를 찾지 못했어요. 다시 골라 볼까요?
        </p>
      )}
      <ul className="mt-3 flex flex-col gap-2.5">
        {shown.map((p, i) => (
          <li key={p.id}>
            <StoreRow place={p} origin={center} highlight={i === 0} />
          </li>
        ))}
      </ul>
      {places && places.length > shown.length && (
        <button onClick={() => setShowAll(true)} className="mt-3 h-11 w-full rounded-full border border-line bg-surface text-sm font-semibold text-stone">
          {places.length - shown.length}곳 더 보기
        </button>
      )}
      {places && places.length > 0 && (
        <button
          onClick={() => {
            const text = `오늘 점심은 ${query}! ${places[0].name} 어때요? ${places[0].url}`;
            if (navigator.share) navigator.share({ text }).catch(() => {});
            else navigator.clipboard?.writeText(text).then(() => app.toast("복사했어요. 단톡방에 붙여 넣어 보세요"));
          }}
          className="mt-2 h-11 w-full rounded-full bg-sand text-sm font-semibold"
        >
          같이 먹을 사람에게 보내기
        </button>
      )}
    </section>
  );
}
