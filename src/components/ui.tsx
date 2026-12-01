"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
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
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70] flex justify-center">
      <div className="absolute inset-0 animate-fade-in bg-black/40" onClick={onClose} />
      <div className="absolute bottom-0 flex max-h-[85dvh] w-full max-w-[430px] animate-slide-up flex-col rounded-t-3xl bg-white pb-[env(safe-area-inset-bottom)]">
        <div className="flex justify-center pt-3 pb-1">
          <span className="h-1 w-10 rounded-full bg-gray-200" />
        </div>
        {title && <h2 className="px-5 pt-2 pb-3 text-lg font-bold">{title}</h2>}
        <div className="overflow-y-auto">{children}</div>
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
      <div className="absolute inset-0 animate-fade-in bg-black/45" onClick={onClose} />
      <div className="relative w-full max-w-[360px] animate-pop-in rounded-3xl bg-white p-6 shadow-2xl">{children}</div>
    </div>
  );
}

/* ---------------- Header ---------------- */

export function SubHeader({ title, right }: { title?: string; right?: React.ReactNode }) {
  const router = useRouter();
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-1 border-b border-gray-50 bg-white/95 px-2 backdrop-blur">
      <button
        aria-label="뒤로 가기"
        className="flex h-10 w-10 items-center justify-center rounded-full active:bg-gray-100"
        onClick={() => (window.history.length > 1 ? router.back() : router.push("/community"))}
      >
        <ChevronLeft size={26} />
      </button>
      <h1 className="flex-1 truncate text-[17px] font-bold">{title}</h1>
      {right}
    </header>
  );
}

/* ---------------- Mock photo ---------------- */

/** 실제 사진 업로드(S3) 전까지 쓰는 그라디언트 목업 사진 */
export function MockPhoto({
  place,
  className,
  emojiSize = "text-5xl",
  children,
}: {
  place: Pick<Place, "emoji" | "hue">;
  className?: string;
  emojiSize?: string;
  children?: React.ReactNode;
}) {
  const h = place.hue;
  return (
    <div
      className={cn("relative flex items-center justify-center overflow-hidden", className)}
      style={{
        background: `radial-gradient(circle at 30% 20%, hsl(${h} 90% 92%), transparent 60%), linear-gradient(135deg, hsl(${h} 70% 82%), hsl(${(h + 35) % 360} 65% 66%))`,
      }}
    >
      <span className={cn("drop-shadow-sm select-none", emojiSize)}>{place.emoji}</span>
      {children}
    </div>
  );
}

/* ---------------- Mock route map ---------------- */

export function RouteMap({
  points,
  className,
}: {
  points: { emoji: string; name: string; x?: number; y?: number }[];
  className?: string;
}) {
  const n = points.length;
  const hasGeo = n > 1 && points.every((p) => typeof p.x === "number" && typeof p.y === "number");
  const coords = hasGeo ? geoToBox(points as { x: number; y: number }[]) : points.map((_, i) => {
    const x = n === 1 ? 50 : 12 + (i * 76) / (n - 1);
    const y = [62, 30, 58, 26, 64, 34][i % 6];
    return { x, y };
  });
  const path = coords.map((c, i) => `${i ? "L" : "M"}${c.x} ${c.y}`).join(" ");
  return (
    <div className={cn("relative h-44 overflow-hidden bg-[#eef3ea]", className)}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        {/* 목업 지도 배경: 도로·강 */}
        <path d="M-5 85 C 25 70, 45 95, 105 75" stroke="#cfe3f5" strokeWidth="9" fill="none" />
        <path d="M0 45 H100 M35 0 V100 M72 0 V100 M0 15 L100 40" stroke="#ffffff" strokeWidth="2.2" fill="none" />
        <rect x="40" y="5" width="22" height="18" rx="3" fill="#dcebd3" />
        <rect x="78" y="50" width="16" height="14" rx="3" fill="#dcebd3" />
        <path d={path} stroke="var(--primary)" strokeWidth="1.6" strokeDasharray="3 2.2" fill="none" vectorEffect="non-scaling-stroke" />
      </svg>
      {coords.map((c, i) => (
        <div
          key={i}
          className="absolute flex -translate-x-1/2 -translate-y-full flex-col items-center"
          style={{ left: `${c.x}%`, top: `${c.y}%` }}
        >
          <span className="mb-0.5 max-w-20 truncate rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-medium shadow-sm">
            {points[i].name}
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-primary text-xs font-bold text-white shadow-md">
            {i + 1}
          </span>
        </div>
      ))}
      <span className="absolute right-2 bottom-2 rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] text-gray-500">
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

const PIN_GAP = 13; // 핀 지름(10.4) + 여유. 이보다 가까우면 번호가 겹쳐 보입니다.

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
 * 인증 사진이 아직 없는 코스의 대표 썸네일. 동선 지도 스타일의 정사각 카드.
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
  const d = pts.map((c, i) => `${i ? "L" : "M"}${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" ");
  return (
    <div className={cn("relative overflow-hidden bg-[#f3f6f1]", className)}>
      <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full" aria-hidden>
        <path d="M-5 80 C 25 66, 50 92, 105 72" stroke="#dbe9f6" strokeWidth="8" fill="none" />
        <path d="M0 40 H100 M30 0 V100 M74 0 V100 M0 10 L100 34" stroke="#ffffff" strokeWidth="2.4" fill="none" />
        <rect x="38" y="4" width="24" height="16" rx="3" fill="#e2eedb" />
        <rect x="80" y="46" width="16" height="14" rx="3" fill="#e2eedb" />
        <path d={d} stroke="var(--primary)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        {pts.map((c, i) => (
          <g key={i}>
            <circle cx={c.x} cy={c.y} r="5.2" fill="var(--primary)" stroke="#fff" strokeWidth="1.6" />
            <text x={c.x} y={c.y + 2} textAnchor="middle" fontSize="5.6" fontWeight="800" fill="#fff">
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
      className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", checked ? "bg-primary" : "bg-gray-200")}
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
