"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, MapPin, Plus, Search } from "lucide-react";
import type { PlaceSuggestion } from "@/lib/types";
import { cn } from "@/lib/utils";

const formatDistance = (m: number) => (m < 1000 ? `${m}m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)}km`);

/** 검색어와 겹치는 부분을 굵게 */
function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <span className="text-primary">{text.slice(i, i + q.length)}</span>
      {text.slice(i + q.length)}
    </>
  );
}

/**
 * 필수 방문 장소 검색 (카카오맵처럼 입력하면 관련 장소가 아래에 쭉 떠요)
 * region이 있으면 그 지역에서 가까운 순서로 보여 줘요.
 */
export function PlaceSearch({
  query,
  onQueryChange: setQuery,
  region,
  disabled,
  onPick,
}: {
  /** 입력 중인 검색어 (코스 만들기 버튼을 누를 때 안 고른 입력도 함께 보내려고 밖에서 들고 있어요) */
  query: string;
  onQueryChange: (q: string) => void;
  region: string;
  disabled?: boolean;
  /** 장소 이름을 넘겨요 (목록에서 고르거나, 목록에 없으면 입력한 그대로) */
  onPick: (name: string) => void;
}) {
  const [results, setResults] = useState<PlaceSuggestion[]>([]);
  const [nearby, setNearby] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  // 입력이 멈추고 0.25초 뒤에 검색 (이전 요청은 취소)
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setError(null);
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q });
        if (region.trim()) params.set("region", region.trim());
        const res = await fetch(`/api/places/search?${params}`, { signal: ctrl.signal });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setResults([]);
          setError(res.status === 401 ? "로그인하면 장소 검색 결과가 보여요" : json.error || "장소를 검색하지 못했어요");
        } else {
          setResults(json.places ?? []);
          setNearby(!!json.nearby);
          setError(null);
        }
      } catch (e) {
        if ((e as Error).name !== "AbortError") setError("장소를 검색하지 못했어요");
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query, region]);

  // 바깥을 누르면 목록 닫기
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  const pick = (name: string) => {
    const v = name.trim();
    if (!v || disabled) return;
    onPick(v);
    setQuery("");
    setResults([]);
    setOpen(false);
  };

  const showList = open && query.trim().length > 0;

  return (
    <div ref={boxRef}>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            disabled={disabled}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                pick(query);
              }
            }}
            maxLength={40}
            placeholder={disabled ? "최대 3곳까지 고를 수 있어요" : region.trim() ? `${region.trim()} 근처 장소 검색` : "장소 이름 검색"}
            className="h-12 w-full rounded-2xl border border-line bg-surface pr-4 pl-10 text-[15px] outline-none focus:ring-2 focus:ring-primary disabled:text-gray-400"
          />
          {loading && <Loader2 size={16} className="absolute top-1/2 right-3.5 -translate-y-1/2 animate-spin text-gray-400" />}
        </div>
        <button
          onClick={() => pick(query)}
          disabled={disabled}
          aria-label="입력한 이름 그대로 추가"
          className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gray-900 text-white disabled:bg-gray-200"
        >
          <Plus size={20} />
        </button>
      </div>

      {showList && (
        <div className="mt-2 overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
          {error ? (
            <p className="px-4 py-3 text-sm text-gray-500">{error}</p>
          ) : results.length === 0 ? (
            <p className="px-4 py-3 text-sm text-gray-500">{loading ? "찾는 중…" : "검색 결과가 없어요. [+]를 누르면 입력한 이름 그대로 넣어요"}</p>
          ) : (
            <>
              <p className="border-b border-gray-50 px-4 pt-2.5 pb-2 text-[11px] font-medium text-gray-400">
                {nearby ? `${region.trim()}에서 가까운 순` : region.trim() ? `${region.trim()} 근처에 없어 전국에서 찾았어요` : "검색 결과"}
              </p>
              <ul className="max-h-72 overflow-y-auto">
                {results.map((p) => (
                  <li key={p.id}>
                    <button
                      onClick={() => pick(p.name)}
                      className="flex w-full items-start gap-3 px-4 py-2.5 text-left active:bg-gray-50"
                    >
                      <MapPin size={16} className="mt-0.5 shrink-0 text-gray-400" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold">
                          <Highlight text={p.name} query={query} />
                        </span>
                        <span className="block truncate text-xs text-gray-500">
                          {p.category} · {p.address}
                        </span>
                      </span>
                      {p.distance !== undefined && (
                        <span className={cn("shrink-0 pt-0.5 text-xs font-medium", nearby ? "text-primary" : "text-gray-400")}>
                          {formatDistance(p.distance)}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
