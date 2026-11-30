import type {
  CommunityCourse,
  Comment,
  MyCourse,
  Place,
  PhotoTag,
  Region,
  TasteCard,
  TasteProfile,
} from "./types";

/* ------------------------------------------------------------------ */
/*  1단계 목업 데이터. 실제 API/DB 연결 전까지 화면 동작 확인용입니다.     */
/*  장소명은 모두 가상의 이름입니다.                                     */
/* ------------------------------------------------------------------ */

const MENU_POS = [
  { x: 28, y: 64 },
  { x: 66, y: 38 },
];
const SPOT_POS = [
  { x: 76, y: 74 },
  { x: 20, y: 28 },
];

type T = [string, string];

function place(
  id: string,
  name: string,
  category: string,
  emoji: string,
  hue: number,
  summary: [string, string, string],
  menu: T[] = [],
  spot: T[] = [],
): Place {
  const toTags = (list: T[], pos: typeof MENU_POS): PhotoTag[] =>
    list.map(([label, detail], i) => ({ ...pos[i % pos.length], label, detail }));
  return {
    id,
    name,
    category,
    emoji,
    hue,
    summary,
    menuTags: toTags(menu, MENU_POS),
    spotTags: toTags(spot, SPOT_POS),
  };
}

/** 슬롯 0: 카페·브런치 / 1: 식사 / 2: 산책·체험 / 3: 저녁·한잔 */
export const SLOT_NAMES = ["카페·브런치", "식사", "산책·체험", "저녁·한잔"];
export const SLOT_DURATION = [60, 70, 90, 90];

export const PLACE_POOL: Record<Region, Place[][]> = {
  성수동: [
    [
      place("ss-c1", "빵공장 성수", "베이커리 카페", "🥐", 32,
        ["오래된 공장을 개조한 넓은 베이커리 카페예요", "소금빵과 앙버터가 시그니처라 오전에 가야 여유로워요", "층고가 높아서 어떤 각도로 찍어도 사진이 잘 나와요"],
        [["소금빵", "3,800원 · 11시 전에 품절되는 날이 많아요"], ["아인슈페너", "6,500원 · 크림이 진해요"]],
        [["2층 창가 자리", "오전 햇살이 가장 예쁜 자리예요"]]),
      place("ss-c2", "오후세시 커피", "스페셜티 카페", "☕", 24,
        ["원두를 직접 볶는 작은 로스터리 카페예요", "산미 있는 핸드드립을 좋아한다면 꼭 들러보세요", "좌석이 12석뿐이라 주말엔 웨이팅이 있어요"],
        [["오늘의 핸드드립", "6,000원 · 원두는 매주 바뀌어요"]],
        [["바 테이블", "바리스타와 대화하기 좋은 자리"]]),
      place("ss-c3", "모노하우스", "티 하우스", "🫖", 150,
        ["조용한 골목 2층에 있는 차 전문 공간이에요", "계절마다 바뀌는 블렌딩 티 코스가 인기예요", "대화 소리가 작아서 차분하게 쉬기 좋아요"],
        [["계절 블렌딩 티", "8,000원 · 리필 1회 가능"]],
        [["다다미 좌석", "신발 벗고 앉는 자리예요"]]),
      place("ss-c4", "서울숲 브런치클럽", "브런치", "🍳", 45,
        ["서울숲 정문에서 걸어서 3분 거리 브런치 식당이에요", "에그베네딕트와 리코타 팬케이크가 대표 메뉴예요", "테라스 좌석은 반려견 동반이 가능해요"],
        [["에그베네딕트", "16,000원"], ["리코타 팬케이크", "15,000원"]],
        [["테라스", "반려견 동반 가능"]]),
      place("ss-c5", "레드브릭 로스터스", "대형 카페", "🧱", 8,
        ["붉은 벽돌 창고를 그대로 살린 대형 카페예요", "좌석이 많아서 단체로 가도 자리 걱정이 없어요", "디저트 종류가 많아 고르는 재미가 있어요"],
        [["바스크 치즈케이크", "7,500원"]],
        [["벽돌 아치 앞", "인생샷 명당"]]),
    ],
    [
      place("ss-l1", "성수 솥밥집", "한식", "🍚", 38,
        ["주문하면 바로 지어주는 1인 솥밥 전문점이에요", "전복 솥밥과 장어 솥밥이 가장 많이 나가요", "점심 피크(12시~1시)는 20분 정도 기다려요"],
        [["전복 솥밥", "18,000원"], ["장어 솥밥", "21,000원"]],
        [["카운터석", "혼밥하기 편해요"]]),
      place("ss-l2", "뚝도 파스타", "양식", "🍝", 12,
        ["생면을 직접 뽑는 작은 파스타집이에요", "트러플 크림 뇨끼는 꼭 시켜보세요", "데이트 코스로 후기가 많은 곳이에요"],
        [["트러플 뇨끼", "19,000원"], ["봉골레", "17,000원"]],
        [["창가 2인석", "예약 시 요청 가능"]]),
      place("ss-l3", "연무장 칼국수", "한식", "🍜", 40,
        ["40년 된 동네 칼국수집이에요", "바지락 칼국수와 겉절이 조합이 최고예요", "가격이 착하고 회전이 빨라요"],
        [["바지락 칼국수", "9,000원"]],
        []),
      place("ss-l4", "고기굽는 마당", "고깃집", "🥩", 0,
        ["직원이 직접 구워주는 숙성 삼겹살집이에요", "야외 마당 좌석이 있어 분위기가 좋아요", "점심엔 김치찌개 정식도 팔아요"],
        [["숙성 삼겹살", "17,000원(150g)"]],
        [["마당 평상", "날씨 좋은 날 추천"]]),
      place("ss-l5", "성수 타코스탠드", "멕시칸", "🌮", 28,
        ["서서 먹는 스탠드형 타코 가게예요", "비리아 타코와 라임 하이볼이 인기예요", "가볍게 먹고 다음 장소로 이동하기 좋아요"],
        [["비리아 타코", "3개 14,000원"]],
        [["네온 사인 벽", "밤에 특히 예뻐요"]]),
    ],
    [
      place("ss-a1", "서울숲 산책", "공원", "🌳", 110,
        ["성수동 코스의 쉼표가 되는 큰 공원이에요", "은행나무길과 꽃사슴 방사장이 대표 포인트예요", "천천히 한 바퀴 도는 데 1시간 정도 걸려요"],
        [],
        [["은행나무길", "11월 초가 절정이에요"], ["꽃사슴 방사장", "먹이 주기는 금지예요"]]),
      place("ss-a2", "연무장길 팝업 거리", "쇼핑", "🛍️", 300,
        ["매주 새로운 브랜드 팝업이 열리는 거리예요", "무료 체험이나 굿즈 증정 행사가 자주 있어요", "주말 오후엔 사람이 많아서 평일을 추천해요"],
        [],
        [["팝업 입구 포토존", "브랜드마다 바뀌어요"]]),
      place("ss-a3", "성수 아트스페이스", "전시", "🖼️", 260,
        ["창고형 공간에서 현대미술 전시를 여는 갤러리예요", "회차마다 체험형 전시가 많아 지루하지 않아요", "관람은 1시간 정도면 충분해요"],
        [],
        [["미디어룸", "사진 촬영 가능 구역"]]),
      place("ss-a4", "향기공방 담", "공방 체험", "🧴", 200,
        ["나만의 향수를 만들어 가는 원데이 클래스예요", "조향사가 취향을 물어보고 향을 같이 골라줘요", "2인 이상은 예약 필수예요"],
        [["향수 만들기 50ml", "45,000원"]],
        [["시향 테이블", "20가지 향을 맡아볼 수 있어요"]]),
      place("ss-a5", "필름사진관 성수", "사진관", "📸", 220,
        ["흑백 필름 느낌으로 찍어주는 셀프 사진관이에요", "커플·친구 사진 남기기에 딱 좋아요", "소품이 많아서 콘셉트 잡기가 쉬워요"],
        [["흑백 2컷", "12,000원"]],
        [["거울 부스", "전신샷 가능"]]),
    ],
    [
      place("ss-e1", "연무장 와인바", "와인바", "🍷", 340,
        ["내추럴 와인을 잔으로 파는 아늑한 바예요", "치즈 플래터와 감바스가 와인과 잘 어울려요", "조명이 은은해서 대화하기 좋아요"],
        [["내추럴 와인 1잔", "13,000원부터"], ["감바스", "18,000원"]],
        [["바 좌석", "소믈리에 추천을 받기 좋아요"]]),
      place("ss-e2", "이자카야 등대", "이자카야", "🏮", 18,
        ["골목 안쪽에 숨어 있는 작은 이자카야예요", "하이볼과 꼬치 모둠이 대표 메뉴예요", "자리가 좁아서 2~3명이 가기 딱 좋아요"],
        [["꼬치 모둠", "22,000원"], ["유자 하이볼", "9,000원"]],
        []),
      place("ss-e3", "루프탑 하늘정원", "루프탑 바", "🌃", 230,
        ["성수동 야경이 한눈에 보이는 루프탑이에요", "해 질 무렵 6시쯤 가면 노을까지 볼 수 있어요", "겨울엔 담요와 난로를 빌려줘요"],
        [["시그니처 칵테일", "16,000원"]],
        [["노을 자리", "서쪽 끝 테이블"]]),
      place("ss-e4", "뚝섬 브루어리", "수제맥주", "🍺", 42,
        ["직접 양조한 수제맥주를 파는 펍이에요", "4종 샘플러로 취향을 찾아보세요", "피시앤칩스가 맥주랑 잘 어울려요"],
        [["샘플러 4종", "15,000원"]],
        [["양조 탱크 앞", "공장 분위기 사진 명당"]]),
      place("ss-e5", "디저트룸 슈가", "디저트 카페", "🍰", 330,
        ["밤 11시까지 여는 디저트 카페예요", "술 대신 달달하게 마무리하고 싶을 때 좋아요", "생크림 케이크가 유명해요"],
        [["딸기 생크림 케이크", "8,500원"]],
        [["핑크 소파", "디저트 사진 찍기 좋아요"]]),
    ],
  ],
  경주: [
    [
      place("gj-c1", "한옥카페 소담", "한옥 카페", "🍵", 90,
        ["황리단길 한옥을 고친 조용한 카페예요", "쑥 라떼와 경주 찰보리빵 세트가 인기예요", "마루에 앉아 마당을 보며 쉴 수 있어요"],
        [["쑥 라떼", "6,500원"], ["찰보리빵 세트", "7,000원"]],
        [["대청마루", "한옥 프레임 사진 명당"]]),
      place("gj-c2", "황리단 베이커리", "베이커리", "🍞", 35,
        ["경주 쌀로 만든 빵을 파는 베이커리예요", "십원빵 모양 치즈빵이 기념품으로 좋아요", "아침 9시부터 열어서 이른 코스에 좋아요"],
        [["쌀 치즈빵", "4,000원"]],
        []),
      place("gj-c3", "브런치 별바라기", "브런치", "🍳", 50,
        ["첨성대가 보이는 2층 브런치 카페예요", "프렌치토스트와 수프 세트가 든든해요", "창가 자리는 오픈 시간에 맞춰 가야 앉을 수 있어요"],
        [["프렌치토스트", "14,000원"]],
        [["첨성대 뷰 창가", "오전 빛이 좋아요"]]),
      place("gj-c4", "보문호 카페 물결", "호수뷰 카페", "🌊", 195,
        ["보문호수 바로 앞 통창 카페예요", "벚꽃 시즌엔 창밖이 온통 분홍빛이에요", "주차장이 넓어서 차로 가기 편해요"],
        [["호수 에이드", "7,500원"]],
        [["통창 소파", "호수 정면 자리"]]),
      place("gj-c5", "교촌 찻집 다온", "전통 찻집", "🫖", 70,
        ["교촌마을 안 전통 찻집이에요", "대추차와 쌍화차가 진하고 맛있어요", "부모님과 함께 가기 좋다는 후기가 많아요"],
        [["대추차", "7,000원"]],
        [["온돌방", "따뜻하게 쉬어 가기 좋아요"]]),
    ],
    [
      place("gj-l1", "교동 쌈밥정식", "한식", "🥬", 100,
        ["쌈 채소가 무한 리필되는 정식집이에요", "불고기와 우렁된장이 함께 나와요", "부모님 모시고 가기 좋은 정갈한 상차림이에요"],
        [["쌈밥 정식", "16,000원"]],
        []),
      place("gj-l2", "보문 한우국밥", "국밥", "🍲", 20,
        ["경주 한우로 끓인 맑은 국밥집이에요", "아침 7시부터 열어요", "양이 넉넉해서 든든하게 시작하기 좋아요"],
        [["한우 국밥", "11,000원"]],
        []),
      place("gj-l3", "황리단 떡갈비", "한식", "🍖", 15,
        ["숯불에 굽는 수제 떡갈비 전문점이에요", "떡갈비 정식엔 경주 쌀밥이 함께 나와요", "웨이팅 앱으로 미리 줄 서기를 추천해요"],
        [["떡갈비 정식", "17,000원"]],
        [["한옥 마당석", "날씨 좋을 때만 열어요"]]),
      place("gj-l4", "두부랑", "순두부", "🥣", 55,
        ["직접 만든 두부로 순두부찌개를 끓여요", "맵기를 1~3단계로 고를 수 있어요", "아이와 함께 가기 좋은 순한 맛도 있어요"],
        [["순두부찌개", "10,000원"]],
        []),
      place("gj-l5", "한정식 월성", "한정식", "🍱", 25,
        ["경주 제철 재료로 차리는 코스 한정식이에요", "특별한 날 가족 모임으로 많이 찾아요", "룸이 있어서 조용하게 식사할 수 있어요"],
        [["월성 코스", "35,000원"]],
        [["개별 룸", "예약 시 요청"]]),
    ],
    [
      place("gj-a1", "대릉원 돌담길", "산책", "🌳", 115,
        ["신라 왕릉 사이로 난 돌담길 산책 코스예요", "목련 포토존은 봄에 줄을 설 만큼 인기예요", "평지라서 누구와 걸어도 편해요"],
        [],
        [["목련 포토존", "봄 시즌 대기 있어요"], ["돌담길", "오전이 한적해요"]]),
      place("gj-a2", "첨성대 꽃단지", "명소", "🌸", 320,
        ["첨성대 주변에 계절 꽃이 피는 꽃단지예요", "가을엔 핑크뮬리가 넓게 펼쳐져요", "해 질 무렵에 가면 사진이 정말 예뻐요"],
        [],
        [["핑크뮬리 언덕", "9~10월 추천"]]),
      place("gj-a3", "국립경주박물관", "박물관", "🏛️", 210,
        ["신라 천 년의 유물을 볼 수 있는 박물관이에요", "성덕대왕신종은 꼭 보고 가세요", "무료 관람이고 실내라 비 오는 날 좋아요"],
        [],
        [["신라역사관", "해설 프로그램 하루 4회"]]),
      place("gj-a4", "불국사", "사찰", "⛩️", 30,
        ["경주 대표 유네스코 세계유산이에요", "다보탑과 석가탑을 함께 볼 수 있어요", "오르막이 조금 있어서 편한 신발을 추천해요"],
        [],
        [["청운교·백운교", "대표 포토 스폿"]]),
      place("gj-a5", "경주 한복 체험", "체험", "👘", 280,
        ["황리단길에서 한복을 빌려 입는 체험이에요", "2시간 대여로 근처 명소를 돌기 좋아요", "헤어 장식도 무료로 해줘요"],
        [["2시간 대여", "15,000원"]],
        [["한옥 골목", "한복 사진 명당"]]),
    ],
    [
      place("gj-e1", "동궁과 월지 야경", "야경 명소", "🏯", 40,
        ["경주 야경의 상징 같은 곳이에요", "연못에 비친 전각이 해 진 뒤 가장 예뻐요", "밤 10시까지 입장할 수 있어요"],
        [],
        [["반영 포인트", "연못 남쪽 산책로"]]),
      place("gj-e2", "황리단 막걸리바", "막걸리바", "🍶", 60,
        ["경주 지역 막걸리를 골라 마시는 바예요", "육전과 막걸리 페어링을 추천해요", "한옥 좌석이라 분위기가 좋아요"],
        [["막걸리 3종 샘플러", "12,000원"], ["육전", "18,000원"]],
        []),
      place("gj-e3", "월정교 야경", "야경 명소", "🌉", 45,
        ["복원된 신라 다리에 불이 켜지는 야경 명소예요", "다리 위를 직접 걸어서 건널 수 있어요", "교촌마을과 이어져 산책 코스로 좋아요"],
        [],
        [["다리 정면 강변", "반영샷 명당"]]),
      place("gj-e4", "보문호 야경 산책", "산책", "🌙", 230,
        ["호숫가를 따라 조명이 켜지는 산책로예요", "숙소가 보문단지라면 저녁 산책으로 딱이에요", "한 바퀴 다 돌면 1시간 반 정도 걸려요"],
        [],
        [["물너울교", "조명 다리"]]),
      place("gj-e5", "한옥 루프탑 바 달빛", "루프탑 바", "🍸", 260,
        ["한옥 지붕이 내려다보이는 루프탑 바예요", "경주 법주를 넣은 칵테일이 시그니처예요", "자리가 적어서 7시 전에 가는 걸 추천해요"],
        [["법주 칵테일", "15,000원"]],
        [["기와 뷰 자리", "가장 바깥쪽 테이블"]]),
    ],
  ],
  부산: [
    [
      place("bs-c1", "해리단길 카페 파도소리", "카페", "☕", 200,
        ["해리단길 골목 끝에 있는 작은 카페예요", "바다소금 라떼가 시그니처예요", "LP를 틀어줘서 분위기가 좋아요"],
        [["바다소금 라떼", "6,500원"]],
        [["LP 선반 앞", "감성 사진 스폿"]]),
      place("bs-c2", "전포 베이커리", "베이커리", "🥐", 30,
        ["전포 카페거리에서 오래된 베이커리예요", "크루아상과 무화과 깜빠뉴가 인기예요", "포장해서 바다 앞에서 먹어도 좋아요"],
        [["크루아상", "4,500원"]],
        []),
      place("bs-c3", "흰여울 오션카페", "오션뷰 카페", "🌊", 190,
        ["흰여울문화마을 절벽 위 오션뷰 카페예요", "창밖으로 배들이 지나가는 게 보여요", "계단이 많아서 운동화를 추천해요"],
        [["유자 에이드", "7,000원"]],
        [["절벽 테라스", "바다 정면 뷰"]]),
      place("bs-c4", "광안리 브런치 모래알", "브런치", "🍳", 48,
        ["광안대교가 보이는 브런치 식당이에요", "오픈 샌드위치와 수프가 맛있어요", "창가 자리는 예약이 가능해요"],
        [["오픈 샌드위치", "15,000원"]],
        [["광안대교 뷰 창가", "예약 추천"]]),
      place("bs-c5", "기장 선셋 카페", "대형 카페", "🌅", 15,
        ["기장 해안도로에 있는 대형 오션뷰 카페예요", "해 질 녘 노을 맛집으로 유명해요", "반려동물 동반 구역이 따로 있어요"],
        [["선셋 에이드", "8,000원"]],
        [["노을 계단석", "오후 5시 추천"]]),
    ],
    [
      place("bs-l1", "할매 돼지국밥", "국밥", "🍲", 22,
        ["3대째 이어온 부산식 돼지국밥집이에요", "부추 넣고 새우젓으로 간하면 딱이에요", "24시간 영업이라 언제 가도 괜찮아요"],
        [["돼지국밥", "10,000원"], ["수육 백반", "13,000원"]],
        []),
      place("bs-l2", "해운대 밀면", "밀면", "🍜", 190,
        ["새콤달콤한 부산 밀면 전문점이에요", "물밀면 반, 비빔밀면 반으로 나눠 먹어 보세요", "만두를 꼭 같이 시키세요"],
        [["물밀면", "9,000원"], ["고기만두", "6,000원"]],
        []),
      place("bs-l3", "자갈치 회센터", "해산물", "🐟", 205,
        ["1층에서 고르고 2층에서 먹는 회센터예요", "제철 생선을 추천받아서 고르면 실패가 없어요", "매운탕까지 먹고 나오면 든든해요"],
        [["모둠회(중)", "50,000원"]],
        [["2층 창가", "항구 뷰"]]),
      place("bs-l4", "전포 수제버거", "버거", "🍔", 35,
        ["두툼한 패티로 유명한 수제버거집이에요", "베이컨 치즈버거가 가장 인기예요", "감자튀김 양이 많아서 나눠 먹기 좋아요"],
        [["베이컨 치즈버거", "13,500원"]],
        []),
      place("bs-l5", "남포 어묵골목", "분식", "🍢", 25,
        ["부산 어묵을 골라 먹는 시장 골목이에요", "씨앗호떡까지 이어서 먹는 코스가 국룰이에요", "서서 먹는 곳이라 가볍게 들르기 좋아요"],
        [["어묵 꼬치", "1,000원"], ["씨앗호떡", "2,000원"]],
        [["골목 입구 간판", "부산 감성 사진"]]),
    ],
    [
      place("bs-a1", "해변열차 스카이캡슐", "체험", "🚃", 170,
        ["해운대 해안선을 따라 달리는 캡슐 열차예요", "2인용 캡슐이라 커플에게 특히 인기예요", "주말은 최소 3일 전에 예약해야 해요"],
        [["2인 캡슐 편도", "35,000원"]],
        [["캡슐 안 창가", "바다 정면 사진"]]),
      place("bs-a2", "흰여울문화마을", "산책", "🏘️", 185,
        ["바다 절벽을 따라 이어진 하얀 골목 마을이에요", "골목마다 바다가 보이는 포토 스폿이 있어요", "주민이 사는 곳이라 조용히 걸어 주세요"],
        [],
        [["흰여울 터널", "바다 프레임 사진"], ["절영해안산책로", "노을이 예뻐요"]]),
      place("bs-a3", "감천문화마을", "명소", "🎨", 290,
        ["알록달록한 계단식 마을이에요", "어린왕자 조형물 앞은 늘 줄이 있어요", "스탬프 투어 지도를 사면 기념품을 줘요"],
        [["스탬프 지도", "2,000원"]],
        [["어린왕자 포토존", "대기 10분 정도"]]),
      place("bs-a4", "송도 해상케이블카", "체험", "🚡", 200,
        ["바다 위를 건너는 케이블카예요", "바닥이 투명한 크리스탈 캐빈이 인기예요", "해 질 녘에 타면 노을과 야경을 함께 봐요"],
        [["크리스탈 왕복", "24,000원"]],
        []),
      place("bs-a5", "해동용궁사", "사찰", "⛩️", 35,
        ["바닷가 바위 위에 지은 절이에요", "일출 명소로 새해에 특히 붐벼요", "계단이 많으니 편한 신발을 신어 주세요"],
        [],
        [["108 계단 위", "바다와 절을 함께 담는 자리"]]),
    ],
    [
      place("bs-e1", "광안리 야경 & 드론쇼", "야경 명소", "🎆", 250,
        ["광안대교 조명이 켜지는 광안리 해변이에요", "토요일 밤엔 드론쇼를 볼 수 있어요", "모래사장에 돗자리 펴고 보기 좋아요"],
        [],
        [["해변 중앙", "드론쇼 정면 자리"]]),
      place("bs-e2", "민락 포차거리", "포차", "🍻", 10,
        ["바다 앞에 포장마차가 줄지어 있는 거리예요", "조개구이와 소주 한잔이 정석이에요", "바닷바람이 차니 겉옷을 챙기세요"],
        [["조개구이", "35,000원"]],
        []),
      place("bs-e3", "더베이101 야경", "야경 명소", "🌃", 225,
        ["마린시티 고층 빌딩 야경이 보이는 곳이에요", "물에 비친 빌딩 불빛 사진이 유명해요", "피시앤칩스를 사서 야외에서 먹기 좋아요"],
        [["피시앤칩스", "16,000원"]],
        [["요트 선착장 앞", "반영샷 명당"]]),
      place("bs-e4", "해리단길 와인바", "와인바", "🍷", 345,
        ["해리단길 2층의 작은 와인바예요", "부산 해산물로 만든 안주가 와인과 잘 맞아요", "10시 이후엔 조명이 더 어두워져 분위기 있어요"],
        [["하우스 와인 1잔", "11,000원"]],
        []),
      place("bs-e5", "영도 야경 펍", "펍", "🍺", 40,
        ["부산항대교가 보이는 영도 펍이에요", "부산 로컬 수제맥주를 맛볼 수 있어요", "테라스는 담요를 빌려줘요"],
        [["로컬 맥주 3종", "18,000원"]],
        [["테라스", "부산항대교 야경"]]),
    ],
  ],
};

/* 목업 장소에도 지도용 좌표를 붙입니다. (지역 중심 근처의 가상 위치, 실제 가게 위치 아님) */
const REGION_CENTER: Record<Region, { x: number; y: number }> = {
  성수동: { x: 127.0557, y: 37.5447 },
  경주: { x: 129.2103, y: 35.838 },
  부산: { x: 129.1604, y: 35.1587 },
};
(Object.keys(PLACE_POOL) as Region[]).forEach((region) => {
  const c = REGION_CENTER[region];
  const spread = region === "성수동" ? 0.006 : 0.012;
  PLACE_POOL[region].forEach((slot, si) =>
    slot.forEach((p, pi) => {
      const angle = ((si * 5 + pi) * 137.5 * Math.PI) / 180; // 골고루 흩어지게
      const r = spread * (0.35 + ((si * 5 + pi) % 7) / 10);
      p.x = +(c.x + Math.cos(angle) * r * 1.25).toFixed(6);
      p.y = +(c.y + Math.sin(angle) * r).toFixed(6);
    }),
  );
});

export const REGIONS: Region[] = ["성수동", "경주", "부산"];
export const DAYS = ["월", "화", "수", "목", "금", "토", "일"];
export const TIME_SLOTS: { label: string; desc: string; start: number; slots: number[] }[] = [
  { label: "오전", desc: "10시~2시", start: 600, slots: [0, 1, 2] },
  { label: "오후", desc: "12시~6시", start: 720, slots: [1, 0, 2] },
  { label: "저녁", desc: "5시~10시", start: 1020, slots: [1, 2, 3] },
  { label: "하루 종일", desc: "10시~9시", start: 600, slots: [0, 1, 2, 3] },
];

export const TASTE_CARDS: TasteCard[] = [
  { id: "cafe", emoji: "☕", label: "감성 카페" },
  { id: "dessert", emoji: "🍰", label: "디저트 투어" },
  { id: "food", emoji: "🍜", label: "로컬 맛집" },
  { id: "walk", emoji: "🚶", label: "느긋한 산책" },
  { id: "art", emoji: "🖼️", label: "전시·문화" },
  { id: "photo", emoji: "📸", label: "사진 명소" },
  { id: "drink", emoji: "🍷", label: "분위기 좋은 술집" },
  { id: "shop", emoji: "🛍️", label: "소품·쇼핑" },
  { id: "quiet", emoji: "🌿", label: "조용한 곳" },
  { id: "active", emoji: "🧗", label: "체험·액티비티" },
  { id: "pet", emoji: "🐶", label: "반려견 동반" },
  { id: "parents", emoji: "👨‍👩‍👧", label: "부모님과 편하게" },
];

export const PROFILE_EMOJIS = ["🥰", "🧑‍🤝‍🧑", "🎧", "👨‍👩‍👧", "🐶", "🍻", "🌿", "📸", "🍰", "🚗", "🎨", "🏃"];

export const INITIAL_PROFILES: TasteProfile[] = [
  { id: "pf-1", emoji: "🥰", name: "연인이랑", tasteCardIds: ["cafe", "photo", "drink"] },
  { id: "pf-2", emoji: "🧑‍🤝‍🧑", name: "친구들이랑", tasteCardIds: ["food", "active", "drink"] },
  { id: "pf-3", emoji: "🎧", name: "혼자만의 시간", tasteCardIds: ["quiet", "art", "walk"] },
  { id: "pf-4", emoji: "👨‍👩‍👧", name: "부모님과", tasteCardIds: ["parents", "food", "walk"] },
];

const daysAgo = (d: number) => new Date(Date.now() - d * 86400000).toISOString();

export const COMMUNITY_COURSES: CommunityCourse[] = [
  {
    id: "c1", title: "성수 첫 데이트, 실패 없는 반나절", region: "성수동",
    summary: "빵 냄새로 시작해서 와인 한 잔으로 끝나는 무난하고 확실한 코스예요.",
    verified: true, likes: 1284, saves: 532, monthlyScore: 98, createdAt: daysAgo(6),
    author: { nickname: "성수토박이", tastePublic: true, profile: { emoji: "🥰", name: "연인이랑", tasteCardIds: ["cafe", "photo", "drink"] } },
    stops: [{ slot: 0, idx: 0, time: "11:00" }, { slot: 1, idx: 1, time: "12:30" }, { slot: 2, idx: 4, time: "14:10" }, { slot: 3, idx: 0, time: "18:00" }],
  },
  {
    id: "c2", title: "부모님 모시고 경주 효도 여행", region: "경주",
    summary: "많이 걷지 않고, 앉아서 쉬는 시간이 넉넉한 경주 코스예요.",
    verified: true, likes: 932, saves: 611, monthlyScore: 95, createdAt: daysAgo(12),
    author: { nickname: "효도하는딸", tastePublic: true, profile: { emoji: "👨‍👩‍👧", name: "부모님과", tasteCardIds: ["parents", "food", "quiet"] } },
    stops: [{ slot: 1, idx: 0, time: "11:30" }, { slot: 0, idx: 4, time: "13:00" }, { slot: 2, idx: 0, time: "14:30" }, { slot: 3, idx: 0, time: "18:30" }],
  },
  {
    id: "c3", title: "부산 바다만 보다 오는 하루", region: "부산",
    summary: "카페도, 열차도, 야경도 전부 바다가 보이는 곳으로만 골랐어요.",
    verified: false, likes: 761, saves: 288, monthlyScore: 88, createdAt: daysAgo(2),
    author: { nickname: "바다보러갈래", tastePublic: false },
    stops: [{ slot: 0, idx: 2, time: "10:30" }, { slot: 1, idx: 1, time: "12:30" }, { slot: 2, idx: 0, time: "14:30" }, { slot: 3, idx: 0, time: "19:00" }],
  },
  {
    id: "c4", title: "혼자 걷기 좋은 성수 조용한 골목", region: "성수동",
    summary: "사람 많은 곳은 피하고, 혼자여도 어색하지 않은 곳만 담았어요.",
    verified: true, likes: 455, saves: 302, monthlyScore: 81, createdAt: daysAgo(1),
    author: { nickname: "혼놀장인", tastePublic: true, profile: { emoji: "🎧", name: "혼자만의 시간", tasteCardIds: ["quiet", "art", "walk"] } },
    stops: [{ slot: 0, idx: 2, time: "13:00" }, { slot: 2, idx: 2, time: "14:30" }, { slot: 1, idx: 0, time: "16:20" }],
  },
  {
    id: "c5", title: "경주 한복 입고 인생샷 투어", region: "경주",
    summary: "한복 빌려 입고 사진 명당만 골라 도는 친구랑 코스예요.",
    verified: false, likes: 640, saves: 199, monthlyScore: 76, createdAt: daysAgo(3),
    author: { nickname: "사진찍는곰", tastePublic: true, profile: { emoji: "📸", name: "사진 동호회", tasteCardIds: ["photo", "active"] } },
    stops: [{ slot: 0, idx: 0, time: "10:00" }, { slot: 2, idx: 4, time: "11:00" }, { slot: 2, idx: 1, time: "13:00" }, { slot: 1, idx: 2, time: "14:30" }],
  },
  {
    id: "c6", title: "부산 로컬 먹방 코스 (국밥부터 조개구이까지)", region: "부산",
    summary: "배고픈 친구들끼리 부산 로컬 음식만 쭉 먹고 오는 코스예요.",
    verified: true, likes: 1102, saves: 467, monthlyScore: 92, createdAt: daysAgo(20),
    author: { nickname: "먹고또먹고", tastePublic: true, profile: { emoji: "🧑‍🤝‍🧑", name: "먹부림 친구들", tasteCardIds: ["food", "drink"] } },
    stops: [{ slot: 1, idx: 0, time: "11:00" }, { slot: 1, idx: 4, time: "13:30" }, { slot: 2, idx: 2, time: "15:00" }, { slot: 3, idx: 1, time: "19:00" }],
  },
  {
    id: "c7", title: "비 오는 날 성수 실내 코스", region: "성수동",
    summary: "우산 쓸 일 거의 없이 실내에서만 즐기는 성수 코스예요.",
    verified: false, likes: 318, saves: 154, monthlyScore: 70, createdAt: daysAgo(0.2),
    author: { nickname: "비오면성수", tastePublic: false },
    stops: [{ slot: 0, idx: 4, time: "12:00" }, { slot: 2, idx: 3, time: "13:30" }, { slot: 1, idx: 2, time: "15:30" }, { slot: 3, idx: 4, time: "17:00" }],
  },
  {
    id: "c8", title: "경주 야경 데이트, 해 지고 나서가 진짜", region: "경주",
    summary: "오후 늦게 출발해서 동궁과 월지 야경으로 마무리하는 코스예요.",
    verified: true, likes: 587, saves: 341, monthlyScore: 84, createdAt: daysAgo(4),
    author: { nickname: "경주는밤이좋아", tastePublic: true, profile: { emoji: "🥰", name: "우리 둘", tasteCardIds: ["photo", "drink"] } },
    stops: [{ slot: 0, idx: 0, time: "16:00" }, { slot: 1, idx: 2, time: "17:30" }, { slot: 3, idx: 0, time: "19:00" }, { slot: 3, idx: 1, time: "20:30" }],
  },
];

export const INITIAL_COMMENTS: Record<string, Comment[]> = {
  c1: [
    { id: "m1", nickname: "데이트고수", text: "지난 주말에 그대로 다녀왔는데 동선이 진짜 편했어요!", ago: "2일 전" },
    { id: "m2", nickname: "빵순이", text: "빵공장 소금빵은 11시 전에 가야 있어요 ㅠㅠ", ago: "3일 전" },
  ],
  c2: [{ id: "m3", nickname: "경주가좋아", text: "부모님이 쌈밥집 너무 좋아하셨어요. 감사합니다 🙏", ago: "1주 전" }],
  c3: [{ id: "m4", nickname: "해운대주민", text: "스카이캡슐은 꼭 미리 예약하세요!", ago: "1일 전" }],
};

/** 지역 풀에서 슬롯/인덱스를 받아 A안 + B~E 예비안 순서로 정렬 */
export function optionsFor(region: Region, slot: number, idx: number): Place[] {
  const pool = PLACE_POOL[region][slot];
  return [...pool.slice(idx), ...pool.slice(0, idx)];
}

export function placeOf(region: Region, slot: number, idx: number): Place {
  return PLACE_POOL[region][slot][idx];
}

export function timeToMin(t: string) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

function buildStops(region: Region, slots: number[], seed: number) {
  return slots.map((slot, i) => ({
    key: `${slot}-${i}-${seed}`,
    options: optionsFor(region, slot, (seed + i * 2) % 5),
    selected: 0,
    duration: SLOT_DURATION[slot],
  }));
}

export const INITIAL_MY_COURSES: MyCourse[] = [
  {
    id: "my-1", title: "100일 기념 성수 데이트", region: "성수동", day: "토", timeSlot: "하루 종일",
    startMin: 600, profileId: "pf-1", pinned: true, createdAt: daysAgo(3),
    stops: buildStops("성수동", [0, 1, 2, 3], 0),
  },
  {
    id: "my-2", title: "엄마 생신 경주 나들이", region: "경주", day: "일", timeSlot: "오전",
    startMin: 600, profileId: "pf-4", pinned: false, createdAt: daysAgo(8),
    stops: buildStops("경주", [0, 1, 2], 4),
  },
  {
    id: "my-3", title: "대학 동기들이랑 부산 1박 첫날", region: "부산", day: "금", timeSlot: "저녁",
    startMin: 1020, profileId: "pf-2", pinned: false, createdAt: daysAgo(15),
    stops: buildStops("부산", [1, 2, 3], 1),
  },
];

/** AI 생성 흉내: 입력값으로 목업 코스를 만들어 냅니다. */
export function mockGenerateCourse(input: {
  title: string;
  region: string;
  day: string;
  timeSlot: string;
  profileId?: string;
  mustVisit: string[];
}): MyCourse {
  const ts = TIME_SLOTS.find((t) => t.label === input.timeSlot) ?? TIME_SLOTS[3];
  const seed = Math.floor(Math.random() * 5);
  // 목업 풀은 성수동·경주·부산뿐이라, 그 외 지역은 성수동 풀로 대신합니다.
  const pool: Region = (REGIONS as string[]).includes(input.region) ? (input.region as Region) : "성수동";
  const stops: MyCourse["stops"] = buildStops(pool, ts.slots, seed);
  input.mustVisit.forEach((name, i) => {
    const custom: Place = {
      id: `must-${Date.now()}-${i}`,
      name,
      category: "필수 방문",
      emoji: "📍",
      hue: 220,
      summary: [
        "직접 추가한 필수 방문 장소예요",
        "앞뒤 장소를 이 곳 기준으로 가까운 동선으로 맞췄어요",
        "운영 시간은 방문 전에 한 번 더 확인해 주세요",
      ],
      menuTags: [],
      spotTags: [],
    };
    stops.splice(Math.min(1 + i, stops.length), 0, {
      key: custom.id, options: [custom], selected: 0, duration: 60, fixed: true,
    });
  });
  return {
    id: `my-${Date.now()}`,
    title: input.title || `${input.region} ${input.day}요일 코스`,
    region: input.region,
    day: input.day,
    timeSlot: ts.label,
    startMin: ts.start,
    profileId: input.profileId,
    pinned: false,
    isNew: true,
    createdAt: new Date().toISOString(),
    stops,
    source: "mock",
  };
}

/** 커뮤니티 코스를 내 코스로 담기 */
export function courseFromCommunity(c: CommunityCourse): MyCourse {
  return {
    id: `my-${Date.now()}`,
    title: c.title,
    region: c.region,
    day: "토",
    timeSlot: "하루 종일",
    startMin: timeToMin(c.stops[0].time),
    pinned: false,
    isNew: true,
    createdAt: new Date().toISOString(),
    stops: c.stops.map((s, i) => ({
      key: `${c.id}-${i}`,
      options: optionsFor(c.region, s.slot, s.idx),
      selected: 0,
      duration: SLOT_DURATION[s.slot],
    })),
  };
}

export const TAKEN_NICKNAMES = ["성수토박이", "효도하는딸", "혼놀장인", "관리자", "맘대로"];
