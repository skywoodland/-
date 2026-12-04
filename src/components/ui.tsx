"use client";

import { useEffect, useRef, useState } from "react";
import { markBroken, photoSrc, usePlacePhoto } from "@/lib/placePhoto";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, Pencil } from "lucide-react";
import type { Place } from "@/lib/types";
import { cn } from "@/lib/utils";

/* ---------------- Bottom sheet ---------------- */

export function BottomSheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  /* ---- 끌어내려 닫기: 손잡이·제목을 끌거나, 내용이 맨 위일 때 내용을 아래로 끌면 따라 내려와요 ---- */
  const sheetRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; t: number; active: boolean } | null>(null);
  const [dy, setDy] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [closing, setClosing] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (open) {
      setDy(0);
      setClosing(false);
      setDragging(false);
      drag.current = null;
    }
  }, [open]);

  const begin = (y: number, active: boolean) => {
    drag.current = { y, t: performance.now(), active };
  };
  const move = (y: number) => {
    const d = drag.current;
    if (!d) return false;
    const delta = y - d.y;
    if (!d.active) {
      // 내용에서 시작한 끌기: 맨 위에서 아래로 끌 때만 시트를 움직여요 (그 외에는 그냥 스크롤)
      const top = (scrollRef.current?.scrollTop ?? 0) <= 0;
      if (delta > 6 && top) {
        d.active = true;
        d.y = y;
        d.t = performance.now();
        setDragging(true);
      } else {
        if (delta < 0 || !top) drag.current = null;
        return false;
      }
    }
    setDy(Math.max(0, y - d.y));
    return true;
  };
  const end = (y: number) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.active) return;
    setDragging(false);
    const moved = Math.max(0, y - d.y);
    const speed = moved / Math.max(1, performance.now() - d.t);
    const h = sheetRef.current?.offsetHeight ?? 400;
    if (moved > h * 0.25 || (speed > 0.6 && moved > 30)) {
      setClosing(true);
      setDy(h);
      setTimeout(() => onCloseRef.current(), 200);
    } else {
      setDy(0);
    }
  };

  // 내용 영역의 끌기는 스크롤을 막아야 해서(passive: false) 직접 연결해요
  useEffect(() => {
    const el = scrollRef.current;
    if (!open || !el) return;
    const onStart = (e: TouchEvent) => {
      // 시간 막대·입력칸을 만질 때는 시트를 끌지 않아요
      if ((e.target as HTMLElement).closest?.("[data-no-sheet-drag],[role=slider],input,textarea,.touch-none")) {
        drag.current = null;
        return;
      }
      begin(e.touches[0].clientY, false);
    };
    const onMove = (e: TouchEvent) => {
      if (move(e.touches[0].clientY) && e.cancelable) e.preventDefault();
    };
    const onEnd = (e: TouchEvent) => end(e.changedTouches[0].clientY);
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [open]);

  if (!open) return null;
  const h = sheetRef.current?.offsetHeight ?? 400;
  return (
    <div className="fixed inset-0 z-[70] flex justify-center">
      <div
        className="absolute inset-0 animate-fade-in bg-[#1e1d1b]/35"
        style={{ opacity: Math.max(0, 1 - dy / h), transition: dragging ? "none" : "opacity 200ms ease" }}
        onClick={onClose}
      />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="absolute bottom-0 flex max-h-[85dvh] w-full max-w-[430px] animate-slide-up flex-col rounded-t-[28px] border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
        style={{
          transform: dy ? `translateY(${dy}px)` : undefined,
          transition: dragging ? "none" : closing ? "transform 200ms ease-in" : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        {/* 손잡이 + 제목: 아래로 끌면 닫혀요 */}
        <div
          className="shrink-0 cursor-grab touch-none select-none active:cursor-grabbing"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest("button,a,input,textarea")) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            begin(e.clientY, true);
            setDragging(true);
          }}
          onPointerMove={(e) => drag.current?.active && move(e.clientY)}
          onPointerUp={(e) => end(e.clientY)}
          onPointerCancel={(e) => end(e.clientY)}
        >
          <div className="flex justify-center pt-3 pb-2">
            <span className="h-1.5 w-11 rounded-full bg-line-strong" />
          </div>
          {title && <h2 className="px-5 pt-1 pb-3 text-lg font-bold">{title}</h2>}
        </div>
        <div ref={scrollRef} className="overflow-y-auto overscroll-contain">
          {children}
        </div>
      </div>
    </div>
  );
}

/* ---------------- Center modal ---------------- */

export function Modal({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose?: () => void;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center px-6">
      <div className="absolute inset-0 animate-fade-in bg-[#1e1d1b]/40" onClick={onClose} />
      <div className="relative w-full max-w-[360px] animate-pop-in rounded-[28px] border border-line bg-surface p-6 shadow-xl">{children}</div>
    </div>
  );
}

/* ---------------- Header ---------------- */

export function SubHeader({
  title,
  right,
  onTitleClick,
  titleLabel,
}: {
  title?: string;
  right?: React.ReactNode;
  /** 있으면 제목을 눌러 바꿀 수 있어요 */
  onTitleClick?: () => void;
  titleLabel?: string;
}) {
  const router = useRouter();
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-1 border-b border-line/70 bg-background/90 px-2 backdrop-blur">
      <button
        aria-label="뒤로 가기"
        className="flex h-10 w-10 items-center justify-center rounded-full active:bg-sand"
        onClick={() => (window.history.length > 1 ? router.back() : router.push("/community"))}
      >
        <ChevronLeft size={26} strokeWidth={1.8} />
      </button>
      <h1 className="min-w-0 flex-1 truncate text-[17px] font-bold">
        {onTitleClick ? (
          <button
            onClick={onTitleClick}
            aria-label={titleLabel}
            className="flex max-w-full items-center gap-1 rounded-lg px-1 text-left active:bg-sand"
          >
            <span className="truncate">{title}</span>
            <Pencil size={13} strokeWidth={2} className="shrink-0 text-stone" aria-hidden />
          </button>
        ) : (
          title
        )}
      </h1>
      {right}
    </header>
  );
}

/* ---------------- Mock photo ---------------- */

/** 실제 사진 업로드(S3) 전까지 쓰는 목업 사진: 원색 그라데이션 대신 바랜 필름 톤의 단색 종이 */
export function MockPhoto({
  place,
  className,
  emojiSize = "text-5xl",
  credit,
  children,
}: {
  place: Pick<Place, "emoji" | "hue"> & Partial<Pick<Place, "id" | "name">>;
  className?: string;
  emojiSize?: string;
  /** 사진이 있으면 오른쪽 아래에 출처(카카오맵)를 작게 표시 */
  credit?: boolean;
  children?: React.ReactNode;
}) {
  const h = place.hue;
  // 카카오 장소면 카카오맵 대표 사진을, 없으면 이모지를 보여 줘요
  const photo = usePlacePhoto(place.id);
  // 축소판이 안 열리면 원본으로 한 번 더, 그래도 안 되면 이모지
  const [useOriginal, setUseOriginal] = useState(false);
  const src = photo ? (useOriginal ? photo : photoSrc(photo, credit ? "lg" : "sm")) : null;
  return (
    <div
      className={cn("relative flex items-center justify-center overflow-hidden", className)}
      style={{ background: `hsl(${h} 32% 91%)`, boxShadow: "inset 0 0 0 1px rgba(30,29,27,0.04)" }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={place.name ? `${place.name} 대표 사진` : ""}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => {
            if (!useOriginal && src !== photo) setUseOriginal(true);
            else if (place.id) markBroken(place.id);
          }}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <span className={cn("select-none", emojiSize)}>{place.emoji}</span>
      )}
      {photo && credit && (
        <span className="absolute right-2 bottom-2 rounded-full bg-black/45 px-2 py-0.5 text-[10px] font-medium text-white">카카오맵</span>
      )}
      {children}
    </div>
  );
}

/* ---------------- 지도 공통 (크림·베이지 종이 지도) ---------------- */

const MAP = {
  ground: "#f4efe6",
  road: "#fbf8f3",
  water: "#e2e9e3",
  park: "#e7eadb",
};

/** 핀을 지나는 부드러운 곡선 (Catmull-Rom → 베지어). 두 점이면 살짝 휘게 */
function smoothPath(pts: { x: number; y: number }[]) {
  if (pts.length < 2) return "";
  const f = (n: number) => n.toFixed(1);
  if (pts.length === 2) {
    const [a, b] = pts;
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const bow = Math.min(10, len * 0.18);
    return `M${f(a.x)} ${f(a.y)} Q${f(mx - (dy / len) * bow)} ${f(my + (dx / len) * bow)} ${f(b.x)} ${f(b.y)}`;
  }
  let d = `M${f(pts[0].x)} ${f(pts[0].y)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6, c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6, c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(p2.x)} ${f(p2.y)}`;
  }
  return d;
}

/** 지도 바탕 (도로·강·공원) */
function MapGround() {
  return (
    <>
      <rect width="100" height="100" fill={MAP.ground} />
      <path d="M-5 82 C 25 68, 50 94, 105 74" stroke={MAP.water} strokeWidth="8" fill="none" />
      <rect x="38" y="4" width="24" height="16" rx="4" fill={MAP.park} />
      <rect x="80" y="46" width="16" height="14" rx="4" fill={MAP.park} />
      <rect x="4" y="50" width="14" height="12" rx="4" fill={MAP.park} />
      <path d="M0 40 H100 M30 0 V100 M74 0 V100 M0 10 L100 34" stroke={MAP.road} strokeWidth="2.2" fill="none" />
      <path d="M0 64 H30 M52 40 V100" stroke={MAP.road} strokeWidth="1.2" fill="none" />
    </>
  );
}

/* ---------------- Mock route map ---------------- */

export function RouteMap({
  points,
  className,
  onPinClick,
  selected,
}: {
  points: { emoji: string; name: string; x?: number; y?: number }[];
  /** 높이를 정하면 기본 높이(h-44) 대신 써요 */
  className?: string;
  /** 핀을 누르면 그 장소 순서(0부터) */
  onPinClick?: (i: number) => void;
  selected?: number | null;
}) {
  const n = points.length;
  const hasGeo = n > 1 && points.every((p) => typeof p.x === "number" && typeof p.y === "number");
  const coords = hasGeo ? geoToBox(points as { x: number; y: number }[]) : points.map((_, i) => {
    const x = n === 1 ? 50 : 12 + (i * 76) / (n - 1);
    const y = [62, 30, 58, 26, 64, 34][i % 6];
    return { x, y };
  });
  return (
    <div className={cn("relative overflow-hidden", className ?? "h-44")} style={{ background: MAP.ground }}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
        <MapGround />
        <path
          d={smoothPath(coords)}
          stroke="var(--primary)"
          strokeWidth="2.4"
          strokeDasharray="5 4"
          strokeLinecap="round"
          fill="none"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {coords.map((c, i) => (
        <button
          key={i}
          type="button"
          tabIndex={onPinClick ? 0 : -1}
          aria-label={`${i + 1}번 ${points[i].name}`}
          onClick={() => onPinClick?.(i)}
          className={cn(
            "absolute flex -translate-x-1/2 -translate-y-full flex-col items-center p-1",
            !onPinClick && "pointer-events-none",
          )}
          style={{ left: `${c.x}%`, top: `${c.y}%` }}
        >
          <span
            className={cn(
              "mb-1 max-w-20 truncate rounded-full border bg-white/95 px-2 py-0.5 text-[10px] font-semibold",
              selected === i ? "border-foreground" : "border-line",
            )}
          >
            {points[i].name}
          </span>
          <span
            className={cn(
              "font-num flex h-6 w-6 items-center justify-center rounded-full border-2 border-white text-[11px] font-bold text-white shadow-md transition-transform",
              selected === i ? "scale-125 bg-foreground" : "bg-primary",
            )}
          >
            {i + 1}
          </span>
        </button>
      ))}
      <span className="absolute bottom-2 left-2 rounded-full border border-line bg-white/85 px-2 py-0.5 text-[10px] text-stone">
        동선 미리보기
      </span>
    </div>
  );
}

/** 경위도 → 지도 상자 안 % 좌표 (가로 12~88, 세로 28~74), 비율 유지 */
function geoToBox(pts: { x: number; y: number }[]) {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, (maxY - minY) * 1.25, 0.002);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const out = pts.map((p) => ({
    x: 50 + ((p.x - cx) / span) * 76,
    y: 51 - ((p.y - cy) / span) * 46 * 1.25,
  }));
  // 거의 같은 위치의 핀은 겹치지 않게 살짝 비켜 놓기
  out.forEach((c, i) => {
    for (let j = 0; j < i; j++) {
      if (Math.abs(out[j].x - c.x) < 7 && Math.abs(out[j].y - c.y) < 9) {
        c.x = Math.min(90, c.x + 9);
        c.y = c.y > 50 ? c.y - 10 : c.y + 10;
      }
    }
  });
  return out;
}

/* ---------------- Route thumbnail ---------------- */

const PIN_GAP = 12; // 핀 지름(9.2) + 여유. 이보다 가까우면 번호가 겹쳐 보입니다.

/** 겹치는 핀을 서로 밀어내 최소 간격을 확보합니다 (같은 좌표여도 펼쳐짐). 썸네일 안쪽으로만 움직입니다. */
function spreadPins(pts: { x: number; y: number }[]) {
  const out = pts.map((p) => ({ ...p }));
  for (let iter = 0; iter < 40; iter++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        let dx = out[j].x - out[i].x, dy = out[j].y - out[i].y;
        let dist = Math.hypot(dx, dy);
        if (dist >= PIN_GAP) continue;
        if (dist < 0.01) {
          // 같은 자리: 순서에 따라 다른 방향으로 벌립니다
          const a = (j * 2.4) % (Math.PI * 2);
          dx = Math.cos(a); dy = Math.sin(a); dist = 1;
        }
        const push = (PIN_GAP - dist) / 2 + 0.01;
        const ux = dx / dist, uy = dy / dist;
        out[i].x -= ux * push; out[i].y -= uy * push;
        out[j].x += ux * push; out[j].y += uy * push;
        moved = true;
      }
    }
    for (const p of out) {
      p.x = Math.min(90, Math.max(10, p.x));
      p.y = Math.min(80, Math.max(10, p.y));
    }
    if (!moved) break;
  }
  return out;
}

/**
 * 인증 사진이 아직 없는 코스의 대표 썸네일. 크림 종이 지도 + 테라코타 점선 곡선 동선 + 미니 핀.
 * (목록에 여러 개가 뜨므로 SDK 지도 대신 가벼운 SVG로 그립니다)
 */
export function RouteThumb({
  points,
  className,
  children,
}: {
  points: { x?: number; y?: number }[];
  className?: string;
  children?: React.ReactNode;
}) {
  const n = points.length;
  const geo = n > 1 && points.every((p) => typeof p.x === "number" && typeof p.y === "number");
  let pts: { x: number; y: number }[];
  if (geo) {
    const xs = points.map((p) => p.x!), ys = points.map((p) => p.y!);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    // 최소 범위는 약 35m: 걸어서 닿는 가까운 장소들도 한가운데로 뭉치지 않게 펼칩니다.
    const span = Math.max(maxX - minX, (maxY - minY) * 1.25, 0.0004);
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    pts = spreadPins(points.map((p) => ({ x: 48 + ((p.x! - cx) / span) * 56, y: 46 - ((p.y! - cy) / span) * 56 * 1.25 })));
  } else {
    pts = points.map((_, i) => ({ x: n === 1 ? 50 : 18 + (i * 64) / (n - 1), y: [64, 36, 60, 32, 66][i % 5] }));
  }
  return (
    <div className={cn("relative overflow-hidden", className)} style={{ background: MAP.ground }}>
      <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full" aria-hidden>
        <MapGround />
        {/* 동선: 흰 테두리 위에 테라코타 점선 곡선 */}
        <path d={smoothPath(pts)} stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none" opacity="0.9" />
        <path
          d={smoothPath(pts)}
          stroke="var(--primary)"
          strokeWidth="1.8"
          strokeDasharray="3.2 2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        {pts.map((c, i) => (
          <g key={i}>
            <ellipse cx={c.x} cy={c.y + 5.4} rx="3" ry="0.9" fill="#1e1d1b" opacity="0.08" />
            <circle
              cx={c.x}
              cy={c.y}
              r="4.6"
              fill={i === 0 ? "var(--primary)" : "#fff"}
              stroke="var(--primary)"
              strokeWidth="1.3"
            />
            <text
              x={c.x}
              y={c.y + 1.7}
              textAnchor="middle"
              fontSize="4.6"
              fontWeight="700"
              className="font-num"
              fill={i === 0 ? "#fff" : "var(--primary)"}
            >
              {i + 1}
            </text>
          </g>
        ))}
      </svg>
      {children}
    </div>
  );
}

/* ---------------- Switch ---------------- */

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", checked ? "bg-primary" : "bg-line-strong")}
    >
      <span
        className={cn(
          "absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform",
          checked && "translate-x-5",
        )}
      />
    </button>
  );
}

export function VerifiedMark({ className }: { className?: string }) {
  return (
    <span className={cn("shrink-0", className)} role="img" aria-label="인증 완료" title="실제 방문 인증 완료">
      🏅
    </span>
  );
}

/** 운영팀이 만든 코스 표시 (인증 배지 대신) */
export function OfficialMark({ className, size = "sm" }: { className?: string; size?: "sm" | "md" }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full bg-ink font-semibold whitespace-nowrap text-white",
        size === "md" ? "px-2.5 py-1 text-[12px]" : "px-2 py-0.5 text-[11px]",
        className,
      )}
      title="맘대로 운영팀이 직접 골랐어요"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
      맘대로 에디터
    </span>
  );
}

/** 커뮤니티 카드 오른쪽 위 빨간 점: 새 글 · 읽은 뒤 바뀐 글 (유튜브 구독의 새 글 점처럼, `src/lib/feedSeen.ts`) */
export function NewDot({ status, className }: { status: "new" | "updated"; className?: string }) {
  const label = status === "new" ? "새 글" : "업데이트된 글";
  return (
    <span className={cn("absolute -top-1 -right-1 z-10 flex h-3.5 w-3.5", className)} title={label}>
      <span className="absolute inset-0 rounded-full bg-alert ring-[3px] ring-background" aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** 이미 읽은 글 표시 (카드 사진 왼쪽 아래) */
export function ReadBadge({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-0.5 rounded-full bg-black/45 py-0.5 pr-2 pl-1.5 text-[11px] font-medium text-white", className)}>
      <Check size={12} strokeWidth={2.6} aria-hidden />
      읽음
    </span>
  );
}
