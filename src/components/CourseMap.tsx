"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, Maximize2, X } from "lucide-react";
import { KAKAO_JS_KEY, loadKakaoMaps } from "@/lib/kakaoMap";
import { RouteMap } from "./ui";
import { cn } from "@/lib/utils";

export interface MapPoint {
  name: string;
  emoji: string;
  /** 경도 */
  x?: number;
  /** 위도 */
  y?: number;
  /** 전체 화면 지도에서 핀을 눌렀을 때 보여 줄 한 줄 (예: "12:00 — 13:10 · 한식") */
  sub?: string;
  /** 카카오맵 장소 링크 */
  url?: string;
}

/**
 * 코스 동선 지도. 카카오맵 SDK가 준비되면 실제 지도, 아니면(키 없음·로드 실패·좌표 없음) SVG 미리보기.
 * points 가 바뀌면(예비안 교체·순서 변경) 핀과 선을 바로 다시 그립니다.
 * - 페이지 안의 지도는 스크롤과 겹치지 않게 고정. 핀을 누르면 onPinClick(i)
 * - [지도 크게 보기]를 누르면 움직이고 확대할 수 있는 전체 화면 지도
 */
export function CourseMap({
  points,
  className,
  onPinClick,
}: {
  points: MapPoint[];
  className?: string;
  onPinClick?: (i: number) => void;
}) {
  const [full, setFull] = useState(false);
  return (
    <div className={cn("relative", className)}>
      <MapView points={points} onPinClick={onPinClick} className="h-48" />
      <button
        onClick={() => setFull(true)}
        className="absolute right-3 bottom-3 z-[2] flex h-10 items-center gap-1.5 rounded-full border border-line bg-surface/95 px-3.5 text-[13px] font-semibold text-foreground shadow-sm backdrop-blur active:bg-sand"
      >
        <Maximize2 size={15} /> 지도 크게 보기
      </button>
      {full && (
        <FullMap
          points={points}
          onClose={() => setFull(false)}
          onShowInList={
            onPinClick &&
            ((i) => {
              setFull(false);
              onPinClick(i);
            })
          }
        />
      )}
    </div>
  );
}

function MapView({
  points,
  className,
  interactive,
  selected,
  onPinClick,
}: {
  points: MapPoint[];
  className?: string;
  interactive?: boolean;
  selected?: number | null;
  onPinClick?: (i: number) => void;
}) {
  const hasGeo = points.length > 0 && points.every((p) => typeof p.x === "number" && typeof p.y === "number");
  const [failed, setFailed] = useState(false);
  if (!KAKAO_JS_KEY || !hasGeo || failed)
    return <RouteMap points={points} className={className} onPinClick={onPinClick} selected={selected} />;
  return (
    <KakaoCourseMap
      points={points}
      className={className}
      interactive={interactive}
      selected={selected}
      onPinClick={onPinClick}
      onFail={() => setFailed(true)}
    />
  );
}

/** 전체 화면 지도: 드래그·확대 가능, 핀을 누르면 아래에 그 장소 정보 */
function FullMap({ points, onClose, onShowInList }: { points: MapPoint[]; onClose: () => void; onShowInList?: (i: number) => void }) {
  const [sel, setSel] = useState<number | null>(null);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  const p = sel !== null ? points[sel] : null;
  return createPortal(
    <div className="fixed inset-0 z-[75] flex justify-center bg-[#1e1d1b]/40" role="dialog" aria-modal="true" aria-label="코스 지도">
      <div className="relative flex h-full w-full max-w-[430px] flex-col bg-background">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-4">
          <h2 className="flex-1 text-[17px] font-bold">코스 지도</h2>
          <button
            onClick={onClose}
            aria-label="지도 닫기"
            className="flex h-11 w-11 items-center justify-center rounded-full active:bg-sand"
          >
            <X size={22} />
          </button>
        </header>
        <MapView points={points} interactive selected={sel} onPinClick={setSel} className="min-h-0 flex-1" />
        {/* 장소 순서 칩: 누르면 그 핀으로 */}
        <div className="shrink-0 border-t border-line bg-surface pb-[max(12px,env(safe-area-inset-bottom))]">
          {p && sel !== null ? (
            <div className="flex items-center gap-3 px-4 pt-3">
              <span className="font-num flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-white">
                {sel + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-bold">
                  {p.emoji} {p.name}
                </p>
                {p.sub && <p className="font-num truncate text-xs text-stone">{p.sub}</p>}
              </div>
              {p.url && (
                <a
                  href={p.url}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`${p.name} 카카오맵에서 보기`}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line text-stone"
                >
                  <ExternalLink size={16} />
                </a>
              )}
              {onShowInList && (
                <button
                  onClick={() => onShowInList(sel)}
                  className="h-11 shrink-0 rounded-full bg-primary-soft px-4 text-[13px] font-bold text-primary"
                >
                  일정에서 보기
                </button>
              )}
            </div>
          ) : (
            <p className="px-4 pt-3 text-center text-xs text-stone">핀을 누르면 장소 정보를 볼 수 있어요</p>
          )}
          <div className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto px-4">
            {points.map((q, i) => (
              <button
                key={i}
                onClick={() => setSel(i)}
                aria-pressed={sel === i}
                className={cn(
                  "flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold",
                  sel === i ? "border-foreground bg-foreground text-white" : "border-line bg-surface text-foreground",
                )}
              >
                <span className="font-num">{i + 1}</span>
                <span className="max-w-[7.5rem] truncate">{q.name}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function KakaoCourseMap({
  points,
  className,
  interactive,
  selected,
  onPinClick,
  onFail,
}: {
  points: MapPoint[];
  className?: string;
  interactive?: boolean;
  selected?: number | null;
  onPinClick?: (i: number) => void;
  onFail: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<kakao.maps.Map | null>(null);
  const drawn = useRef<{ setMap: (m: null) => void }[]>([]);
  const pins = useRef<HTMLElement[]>([]);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const [ready, setReady] = useState(false);
  const clickRef = useRef(onPinClick);
  clickRef.current = onPinClick;

  // 1) 지도 생성 (한 번)
  useEffect(() => {
    let alive = true;
    loadKakaoMaps()
      .then((k) => {
        if (!alive || !box.current) return;
        map.current = new k.maps.Map(box.current, {
          center: new k.maps.LatLng(points[0].y!, points[0].x!),
          level: 5,
          // 페이지 안에서는 스크롤과 겹치지 않게 고정, 전체 화면에서는 자유롭게
          draggable: !!interactive,
          scrollwheel: !!interactive,
          disableDoubleClickZoom: !interactive,
        });
        map.current.setZoomable(!!interactive);
        if (interactive) map.current.addControl(new k.maps.ZoomControl(), k.maps.ControlPosition.RIGHT);
        setReady(true);
      })
      .catch((e) => {
        console.warn("[CourseMap]", e?.message ?? e);
        if (alive) onFail();
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2) 핀·동선 그리기 (points 바뀔 때마다)
  const key = points.map((p) => `${p.x},${p.y},${p.name}`).join("|");
  useEffect(() => {
    const k = window.kakao;
    const m = map.current;
    if (!ready || !k || !m) return;
    drawn.current.forEach((o) => o.setMap(null));
    drawn.current = [];
    pins.current = [];

    const color = getComputedStyle(document.documentElement).getPropertyValue("--primary").trim() || "#e85d3f";
    const path = points.map((p) => new k.maps.LatLng(p.y!, p.x!));
    const bounds = new k.maps.LatLngBounds();
    path.forEach((ll) => bounds.extend(ll));

    drawn.current.push(
      new k.maps.Polyline({ map: m, path, strokeWeight: 7, strokeColor: "#ffffff", strokeOpacity: 0.9, strokeStyle: "solid" }),
      new k.maps.Polyline({ map: m, path, strokeWeight: 3.5, strokeColor: color, strokeOpacity: 0.95, strokeStyle: "shortdash" }),
    );
    points.forEach((p, i) => {
      const el = document.createElement("div");
      el.className = "mdr-pin is-clickable";
      el.setAttribute("role", "button");
      el.setAttribute("aria-label", `${i + 1}번 ${p.name}`);
      el.innerHTML = `<span class="mdr-pin-label"></span><span class="mdr-pin-num">${i + 1}</span>`;
      (el.firstChild as HTMLElement).textContent = p.name; // 이름은 textContent로 (XSS 방지)
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        clickRef.current?.(i);
      });
      pins.current.push(el);
      drawn.current.push(new k.maps.CustomOverlay({ map: m, position: path[i], content: el, yAnchor: 1, zIndex: 10 + i, clickable: true }));
    });

    // 가까운 핀끼리 이름표가 겹치면 뒤 번호의 이름표를 숨겨요 (번호 동그라미는 그대로, 고른 핀은 늘 보여요)
    const declutter = () => {
      const proj = m.getProjection();
      if (!proj) return;
      const boxes: { l: number; r: number; t: number; b: number }[] = [];
      const order = pins.current.map((_, i) => i).sort((x, y) => Number(y === selectedRef.current) - Number(x === selectedRef.current) || x - y);
      for (const i of order) {
        const el = pins.current[i];
        const label = el?.firstChild as HTMLElement | null;
        if (!el || !label) continue;
        const pt = proj.containerPointFromCoords(path[i]);
        const w = label.offsetWidth || 60;
        const box = { l: pt.x - w / 2, r: pt.x + w / 2, t: pt.y - 50, b: pt.y - 28 };
        const hit = boxes.some((o) => box.l < o.r && box.r > o.l && box.t < o.b && box.b > o.t);
        label.style.visibility = hit ? "hidden" : "";
        if (!hit) boxes.push(box);
      }
    };
    k.maps.event.addListener(m, "idle", declutter);
    drawn.current.push({ setMap: () => k.maps.event.removeListener(m, "idle", declutter) });

    if (path.length === 1) {
      m.setCenter(path[0]);
      m.setLevel(4);
    } else {
      m.setBounds(bounds, 56, 40, interactive ? 40 : 56, 40);
    }
    // points 배열은 렌더마다 새로 만들어지므로 내용(key)이 바뀔 때만 다시 그립니다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, key]);

  // 3) 고른 핀 강조 + 그 핀으로 이동
  useEffect(() => {
    pins.current.forEach((el, i) => el.classList.toggle("is-selected", i === selected));
    const k = window.kakao;
    if (!ready || !k || !map.current || selected == null || !points[selected]) return;
    map.current.panTo(new k.maps.LatLng(points[selected].y!, points[selected].x!));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, selected, key]);

  return (
    <div className={cn("mdr-map relative overflow-hidden bg-[#f4efe6]", className)}>
      <div ref={box} className="absolute inset-0" />
      {!ready && <div className="absolute inset-0 animate-pulse bg-sand" />}
    </div>
  );
}
