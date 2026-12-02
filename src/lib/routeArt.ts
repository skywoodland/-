/**
 * 인증 코스 '그림 지도' 스타일 (화면·서버 공용)
 * 코스를 직접 다녀와 모든 장소를 인증하면, 고른 스타일로 그 코스의 동선을 그린 그림 지도를 만들어 줘요.
 * 견본 그림(public/route-art/*.webp)은 고르는 화면의 미리보기이자 AI에게 주는 스타일 참고 그림이에요.
 */
export type RouteArtStyle = "vintage" | "watercolor" | "clay";

export const ROUTE_ART_STYLES: { id: RouteArtStyle; name: string; desc: string; emoji: string; sample: string }[] = [
  { id: "vintage", name: "빈티지 종이 지도", desc: "손그림 골목길 위 우표 모양 번호 핀과 빨간 점선", emoji: "📜", sample: "/route-art/vintage.webp" },
  { id: "watercolor", name: "수채화 동네", desc: "파스텔 수채화로 그린 동네와 반짝이는 노란 점선", emoji: "🎨", sample: "/route-art/watercolor.webp" },
  { id: "clay", name: "클레이 미니어처", desc: "말랑한 점토 마을을 걷는 귀여운 동물 친구들", emoji: "🧸", sample: "/route-art/clay.webp" },
];

export const isRouteArtStyle = (v: unknown): v is RouteArtStyle => ROUTE_ART_STYLES.some((s) => s.id === v);

/** 코스 하나당 그림 지도를 만들 수 있는 횟수 (AI 그림 비용 방어) */
export const ROUTE_ART_PER_COURSE = 3;

export interface RouteArt {
  id: string;
  style: RouteArtStyle;
  /** S3 주소 (S3 설정 전이면 없음) */
  url?: string;
  createdAt: string;
}

export interface RouteArtState {
  /** 서버에 그림 AI 키가 있고 DB 준비가 끝났는지 */
  enabled: boolean;
  /** enabled=false 인 이유 (DB 업그레이드 필요 등) */
  reason?: string;
  arts: RouteArt[];
  used: number;
  limit: number;
  /** 이 코스 주인인지 (만들기 버튼 표시) */
  isMine: boolean;
  /** 모든 장소 인증을 마쳤는지 (만들 수 있는 조건) */
  verified: boolean;
}
