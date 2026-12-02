/**
 * 카카오톡 공유 (카카오 JavaScript SDK). 카카오맵 SDK(window.kakao)와는 별개인 window.Kakao 예요.
 * NEXT_PUBLIC_KAKAO_JS_KEY 로 Kakao.init 하고, Kakao.Share.sendDefault(feed)로 보내요.
 * 카카오 디벨로퍼스 콘솔에서 [앱] > [플랫폼 키] > [JavaScript 키] > [JavaScript SDK 도메인]과
 * [앱] > [제품 링크 관리] > 웹 도메인에 배포 주소가 등록돼 있어야 공유창과 메시지 링크가 동작해요.
 */

/** POST /api/courses/[id]/share 응답 */
export interface ShareInfo {
  /** 로그인 없이 열리는 공유 링크 (/community/{id}?s=토큰) */
  url: string;
  title: string;
  /** 예: "성수동 · 4곳 | 성수 소바집 → 어니언 성수 → 서울숲" */
  description: string;
  /** 카톡 카드 그림: 그림 지도 → 인증 사진 → 동선 그림 */
  imageUrl: string;
}

interface KakaoLink {
  mobileWebUrl: string;
  webUrl: string;
}
interface KakaoSdk {
  init(key: string): void;
  isInitialized(): boolean;
  Share: {
    sendDefault(o: {
      objectType: "feed";
      content: { title: string; description: string; imageUrl: string; imageWidth?: number; imageHeight?: number; link: KakaoLink };
      buttons?: { title: string; link: KakaoLink }[];
    }): void;
  };
}

declare global {
  interface Window {
    Kakao?: KakaoSdk;
  }
}

const SDK_URL = "https://t1.kakaocdn.net/kakao_js_sdk/2.7.4/kakao.min.js";
let loading: Promise<KakaoSdk> | null = null;

/** SDK를 한 번만 불러와서 init 해요 */
export function loadKakaoShare(): Promise<KakaoSdk> {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"));
  const key = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;
  if (!key) return Promise.reject(new Error("카카오톡 공유 준비가 안 됐어요 (NEXT_PUBLIC_KAKAO_JS_KEY가 없어요)"));
  const ready = (k: KakaoSdk) => {
    if (!k.isInitialized()) k.init(key);
    return k;
  };
  if (window.Kakao?.Share) return Promise.resolve(ready(window.Kakao));
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SDK_URL;
    s.async = true;
    s.crossOrigin = "anonymous";
    s.onload = () => (window.Kakao ? resolve(ready(window.Kakao)) : reject(new Error("카카오톡 공유 SDK를 불러오지 못했어요")));
    s.onerror = () => {
      loading = null; // 다음에 다시 시도
      reject(new Error("카카오톡 공유 SDK를 불러오지 못했어요. 인터넷 연결을 확인해 주세요"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/** 코스 카드를 카카오톡으로 보내요 (제목·설명·그림 + [코스 자세히 보기] 버튼) */
export function sendCourseToKakao(k: KakaoSdk, info: ShareInfo) {
  const link = { mobileWebUrl: info.url, webUrl: info.url };
  k.Share.sendDefault({
    objectType: "feed",
    content: { title: info.title, description: info.description, imageUrl: info.imageUrl, imageWidth: 800, imageHeight: 800, link },
    buttons: [{ title: "코스 자세히 보기", link }],
  });
}
