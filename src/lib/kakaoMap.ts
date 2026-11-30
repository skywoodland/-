"use client";

/** 카카오맵 JS SDK를 한 번만 불러옵니다. 키가 없거나 실패하면 reject. */
let loading: Promise<typeof kakao> | null = null;

export const KAKAO_JS_KEY = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;

export function loadKakaoMaps(): Promise<typeof kakao> {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"));
  if (!KAKAO_JS_KEY) return Promise.reject(new Error("NEXT_PUBLIC_KAKAO_JS_KEY 없음"));
  if (window.kakao?.maps?.LatLng) return Promise.resolve(window.kakao);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${KAKAO_JS_KEY}&autoload=false`;
    script.async = true;
    script.onload = () => {
      if (!window.kakao?.maps) return reject(new Error("카카오맵 SDK를 불러오지 못했어요"));
      window.kakao.maps.load(() => resolve(window.kakao!));
    };
    script.onerror = () => {
      loading = null; // 다음에 다시 시도
      reject(new Error("카카오맵 SDK 로드 실패 (도메인 등록·키 확인)"));
    };
    document.head.appendChild(script);
  });
  return loading;
}
