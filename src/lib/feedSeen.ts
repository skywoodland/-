"use client";

/**
 * 커뮤니티 글 읽음 · 새 글 · 업데이트 표시 (이 기기에 기억, 서버에 안 보내요)
 *
 * - 읽음: 피드에서 글을 눌러 열면 그 글의 내용 지문(version)과 함께 기록
 * - 업데이트: 읽은 글인데 지금 지문이 읽을 때와 다르면 (제목·소개·사진·칩 등이 바뀜)
 * - 새 글: 안 읽은 글 중 기준 시각 이후에 올라온 글. 기준은 이 기기에서 처음 커뮤니티를 연 때의 3일 전,
 *   그래도 7일보다 오래된 글은 새 글로 안 봐요
 * 피드 종류마다 키 앞에 붙여요: 코스 `c:`, 직장인 점심 `o:`
 */

import { useCallback, useEffect, useState } from "react";

const KEY = "mamdaero:feed-seen:v1";
const MAX_ITEMS = 800;
const DAY = 86400_000;
const EVENT = "mamdaero:feed-seen";

interface Store {
  /** 처음 연 때 (ms) */
  first: number;
  /** key → [읽은 시각(ms), 지문] */
  items: Record<string, [number, string]>;
}

export type SeenStatus = "new" | "updated" | "read" | null;

function load(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as Partial<Store>;
      if (typeof s.first === "number" && s.items && typeof s.items === "object") return { first: s.first, items: s.items };
    }
  } catch {}
  const fresh: Store = { first: Date.now(), items: {} };
  save(fresh);
  return fresh;
}

function save(s: Store) {
  try {
    const keys = Object.keys(s.items);
    if (keys.length > MAX_ITEMS) {
      keys
        .sort((a, b) => s.items[a][0] - s.items[b][0])
        .slice(0, keys.length - MAX_ITEMS)
        .forEach((k) => delete s.items[k]);
    }
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
}

/** 짧은 내용 지문 (FNV-1a) */
export function contentVersion(parts: (string | number | undefined | null)[]): string {
  const text = parts.map((p) => p ?? "").join("\u0001");
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** 읽음으로 기록 (카드를 누를 때) */
export function markRead(key: string, version: string) {
  const s = load();
  s.items[key] = [Date.now(), version];
  save(s);
  try {
    window.dispatchEvent(new Event(EVENT));
  } catch {}
}

/** 피드 화면에서 글마다 읽음·새 글·업데이트 상태를 알려 줘요 */
export function useFeedSeen() {
  const [store, setStore] = useState<Store | null>(null);
  useEffect(() => {
    const read = () => setStore(load());
    read();
    window.addEventListener(EVENT, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(EVENT, read);
      window.removeEventListener("storage", read);
    };
  }, []);

  const statusOf = useCallback(
    (key: string, createdAt: string, version: string): SeenStatus => {
      if (!store) return null;
      const hit = store.items[key];
      if (hit) return hit[1] === version ? "read" : "updated";
      const at = Date.parse(createdAt);
      const since = Math.max(store.first - 3 * DAY, Date.now() - 7 * DAY);
      return at > since ? "new" : null;
    },
    [store],
  );

  return { ready: !!store, statusOf };
}

/** 둘러보기 순서에서 이미 읽은 글(업데이트 없는)을 뒤로 미뤄요. 나머지 순서는 그대로 (첫 응답 때도 맞게 저장소를 바로 읽어요) */
export function unreadFirst<T>(list: T[], keyOf: (t: T) => string, versionOf: (t: T) => string): T[] {
  const items = load().items;
  const fresh: T[] = [];
  const read: T[] = [];
  for (const t of list) {
    const hit = items[keyOf(t)];
    (hit && hit[1] === versionOf(t) ? read : fresh).push(t);
  }
  return [...fresh, ...read];
}

/** 새로고침·둘러보기 순서용 시드 */
export function newFeedSeed() {
  return Math.random().toString(36).slice(2, 10);
}
