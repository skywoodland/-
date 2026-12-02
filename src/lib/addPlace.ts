/**
 * 코스 편집 화면의 [+ 다른 장소 넣기] 카테고리. 화면과 서버(/api/places/nearby)가 같이 써요.
 * - queries: 카카오 키워드 검색어 (앞뒤 장소 사이 근처에서 찾아요)
 * 검색어만으로는 '보라매공원점' 같은 식당도 걸리기 때문에, 서버가 카카오 카테고리로 한 번 더 걸러요
 * (규칙은 src/app/api/places/nearby/route.ts 의 RULES)
 * - stay: 넣었을 때 기본 머무는 시간(분)
 */
export interface AddCategory {
  id: string;
  label: string;
  emoji: string;
  queries: string[];
  stay: number;
}

export const ADD_CATEGORIES: AddCategory[] = [
  { id: "food", label: "음식점", emoji: "🍽️", queries: ["맛집"], stay: 70 },
  { id: "cafe", label: "카페", emoji: "☕", queries: ["카페"], stay: 50 },
  { id: "dessert", label: "디저트", emoji: "🍰", queries: ["디저트", "베이커리"], stay: 40 },
  { id: "shop", label: "소품샵", emoji: "🛍️", queries: ["소품샵", "편집숍"], stay: 40 },
  { id: "walk", label: "산책로·공원", emoji: "🌳", queries: ["공원", "산책로"], stay: 40 },
  { id: "exhibit", label: "전시·미술관", emoji: "🖼️", queries: ["전시", "미술관"], stay: 60 },
  { id: "book", label: "서점", emoji: "📚", queries: ["서점", "독립서점"], stay: 40 },
  { id: "photo", label: "사진 명소", emoji: "📸", queries: ["포토스팟", "관광명소"], stay: 30 },
  { id: "workshop", label: "공방·체험", emoji: "🎨", queries: ["공방", "원데이클래스"], stay: 90 },
  { id: "play", label: "놀거리", emoji: "🎳", queries: ["가볼만한곳", "놀거리"], stay: 60 },
  { id: "bar", label: "술집", emoji: "🍷", queries: ["술집", "와인바"], stay: 90 },
];

export const addCategoryOf = (id: string) => ADD_CATEGORIES.find((c) => c.id === id);

/** 직접 검색해서 넣은 장소의 기본 머무는 시간 (장소 종류 기준) */
export function defaultStay(slot?: string) {
  return slot === "MEAL" ? 70 : slot === "CAFE" ? 50 : slot === "BAR" ? 90 : 60;
}

/** POST /api/places/nearby 요청 */
export interface NearbyRequest {
  /** 카테고리로 찾을 때 (ADD_CATEGORIES id) */
  category?: string;
  /** 직접 검색할 때 (장소 이름 등). category와 둘 중 하나 */
  query?: string;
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
