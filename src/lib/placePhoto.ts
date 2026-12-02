"use client";

/**
 * 장소 대표 사진을 화면에서 쓰는 곳마다 따로 묻지 않도록 모아서(30ms) 한 번에 받아 와요.
 * 받은 결과는 이번 접속 동안 기억해요. 사진이 없으면 null → 이모지로 보여 줘요.
 */
import { useEffect, useState } from "react";

const cache = new Map<string, string | null>();
const listeners = new Map<string, Set<() => void>>();
const queue = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;

const isKakaoId = (id?: string): id is string => !!id && /^kakao-\d{1,15}$/.test(id);

function notify(id: string) {
  listeners.get(id)?.forEach((f) => f());
}

async function flush() {
  timer = null;
  const ids = [...queue];
  queue.clear();
  for (let i = 0; i < ids.length; i += 20) {
    const chunk = ids.slice(i, i + 20).sort();
    try {
      const res = await fetch(`/api/places/photos?ids=${chunk.join(",")}`);
      const { photos } = (await res.json()) as { photos: Record<string, string | null> };
      for (const id of chunk) {
        cache.set(id, photos?.[id] ?? null);
        notify(id);
      }
    } catch {
      for (const id of chunk) {
        cache.set(id, null);
        notify(id);
      }
    }
  }
}

function request(id: string) {
  if (cache.has(id) || queue.has(id)) return;
  queue.add(id);
  timer ??= setTimeout(flush, 30);
}

/**
 * 카카오 사진은 원본이 1MB가 넘어서 카카오 축소판(webp)으로 받아요.
 * sm: 카드·목록용 정사각형 240px / lg: 상세용 640x360
 */
export function photoSrc(url: string, size: "sm" | "lg") {
  if (!/^https:\/\/[^/]*kakaocdn\.net\//.test(url) || url.includes("/cthumb/")) return url;
  const opt = size === "lg" ? "C640x360.fwebp.q75" : "C240x240.fwebp.q75";
  return `https://img1.kakaocdn.net/cthumb/local/${opt}/?fname=${encodeURIComponent(url)}`;
}

/** 사진을 불러오지 못한 주소(깨진 이미지)는 이모지로 돌아가요 */
export function markBroken(id: string) {
  cache.set(id, null);
  notify(id);
}

export function usePlacePhoto(id?: string): string | null {
  const [url, setUrl] = useState<string | null>(() => (isKakaoId(id) ? cache.get(id) ?? null : null));
  useEffect(() => {
    if (!isKakaoId(id)) {
      setUrl(null);
      return;
    }
    const update = () => setUrl(cache.get(id) ?? null);
    let set = listeners.get(id);
    if (!set) listeners.set(id, (set = new Set()));
    set.add(update);
    update();
    request(id);
    return () => {
      set.delete(update);
    };
  }, [id]);
  return url;
}
