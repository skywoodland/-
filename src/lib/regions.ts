/**
 * 새 코스 만들기 → '어디로 가나요?' 추천 지역
 * 화면을 열 때마다 이 목록에서 몇 곳을 무작위로 골라 칩으로 보여 줘요. (직접 입력 칸은 항상 있음)
 */
export const REGION_POOL = [
  // 서울
  "성수동", "연남동", "망원동", "익선동", "을지로", "한남동", "이태원", "압구정 로데오", "가로수길", "서촌",
  "북촌", "삼청동", "잠실", "여의도", "홍대", "합정", "문래동", "용리단길", "성북동", "건대입구",
  // 경기·인천
  "수원 행궁동", "판교", "일산", "파주 헤이리", "가평", "양평", "인천 송도", "인천 차이나타운", "강화도", "광명",
  // 강원
  "강릉", "강릉 안목해변", "속초", "양양", "춘천", "평창",
  // 충청
  "대전", "공주", "단양", "태안", "청주",
  // 전라
  "전주 한옥마을", "여수", "순천", "광주 동명동", "목포", "담양",
  // 경상
  "경주", "경주 황리단길", "부산 해운대", "부산 광안리", "부산 전포동", "부산 영도", "대구 동성로", "통영", "남해", "포항", "안동",
  // 제주
  "제주 애월", "제주 성산", "제주 서귀포", "제주 협재",
];

/** 추천 지역의 대략적인 중심 좌표 [경도, 위도] — 두 지역 거리 확인·근처 지역 추천에 써요 */
export const REGION_COORDS: Record<string, [number, number]> = {
  성수동: [127.0557, 37.5446], 연남동: [126.9255, 37.5622], 망원동: [126.9045, 37.5563], 익선동: [126.9893, 37.5743],
  을지로: [126.9918, 37.5663], 한남동: [127.0017, 37.5346], 이태원: [126.9946, 37.5345], "압구정 로데오": [127.0397, 37.5273],
  가로수길: [127.0231, 37.5207], 서촌: [126.9706, 37.5794], 북촌: [126.9849, 37.5826], 삼청동: [126.9822, 37.5848],
  잠실: [127.1002, 37.5133], 여의도: [126.9246, 37.5219], 홍대: [126.9237, 37.5563], 합정: [126.9142, 37.5496],
  문래동: [126.8947, 37.5172], 용리단길: [126.9727, 37.5308], 성북동: [126.9977, 37.5927], 건대입구: [127.0702, 37.5404],
  "수원 행궁동": [127.0136, 37.2826], 판교: [127.1112, 37.3948], 일산: [126.7700, 37.6584], "파주 헤이리": [126.6976, 37.7887],
  가평: [127.5101, 37.8315], 양평: [127.4874, 37.4917], "인천 송도": [126.6563, 37.3925], "인천 차이나타운": [126.6178, 37.4757],
  강화도: [126.4878, 37.7468], 광명: [126.8644, 37.4786],
  강릉: [128.8761, 37.7519], "강릉 안목해변": [128.9473, 37.7719], 속초: [128.5918, 38.2070], 양양: [128.6190, 38.0754],
  춘천: [127.7298, 37.8813], 평창: [128.3903, 37.3705],
  대전: [127.3845, 36.3504], 공주: [127.1190, 36.4465], 단양: [128.3655, 36.9846], 태안: [126.2978, 36.7456], 청주: [127.4890, 36.6424],
  "전주 한옥마을": [127.1530, 35.8151], 여수: [127.6622, 34.7604], 순천: [127.4872, 34.9507], "광주 동명동": [126.9235, 35.1477],
  목포: [126.3922, 34.8118], 담양: [126.9881, 35.3211],
  경주: [129.2247, 35.8562], "경주 황리단길": [129.2098, 35.8383], "부산 해운대": [129.1604, 35.1587], "부산 광안리": [129.1186, 35.1532],
  "부산 전포동": [129.0645, 35.1556], "부산 영도": [129.0656, 35.0910], "대구 동성로": [128.5961, 35.8693], 통영: [128.4332, 34.8544],
  남해: [127.8924, 34.8377], 포항: [129.3435, 36.0190], 안동: [128.7294, 36.5684],
  "제주 애월": [126.3214, 33.4630], "제주 성산": [126.9309, 33.4588], "제주 서귀포": [126.5601, 33.2541], "제주 협재": [126.2397, 33.3940],
};

/** 한 코스로 묶을 수 있는 두 지역 사이 최대 거리(km) — 넘으면 고를 수 없어요 */
export const MAX_REGION_GAP_KM = 30;
/** 이보다 멀면 고를 수는 있지만 이동이 길다고 알려요 */
export const WARN_REGION_GAP_KM = 10;

/** 두 좌표 사이 직선거리(km) */
export function kmBetween(a: { x: number; y: number }, b: { x: number; y: number }) {
  const R = 6371;
  const dLat = ((b.y - a.y) * Math.PI) / 180;
  const dLng = ((b.x - a.x) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.y * Math.PI) / 180) * Math.cos((b.y * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** 추천 지역 이름 → 좌표 (목록에 없으면 undefined) */
export function regionCoord(name: string): { x: number; y: number } | undefined {
  const c = REGION_COORDS[name.trim()];
  return c ? { x: c[0], y: c[1] } : undefined;
}

/**
 * 카카오 검색 결과 이름을 지역 이름으로 다듬어요.
 * "성수역 2호선" → "성수역", "서울숲역 수인분당선" → "서울숲역", "뚝섬역 2호선 8번출구" → "뚝섬역"
 */
export function cleanRegionName(name: string) {
  const v = name.trim().replace(/\s+/g, " ");
  const m = v.match(/^(.+?역)(?:\s+\S*(?:호선|선|출구|번출구|환승센터))+$/);
  return m ? m[1] : v;
}

export function pickRegions(n: number) {
  const pool = [...REGION_POOL];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}

/** "부산 해운대" → "해운대", "성수동" → "성수" 처럼 제목에 넣기 좋은 짧은 이름 */
export function shortRegion(region: string) {
  const last = region.trim().split(/\s+/).pop() ?? region;
  return last.length > 2 && /동$/.test(last) ? last.slice(0, -1) : last;
}

/** 예시 제목을 고를 때 맞춰 볼 조건 (요일·시간대·함께하는 사람) */
export interface TitleContext {
  /** 월~일 */
  day?: string;
  /** 자정부터 분 */
  startMin?: number;
  endMin?: number;
  /** 프로필의 함께하는 사람 (solo·couple·friends·family·pet·etc) */
  companion?: string;
}

const isWeekend = (d?: string) => d === "토" || d === "일";
const span = (c: TitleContext) => (c.endMin ?? 1440) - (c.startMin ?? 0);

/** when이 없으면 언제나 어울리는 제목이에요 */
const TITLE_TEMPLATES: { make: (r: string) => string; when?: (c: TitleContext) => boolean }[] = [
  { make: (r) => `${r} 감성 카페 투어` },
  { make: (r) => `${r} 사진 맛집 투어` },
  { make: (r) => `${r} 골목 구경 코스` },
  { make: (r) => `${r}에서 보내는 느긋한 하루`, when: (c) => span(c) >= 360 },
  { make: (r) => `주말에 떠나는 ${r} 나들이`, when: (c) => isWeekend(c.day) },
  { make: (r) => `퇴근 후 ${r} 저녁 코스`, when: (c) => !!c.day && !isWeekend(c.day) && (c.startMin ?? 0) >= 17 * 60 },
  { make: (r) => `평일 낮 ${r} 여유 코스`, when: (c) => !!c.day && !isWeekend(c.day) && (c.endMin ?? 1440) <= 18 * 60 },
  { make: (r) => `${r} 브런치 코스`, when: (c) => (c.startMin ?? 0) < 12 * 60 && (c.endMin ?? 1440) <= 15 * 60 },
  { make: (r) => `${r} 저녁 산책 코스`, when: (c) => (c.startMin ?? 0) >= 16 * 60 },
  { make: (r) => `${r} 데이트 코스`, when: (c) => c.companion === "couple" },
  { make: (r) => `100일 기념 ${r} 데이트`, when: (c) => c.companion === "couple" },
  { make: (r) => `가족과 함께하는 ${r} 나들이`, when: (c) => c.companion === "family" },
  { make: (r) => `친구들이랑 ${r} 맛집 탐방`, when: (c) => c.companion === "friends" },
  { make: (r) => `혼자 걷는 ${r} 산책`, when: (c) => c.companion === "solo" },
  { make: (r) => `나만의 ${r} 힐링 코스`, when: (c) => c.companion === "solo" },
  { make: (r) => `반려동물이랑 ${r} 산책`, when: (c) => c.companion === "pet" },
];

export const TITLE_TEMPLATE_COUNT = TITLE_TEMPLATES.length;

/**
 * 지역 이름을 넣은 코스 제목 예시. 요일·시간대·함께하는 사람과 어울리는 틀만 골라요.
 * seed로 틀을 고르기 때문에 지역을 직접 입력하는 동안에는 틀은 그대로 두고 지역 이름만 바뀌어요.
 */
export function exampleTitle(region: string, seed: number, ctx: TitleContext = {}) {
  const r = shortRegion(region);
  if (!r) return isWeekend(ctx.day) ? "주말 나들이 코스" : "하루 나들이 코스";
  const list = TITLE_TEMPLATES.filter((t) => !t.when || t.when(ctx));
  const t = list[Math.abs(seed) % list.length].make(r);
  return t.length <= 30 ? t : `${r} 하루 코스`.slice(0, 30);
}
