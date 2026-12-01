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

const TITLE_TEMPLATES = [
  (r: string) => `100일 기념 ${r} 데이트`,
  (r: string) => `주말에 떠나는 ${r} 나들이`,
  (r: string) => `${r} 감성 카페 투어`,
  (r: string) => `엄마랑 ${r} 하루 여행`,
  (r: string) => `친구들이랑 ${r} 맛집 탐방`,
  (r: string) => `혼자 걷는 ${r} 산책`,
  (r: string) => `${r}에서 보내는 느긋한 하루`,
  (r: string) => `퇴근 후 ${r} 저녁 코스`,
  (r: string) => `우리 강아지랑 ${r} 산책`,
  (r: string) => `${r} 사진 맛집 투어`,
];

export const TITLE_TEMPLATE_COUNT = TITLE_TEMPLATES.length;

/**
 * 지역 이름을 넣은 코스 제목 예시. seed로 문구 틀을 고르기 때문에
 * 지역을 직접 입력하는 동안에는 틀은 그대로 두고 지역 이름만 바뀌어요.
 */
export function exampleTitle(region: string, seed: number) {
  const r = shortRegion(region);
  if (!r) return "주말 나들이 코스";
  const t = TITLE_TEMPLATES[Math.abs(seed) % TITLE_TEMPLATES.length](r);
  return t.length <= 30 ? t : `${r} 하루 코스`.slice(0, 30);
}
