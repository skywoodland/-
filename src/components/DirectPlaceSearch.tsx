"use client";

import { useEffect, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { api } from "@/lib/api";
import type { NearbyRequest } from "@/lib/addPlace";
import { formatDistance, haversineMeters } from "@/lib/itinerary";
import { hoursTextFor, openStatus } from "@/lib/hours";
import type { Place } from "@/lib/types";
import { MockPhoto } from "./ui";

/**
 * 코스 편집의 '직접 검색' (장소 넣기·바꾸기 공통).
 * 입력이 멈추고 0.35초 뒤 카카오에서 그 이름으로 찾아요: 코스 근처 20km 안을 정확도 순, 없으면 전국.
 */
export function DirectPlaceSearch({
  center,
  day,
  start,
  end,
  excludeIds,
  profileId,
  actionLabel,
  placeholder = "가게·장소 이름으로 직접 찾기",
  onPick,
}: {
  /** 거리 표시·검색 기준 (없으면 전국 검색) */
  center: { x: number; y: number } | null;
  day: string;
  start: number;
  end: number;
  excludeIds: string[];
  profileId?: string;
  actionLabel: string;
  placeholder?: string;
  onPick: (p: Place) => void;
}) {
  const [q, setQ] = useState("");
  const [state, setState] = useState<{ status: "idle" | "loading" | "done" | "error"; places: Place[]; error?: string }>({ status: "idle", places: [] });

  useEffect(() => {
    const query = q.trim();
    if (!query) {
      setState({ status: "idle", places: [] });
      return;
    }
    let alive = true;
    setState((s) => ({ ...s, status: "loading" }));
    const t = setTimeout(async () => {
      try {
        const body: NearbyRequest = {
          query,
          x: center?.x ?? 126.978,
          y: center?.y ?? 37.5665,
          day,
          start,
          end,
          excludeIds,
          profileId,
        };
        const { places } = await api<{ places: Place[] }>("/api/places/nearby", "POST", body);
        if (alive) setState({ status: "done", places });
      } catch (e) {
        if (alive) setState({ status: "error", places: [], error: e instanceof Error ? e.message : "장소를 찾지 못했어요" });
      }
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // 검색어가 바뀔 때만 다시 찾아요
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  return (
    <div>
      <div className="relative">
        <Search size={17} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-stone" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          maxLength={40}
          enterKeyHint="search"
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          className="h-12 w-full rounded-2xl border border-line bg-surface pr-11 pl-10 text-[15px] outline-none focus:ring-2 focus:ring-primary"
        />
        {q && (
          <button
            onClick={() => setQ("")}
            aria-label="검색어 지우기"
            className="absolute top-1/2 right-1 flex h-10 w-10 -translate-y-1/2 items-center justify-center text-stone"
          >
            {state.status === "loading" ? <Loader2 size={16} className="animate-spin" /> : <X size={16} />}
          </button>
        )}
      </div>
      {state.status !== "idle" && (
        <div className="mt-2">
          {state.status === "error" ? (
            <p className="rounded-2xl bg-sand px-4 py-3 text-xs text-gray-600">{state.error}</p>
          ) : state.status === "done" && state.places.length === 0 ? (
            <p className="rounded-2xl bg-sand px-4 py-3 text-xs text-gray-600">&apos;{q.trim()}&apos;(으)로 찾은 장소가 없어요. 이름을 조금 바꿔 보세요</p>
          ) : (
            <ul className="flex flex-col gap-2" aria-busy={state.status === "loading"}>
              {state.places.map((o) => {
                const dist = center && typeof o.x === "number" && typeof o.y === "number" ? haversineMeters(center, { x: o.x, y: o.y }) : null;
                const st = o.real ? openStatus(o, day, start, end) : "unknown";
                const hours = hoursTextFor(o, day);
                return (
                  <li key={o.id}>
                    <button
                      onClick={() => onPick(o)}
                      className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface p-2.5 text-left active:bg-sand"
                    >
                      <MockPhoto place={o} className="h-12 w-12 shrink-0 rounded-xl" emojiSize="text-xl" />
                      <span className="block min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold">{o.name}</span>
                        <span className="block truncate text-[11px] text-stone">
                          {o.category}
                          {dist !== null && ` · ${formatDistance(dist)}`}
                          {o.address && ` · ${o.address}`}
                        </span>
                        {st === "closedDay" && <span className="block text-[11px] font-semibold text-red-500">{day}요일 휴무예요</span>}
                        {st === "outsideHours" && (
                          <span className="block text-[11px] font-semibold text-amber-600">이 시간엔 영업하지 않아요{hours ? ` (${hours})` : ""}</span>
                        )}
                      </span>
                      <span className="flex h-9 shrink-0 items-center rounded-full bg-primary px-3 text-xs font-bold text-white">{actionLabel}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
