"use client";

/**
 * 최근 본 커뮤니티 글 (코스·직장인 글 상세를 열 때마다 기록, 이 기기에만 기억 — 서버에 안 보내요)
 * [내 계정] > 최근 본 글(`/account/recent`)에서 날짜별 히스토리로 보여 줘요.
 * 같은 글을 다시 보면 맨 위로 올라가고, 최대 100개까지 남겨요.
 */

import { useCallback, useEffect, useState } from "react";

const KEY = "mamdaero:recent-views:v1";
const EVENT = "mamdaero:recent-views";
const MAX = 100;

export interface RecentView {
  /** `c:{코스 id}` · `o:{직장인 글 id}` */
  key: string;
  kind: "course" | "office";
  /** 다시 열 주소 (공유 링크 서명 `?s=`까지) */
  href: string;
  title: string;
  /** 코스: "성수동 · 장소 4곳" · 직장인: "가게 이름 · 한식" */
  sub: string;
  /** 커버 사진 주소 (없으면 이모지) */
  cover?: string;
  /** 카카오맵 대표 사진이면 true (축소판 주소·no-referrer로 열어요) */
  kakao?: boolean;
  /** 직장인 글에 내 사진이 없으면 카카오맵 대표 사진을 찾을 가게 id */
  placeId?: string;
  emoji: string;
  /** 본 시각 (ms) */
  at: number;
}

function load(): RecentView[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as RecentView[]) : [];
    return Array.isArray(list) ? list.filter((v) => v && typeof v.key === "string" && typeof v.href === "string") : [];
  } catch {
    return [];
  }
}

function save(list: RecentView[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
    window.dispatchEvent(new Event(EVENT));
  } catch {}
}

/** 글 상세를 열었을 때 기록 */
export function recordView(v: Omit<RecentView, "at">) {
  save([{ ...v, at: Date.now() }, ...load().filter((x) => x.key !== v.key)]);
}

export function removeView(key: string) {
  save(load().filter((x) => x.key !== key));
}

export function clearViews() {
  save([]);
}

/** 최근 본 글 목록 (최근 순). 다른 탭에서 바뀌어도 따라가요 */
export function useRecentViews() {
  const [list, setList] = useState<RecentView[] | null>(null);
  useEffect(() => {
    const read = () => setList(load());
    read();
    window.addEventListener(EVENT, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(EVENT, read);
      window.removeEventListener("storage", read);
    };
  }, []);
  const remove = useCallback((key: string) => removeView(key), []);
  const clear = useCallback(() => clearViews(), []);
  return { list, remove, clear };
}

/** 히스토리 묶음 제목: 오늘 · 어제 · 12월 1일 (목) */
export function dayLabel(at: number, now = Date.now()): string {
  const d = new Date(at);
  const startOf = (t: number) => new Date(new Date(t).toDateString()).getTime();
  const diff = Math.round((startOf(now) - startOf(at)) / 86400_000);
  if (diff <= 0) return "오늘";
  if (diff === 1) return "어제";
  const day = "일월화수목금토"[d.getDay()];
  const year = d.getFullYear() !== new Date(now).getFullYear() ? `${d.getFullYear()}년 ` : "";
  return `${year}${d.getMonth() + 1}월 ${d.getDate()}일 (${day})`;
}

export function timeLabel(at: number): string {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
