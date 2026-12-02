"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** 가로로 넘기는 줄인지 (스크롤바를 숨긴 가로 목록) */
function hScroller(el: EventTarget | null): HTMLElement | null {
  let n = el as HTMLElement | null;
  while (n && n !== document.body) {
    if (n.classList?.contains("no-scrollbar") && n.scrollWidth > n.clientWidth + 2) {
      const ox = getComputedStyle(n).overflowX;
      if (ox === "auto" || ox === "scroll") return n;
    }
    n = n.parentElement;
  }
  return null;
}

/**
 * PC(마우스)에서도 가로 목록을 넘길 수 있게 해요. 앱 전체에 한 번만 붙여요.
 * - 마우스로 끌면 옆으로 넘어가요 (끈 뒤에는 버튼이 눌리지 않게)
 * - 마우스 휠(세로)도 옆으로 넘겨요
 * 휴대폰 손가락 스와이프는 원래대로 브라우저가 처리해요.
 */
export function DesktopDragScroll() {
  useEffect(() => {
    let drag: { el: HTMLElement; x: number; left: number; moved: boolean } | null = null;
    const down = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      const el = hScroller(e.target);
      if (!el) return;
      drag = { el, x: e.clientX, left: el.scrollLeft, moved: false };
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < 6) return;
      drag.moved = true;
      drag.el.style.scrollBehavior = "auto";
      drag.el.scrollLeft = drag.left - dx;
      e.preventDefault();
    };
    const up = () => {
      if (drag?.moved) {
        // 끌기를 마친 바로 그 클릭은 버튼을 누르지 않게
        const stop = (ev: MouseEvent) => {
          ev.stopPropagation();
          ev.preventDefault();
        };
        window.addEventListener("click", stop, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 0);
        drag.el.style.scrollBehavior = "";
      }
      drag = null;
    };
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      const el = hScroller(e.target);
      if (!el) return;
      const max = el.scrollWidth - el.clientWidth;
      // 끝까지 갔으면 페이지가 세로로 스크롤되게 둬요
      if ((e.deltaY > 0 && el.scrollLeft >= max - 1) || (e.deltaY < 0 && el.scrollLeft <= 0)) return;
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    };
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("wheel", wheel, { passive: false });
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("wheel", wheel);
    };
  }, []);
  return null;
}

/**
 * 가로 목록 + 양쪽 화살표 (마우스가 있는 기기에서만 보여요). 넘길 게 남아 있는 쪽에만 화살표가 떠요.
 */
export function HScroll({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setEdge({ left: el.scrollLeft > 4, right: el.scrollLeft < el.scrollWidth - el.clientWidth - 4 });
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    Array.from(el.children).forEach((c) => ro.observe(c));
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [children]);
  const go = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.7, behavior: "smooth" });
  const arrow = "pointer-hover absolute top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-surface text-ink shadow-sm";
  return (
    <div className="relative">
      <div ref={ref} className={cn("no-scrollbar overflow-x-auto", className)}>
        {children}
      </div>
      {edge.left && (
        <button type="button" aria-label="왼쪽으로 넘기기" onClick={() => go(-1)} className={cn(arrow, "left-0")}>
          <ChevronLeft size={18} />
        </button>
      )}
      {edge.right && (
        <button type="button" aria-label="오른쪽으로 넘기기" onClick={() => go(1)} className={cn(arrow, "right-0")}>
          <ChevronRight size={18} />
        </button>
      )}
    </div>
  );
}
