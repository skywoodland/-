"use client";

import { useEffect, useState } from "react";
import { Check, Download, Loader2, Lock, Sparkles, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { BottomSheet } from "@/components/ui";
import { api } from "@/lib/api";
import { ROUTE_ART_STYLES, type RouteArt, type RouteArtState, type RouteArtStyle } from "@/lib/routeArt";
import { cn } from "@/lib/utils";

const styleOf = (id: RouteArtStyle) => ROUTE_ART_STYLES.find((s) => s.id === id) ?? ROUTE_ART_STYLES[0];

/**
 * 인증 코스 '그림 지도'
 * - 코스 주인 + 모든 장소 인증 완료 → 3가지 스타일 중 골라 AI가 동선을 그림으로 그려 줘요 (코스당 3번)
 * - 다른 사람에게는 만들어 둔 그림 지도만 보여 줘요
 * - 인증 직후(주소에 ?art=1)에는 스타일 고르기 창을 바로 띄워요
 */
export function RouteArtSection({ courseId, className }: { courseId: string; className?: string }) {
  const app = useApp();
  const [state, setState] = useState<RouteArtState | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [style, setStyle] = useState<RouteArtStyle>("vintage");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api<RouteArtState>(`/api/courses/${courseId}/route-art`)
      .then((s) => {
        if (!alive) return;
        setState(s);
        // 인증을 막 마치고 넘어왔으면 스타일 고르기 창을 바로
        const params = new URLSearchParams(window.location.search);
        if (params.get("art") === "1") {
          params.delete("art");
          const q = params.toString();
          window.history.replaceState(null, "", window.location.pathname + (q ? `?${q}` : ""));
          if (s.isMine && s.verified && s.enabled && !s.arts.length && s.used < s.limit) setSheetOpen(true);
        }
      })
      .catch(() => alive && setState(null));
    return () => {
      alive = false;
    };
  }, [courseId, app.loggedIn]);

  if (!state) return null;
  const latest = state.arts[0];
  const left = Math.max(0, state.limit - state.used);
  const canMake = state.isMine && state.verified && state.enabled && left > 0;

  // 남의 코스: 그림이 있을 때만 보여 줘요
  if (!state.isMine && !latest) return null;

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ art: RouteArt; dataUrl?: string; used: number; limit: number }>(`/api/courses/${courseId}/route-art`, "POST", { style });
      const art: RouteArt = { ...r.art, url: r.art.url ?? r.dataUrl };
      setState((s) => (s ? { ...s, used: r.used, arts: [art, ...s.arts] } : s));
      setSheetOpen(false);
      app.toast(r.dataUrl ? "그림 지도를 만들었어요 (사진 저장소 설정 전이라 이번에만 보여요)" : "🗺️ 그림 지도를 만들었어요!");
    } catch (e) {
      setError(e instanceof Error ? e.message : "그림 지도를 만들지 못했어요");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={className}>
      {latest?.url ? (
        <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
          <button onClick={() => setViewer(latest.url!)} className="block w-full" aria-label="그림 지도 크게 보기">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={latest.url} alt={`${styleOf(latest.style).name} 스타일 그림 지도`} className="aspect-[4/5] w-full object-cover" />
          </button>
          <div className="flex items-center gap-2 px-3 py-2.5">
            <span className="text-lg">{styleOf(latest.style).emoji}</span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">그림 지도 · {styleOf(latest.style).name}</p>
              <p className="text-[11px] text-gray-400">직접 다녀와 인증한 코스로 그렸어요</p>
            </div>
            {state.isMine && canMake && (
              <button
                onClick={() => setSheetOpen(true)}
                className="shrink-0 rounded-lg bg-primary-soft px-2.5 py-1.5 text-xs font-bold text-primary active:scale-95"
              >
                다시 그리기 ({left})
              </button>
            )}
          </div>
        </div>
      ) : state.isMine ? (
        <div className={cn("rounded-2xl border p-4", state.verified ? "border-primary/30 bg-primary-soft/40" : "border-gray-100 bg-gray-50")}>
          <div className="flex gap-1.5">
            {ROUTE_ART_STYLES.map((s) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={s.id}
                src={s.sample}
                alt=""
                className={cn("aspect-[4/5] w-1/3 rounded-xl object-cover", !state.verified && "opacity-60 grayscale-[40%]")}
              />
            ))}
          </div>
          <p className="mt-3 flex items-center gap-1 text-[15px] font-bold">
            {state.verified ? <Sparkles size={16} className="text-primary" /> : <Lock size={15} className="text-gray-400" />}
            {state.verified ? "다녀온 코스를 그림 지도로 남겨 보세요" : "다녀와서 인증하면 그림 지도를 그려 드려요"}
          </p>
          <p className="mt-0.5 text-xs text-gray-500">
            {state.verified
              ? "빈티지 종이 지도 · 수채화 동네 · 클레이 미니어처 중 골라요"
              : "모든 장소를 사진으로 인증하면 3가지 스타일 중 골라 만들 수 있어요"}
          </p>
          {state.verified &&
            (state.enabled ? (
              <button
                onClick={() => setSheetOpen(true)}
                disabled={!canMake}
                className="mt-3 h-11 w-full rounded-xl bg-primary text-sm font-bold text-white disabled:bg-gray-200 disabled:text-gray-400"
              >
                {left > 0 ? "그림 지도 만들기" : "만들 수 있는 횟수를 다 썼어요"}
              </button>
            ) : (
              <p className="mt-3 rounded-xl bg-white px-3 py-2 text-xs text-gray-500">{state.reason}</p>
            ))}
        </div>
      ) : null}

      {/* 스타일 고르기 */}
      <BottomSheet open={sheetOpen} onClose={() => !busy && setSheetOpen(false)} title="🗺️ 그림 지도 스타일 고르기">
        <div className="px-5 pb-5">
          <p className="-mt-1 mb-3 text-xs text-gray-500">
            다녀온 순서대로 번호 핀과 동선을 그려요. 코스마다 {state.limit}번까지 만들 수 있어요 (남은 횟수 {left}번)
          </p>
          <div className="grid grid-cols-3 gap-2">
            {ROUTE_ART_STYLES.map((s) => {
              const on = style === s.id;
              return (
                <button
                  key={s.id}
                  onClick={() => setStyle(s.id)}
                  disabled={busy}
                  aria-pressed={on}
                  className={cn(
                    "relative overflow-hidden rounded-2xl border-2 text-left transition active:scale-[0.98]",
                    on ? "border-primary" : "border-transparent",
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.sample} alt="" className="aspect-[4/5] w-full object-cover" />
                  {on && (
                    <span className="absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-white shadow">
                      <Check size={14} strokeWidth={3} />
                    </span>
                  )}
                  <span className="block px-1.5 py-1.5 text-center text-[12px] font-bold break-keep">{s.name}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-2 min-h-[2.5em] text-center text-xs text-gray-500">{styleOf(style).desc}</p>
          {error && <p className="mt-1 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>}
          <button
            onClick={generate}
            disabled={busy || !canMake}
            className="mt-3 flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-primary py-3.5 font-bold text-white disabled:bg-gray-300"
          >
            {busy ? (
              <>
                <Loader2 size={18} className="animate-spin" /> AI가 그림 지도를 그리고 있어요 (20~40초)
              </>
            ) : (
              `${styleOf(style).name}로 그리기`
            )}
          </button>
        </div>
      </BottomSheet>

      {/* 크게 보기 */}
      {viewer && (
        <div className="fixed inset-0 z-[80] flex flex-col bg-black/90" onClick={() => setViewer(null)}>
          <div className="flex justify-end gap-1 p-3">
            <a
              href={viewer}
              target="_blank"
              rel="noreferrer"
              download
              onClick={(e) => e.stopPropagation()}
              className="flex h-10 items-center gap-1 rounded-full bg-white/15 px-3 text-sm font-semibold text-white"
            >
              <Download size={16} /> 원본 보기
            </a>
            <button aria-label="닫기" className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white">
              <X size={20} />
            </button>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={viewer} alt="그림 지도" className="m-auto max-h-[85dvh] max-w-full object-contain px-3" />
        </div>
      )}
    </section>
  );
}
