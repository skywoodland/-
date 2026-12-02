/**
 * 코스 편집 화면의 [+ 다른 장소 넣기] 카테고리. 화면과 서버(/api/places/nearby)가 같이 써요.
 * - query: 카카오 키워드 검색어 (앞뒤 장소 사이 근처에서 가까운 순으로 찾아요)
 * - bucket: 같은 종류만 남길 때 (음식점은 식당만, 카페는 카페만)
 * - stay: 넣었을 때 기본 머무는 시간(분)
 */
import type { SlotType } from "./itinerary";

export interface AddCategory {
  id: string;
  label: string;
  emoji: string;
  query: string;
  bucket?: "food" | "cafe" | "play";
  slot?: SlotType;
  stay: number;
}

export const ADD_CATEGORIES: AddCategory[] = [
  { id: "food", label: "음식점", emoji: "🍽️", query: "맛집", bucket: "food", stay: 70 },
  { id: "cafe", label: "카페", emoji: "☕", query: "카페", bucket: "cafe", stay: 50 },
  { id: "dessert", label: "디저트", emoji: "🍰", query: "디저트", bucket: "cafe", stay: 40 },
  { id: "shop", label: "소품샵", emoji: "🛍️", query: "소품샵", stay: 40 },
  { id: "walk", label: "산책로·공원", emoji: "🌳", query: "공원", stay: 40 },
  { id: "exhibit", label: "전시·미술관", emoji: "🖼️", query: "전시", stay: 60 },
  { id: "book", label: "서점", emoji: "📚", query: "서점", stay: 40 },
  { id: "photo", label: "사진 명소", emoji: "📸", query: "포토스팟", stay: 30 },
  { id: "workshop", label: "공방·체험", emoji: "🎨", query: "공방 체험", stay: 90 },
  { id: "play", label: "놀거리", emoji: "🎳", query: "가볼만한곳", stay: 60 },
  { id: "bar", label: "술집", emoji: "🍷", query: "술집", slot: "BAR", stay: 90 },
];

export const addCategoryOf = (id: string) => ADD_CATEGORIES.find((c) => c.id === id);

/** POST /api/places/nearby 요청 */
export interface NearbyRequest {
  category: string;
  /** 검색 중심 (앞뒤 장소의 가운데) */
  x: number;
  y: number;
  day: string;
  /** 넣을 자리의 예상 머무는 시각 (영업시간 확인용, 자정부터 분) */
  start: number;
  end: number;
  /** 코스에 이미 들어간 장소 id (결과에서 빼요) */
  excludeIds: string[];
  profileId?: string;
}
