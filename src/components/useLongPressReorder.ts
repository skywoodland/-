"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

const LONG_PRESS_MS = 320;
const MOVE_TOLERANCE = 8; // 이만큼 먼저 움직이면 스크롤로 보고 드래그 취소
const EDGE = 96; // 화면 위/아래 가장자리에서 자동 스크롤
const BOTTOM_BAR = 96;

interface Options {
  /** 렌더된 항목의 key 순서 (FLIP 애니메이션용) */
  keys: string[];
  onMove: (from: number, to: number) => void;
  onEnd?: (moved: boolean) => void;
}

/**
 * 모바일 친화 순서 바꾸기.
 * - 카드를 길게 누르면(320ms) 드래그 시작, 그 전에 손가락이 움직이면 그냥 스크롤
 * - 손잡이(data-drag-handle)는 바로 드래그
 * - 드래그 중에는 페이지 스크롤을 막고, 화면 가장자리에서는 자동 스크롤
 * - 다른 카드들은 FLIP 애니메이션으로 부드럽게 자리 이동
 */
export function useLongPressReorder({ keys, onMove, onEnd }: Options) {
  const listRef = useRef<HTMLOListElement | null>(null);
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [pressIdx, setPressIdx] = useState<number | null>(null);

  const st = useRef({
    timer: 0 as ReturnType<typeof setTimeout> | 0,
    startX: 0,
    startY: 0,
    lastY: 0,
    grab: 0, // 카드 안에서 잡은 위치
    idx: -1,
    active: false,
    moved: false,
    raf: 0,
    suppressClick: false,
  });
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const prevTops = useRef(new Map<string, number>());

  const preventTouch = useCallback((e: TouchEvent) => {
    if (st.current.active) e.preventDefault();
  }, []);

  /** 드래그 중인 카드를 손가락 위치로 옮기고, 필요하면 순서를 바꿉니다 */
  const update = useCallback(() => {
    const s = st.current;
    const list = listRef.current;
    const el = itemRefs.current[s.idx];
    if (!s.active || !list || !el) return;
    const yInList = s.lastY - list.getBoundingClientRect().top;
    const top = yInList - s.grab;
    el.style.transform = `translateY(${top - el.offsetTop}px) scale(1.02)`;
    const center = top + el.offsetHeight / 2;
    const items = itemRefs.current;
    for (let j = 0; j < items.length; j++) {
      const o = items[j];
      if (!o || j === s.idx) continue;
      const mid = o.offsetTop + o.offsetHeight / 2;
      if ((j < s.idx && center < mid) || (j > s.idx && center > mid)) {
        onMoveRef.current(s.idx, j);
        s.idx = j;
        s.moved = true;
        setDragIdx(j);
        break;
      }
    }
  }, []);

  const loop = useCallback(() => {
    const s = st.current;
    if (!s.active) return;
    if (s.lastY < EDGE) window.scrollBy(0, -Math.ceil((EDGE - s.lastY) / 8));
    else if (s.lastY > window.innerHeight - BOTTOM_BAR - EDGE / 2)
      window.scrollBy(0, Math.ceil((s.lastY - (window.innerHeight - BOTTOM_BAR - EDGE / 2)) / 8));
    update();
    s.raf = requestAnimationFrame(loop);
  }, [update]);

  const activate = useCallback(
    (i: number, pointerId: number, target: HTMLElement) => {
      const s = st.current;
      const el = itemRefs.current[i];
      const list = listRef.current;
      if (!el || !list) return;
      s.active = true;
      s.idx = i;
      s.moved = false;
      s.grab = s.startY - list.getBoundingClientRect().top - el.offsetTop;
      try {
        target.setPointerCapture(pointerId);
      } catch {}
      el.style.transition = "box-shadow 0.15s";
      el.style.zIndex = "20";
      el.style.position = "relative";
      window.addEventListener("touchmove", preventTouch, { passive: false });
      navigator.vibrate?.(12);
      setPressIdx(null);
      setDragIdx(i);
      s.raf = requestAnimationFrame(loop);
    },
    [loop, preventTouch],
  );

  const finish = useCallback(() => {
    const s = st.current;
    if (s.timer) clearTimeout(s.timer);
    s.timer = 0;
    setPressIdx(null);
    if (!s.active) return;
    s.active = false;
    cancelAnimationFrame(s.raf);
    window.removeEventListener("touchmove", preventTouch);
    const el = itemRefs.current[s.idx];
    if (el) {
      el.style.transition = "transform 0.2s ease-out";
      el.style.transform = "";
      setTimeout(() => {
        el.style.zIndex = "";
        el.style.transition = "";
      }, 220);
    }
    s.suppressClick = true;
    setTimeout(() => (s.suppressClick = false), 0);
    setDragIdx(null);
    onEnd?.(s.moved);
  }, [onEnd, preventTouch]);

  useEffect(() => () => window.removeEventListener("touchmove", preventTouch), [preventTouch]);

  // 순서가 바뀐 뒤: 드래그 카드 위치 보정 + 나머지 카드 FLIP 애니메이션
  const keySig = keys.join("|");
  useLayoutEffect(() => {
    const s = st.current;
    itemRefs.current.forEach((el, i) => {
      if (!el) return;
      const k = keys[i];
      const prev = prevTops.current.get(k);
      const now = el.offsetTop;
      if (s.active && i === s.idx) return;
      if (prev !== undefined && prev !== now) {
        el.style.transition = "none";
        el.style.transform = `translateY(${prev - now}px)`;
        void el.offsetHeight; // reflow
        el.style.transition = "transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1)";
        el.style.transform = "";
      }
    });
    prevTops.current = new Map(keys.map((k, i) => [k, itemRefs.current[i]?.offsetTop ?? 0]));
    if (s.active) update();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keySig]);

  /** 각 카드(li 안의 본문)에 붙일 핸들러 */
  const bind = (i: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const t = e.target as HTMLElement;
      const isHandle = !!t.closest("[data-drag-handle]");
      // 바꾸기·삭제 같은 버튼은 그대로 (카드 본문 버튼처럼 data-longpress가 붙은 곳은 길게 누르기 허용)
      if (!isHandle && t.closest("button:not([data-longpress]), a, input")) return;
      const s = st.current;
      s.startX = e.clientX;
      s.startY = s.lastY = e.clientY;
      const target = e.currentTarget;
      const id = e.pointerId;
      if (isHandle) {
        e.preventDefault();
        activate(i, id, target);
        return;
      }
      setPressIdx(i);
      s.timer = setTimeout(() => activate(i, id, target), LONG_PRESS_MS);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = st.current;
      if (s.active) {
        s.lastY = e.clientY;
        return;
      }
      if (s.timer && (Math.abs(e.clientX - s.startX) > MOVE_TOLERANCE || Math.abs(e.clientY - s.startY) > MOVE_TOLERANCE)) {
        clearTimeout(s.timer);
        s.timer = 0;
        setPressIdx(null);
      }
    },
    onPointerUp: finish,
    onPointerCancel: finish,
    onContextMenu: (e: React.MouseEvent) => {
      if (st.current.timer || st.current.active) e.preventDefault();
    },
  });

  /** 드래그 직후 발생하는 click 무시용 */
  const shouldIgnoreClick = () => st.current.suppressClick;

  return { listRef, itemRefs, dragIdx, pressIdx, bind, shouldIgnoreClick };
}
