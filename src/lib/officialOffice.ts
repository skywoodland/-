/**
 * 운영팀이 직접 고른 직장인 점심 추천 글 ('맘대로 에디터', 2026-12-03)
 *
 * - 서울에서 회사가 많은 업무지구(광화문·종각, 시청·서소문, 을지로, 여의도, 강남역, 역삼·선릉, 성수, 공덕·마포, 서울역·남대문)를 중심으로 골랐어요.
 * - 여기 목록에 글을 더하거나 고치면, 서버가 카카오 로컬 API로 실제 가게를 찾아 직장인 점심 피드에 올려요
 *   (`src/lib/server/officialOffice.ts`, 피드를 열 때 응답 뒤에 확인). 내용이 같으면 다시 하지 않아요.
 * - 가게는 `q`로 지역 중심 근처를 정확도 순으로 찾고, 이름이 `match`(없으면 q, 띄어쓰기 무시)와 같거나 그 말로 시작하는 곳을 써요.
 *   못 찾았거나 식당·카페가 아니면 그 글은 올리지 않아요 (코스와 달리 다른 가게로 바꾸지 않아요 — 글 내용이 그 가게 이야기라서).
 * - 목록에서 빼면 피드에서 숨겨요 (나도 추천·댓글은 남아요).
 * - 가격은 자주 바뀌어서 메뉴 이름만 적어요. 사진은 카카오맵 대표 사진을 써요.
 */
import type { OfficeMenu, OfficeSituation } from "./office";

export interface OfficialLunchDef {
  /** 글 id = official-{slug}. 한 번 정하면 바꾸지 마세요 (나도 추천·댓글이 이 id에 붙어요) */
  slug: string;
  /** 업무지구 (글쓴이 줄: "맘대로 에디터 · 광화문·종각 점심") */
  area: string;
  /** 검색 중심 [경도, 위도] */
  center: [number, number];
  /** 검색 반경(m), 기본 1500 */
  radius?: number;
  /** 카카오 검색어 (여러 개면 앞에서부터) */
  q: string | string[];
  /** 가게 이름이 이 말과 같거나 이 말로 시작해야 해요 (띄어쓰기 무시). 없으면 검색어 */
  match?: string;
  /** 칩 키 1~5개 (src/lib/office.ts의 OFFICE_CHIPS) */
  tags: string[];
  title: string;
  /** 소개글 (300자) */
  body: string;
  menus?: OfficeMenu[];
  situations?: OfficeSituation[];
  hashtags?: string[];
}

export const OFFICIAL_LUNCH_AUTHOR = "맘대로 에디터";
export const OFFICIAL_LUNCH_PREFIX = "official-";

const GWANGHWAMUN: [number, number] = [126.9785, 37.5705];
const CITYHALL: [number, number] = [126.9745, 37.5640];
const EULJIRO: [number, number] = [126.9918, 37.5663];
const YEOUIDO: [number, number] = [126.9243, 37.5216];
const GANGNAM: [number, number] = [127.0276, 37.4990];
const SEOLLEUNG: [number, number] = [127.0440, 37.5030];
const SEONGSU: [number, number] = [127.0557, 37.5446];
const GONGDEOK: [number, number] = [126.9515, 37.5435];
const SEOULSTN: [number, number] = [126.9740, 37.5585];

export const OFFICIAL_LUNCH: OfficialLunchDef[] = [
  /* ------------------------------ 광화문·종각 ------------------------------ */
  {
    slug: "lunch-gwanghwamun-bugeoguk",
    area: "광화문·종각",
    center: GWANGHWAMUN,
    q: ["무교동북어국집", "북어국집 다동"],
    match: "무교동북어국집",
    tags: ["fast", "hangover", "solo"],
    title: "자리에 앉으면 바로 나오는 북어국 한 그릇",
    body: "메뉴가 사실상 북어국 하나라 주문할 필요도 없이 금방 나와요. 회식 다음 날 해장 점심으로 광화문 직장인들이 가장 먼저 떠올리는 곳이에요. 12시 정각엔 줄이 길지만 회전이 빨라 오래 기다리지 않아요.",
    menus: [{ name: "북어국" }],
    situations: ["quick", "solo"],
    hashtags: ["광화문점심", "해장", "북어국"],
  },
  {
    slug: "lunch-jonggak-cheongjinok",
    area: "광화문·종각",
    center: GWANGHWAMUN,
    q: ["청진옥 종로", "청진옥"],
    match: "청진옥",
    tags: ["hangover", "tasty", "solo"],
    title: "오래된 종로 해장국집에서 든든하게",
    body: "선지와 양이 넉넉하게 들어간 해장국 한 그릇이면 오후가 든든해요. 혼자 가도 부담 없는 분위기고, 종각역에서 가까워 점심시간이 짧은 날에도 다녀오기 좋아요.",
    menus: [{ name: "해장국" }],
    situations: ["solo", "quick"],
    hashtags: ["종각점심", "해장국", "노포"],
  },
  {
    slug: "lunch-gwanghwamun-mijin",
    area: "광화문·종각",
    center: GWANGHWAMUN,
    q: ["미진 광화문", "미진 메밀"],
    match: "미진",
    tags: ["fast", "tasty", "solo"],
    title: "가볍게 먹고 싶은 날엔 메밀 한 판",
    body: "냉메밀은 쯔유를 주전자째 주셔서 입맛대로 부어 먹어요. 무겁지 않아 오후 회의 전 점심으로 딱이고, 음식이 빨리 나와 혼밥하기도 편해요. 겨울엔 온메밀도 좋아요.",
    menus: [{ name: "냉메밀" }, { name: "온메밀" }],
    situations: ["quick", "solo"],
    hashtags: ["광화문점심", "메밀", "가벼운점심"],
  },
  {
    slug: "lunch-gwanghwamun-gukbap",
    area: "광화문·종각",
    center: GWANGHWAMUN,
    q: ["광화문국밥"],
    match: "광화문국밥",
    tags: ["tasty", "fast", "solo"],
    title: "맑은 돼지국밥이 생각날 때",
    body: "기름기를 걷어 낸 맑은 국물이라 점심에 먹어도 속이 편해요. 혼자 바 자리에 앉아 빠르게 먹고 나오기 좋고, 팀 점심으로 가도 메뉴 고민이 없어요.",
    menus: [{ name: "돼지국밥" }],
    situations: ["solo", "team"],
    hashtags: ["광화문점심", "국밥"],
  },

  /* ------------------------------ 시청·서소문 ------------------------------ */
  {
    slug: "lunch-seosomun-jinjuhoegwan",
    area: "시청·서소문",
    center: CITYHALL,
    q: ["진주회관 서소문", "진주회관"],
    match: "진주회관",
    tags: ["tasty", "fast", "early"],
    title: "시청 직장인의 여름은 여기 콩국수부터",
    body: "진하고 걸쭉한 콩국수로 유명해서 여름엔 12시 전에 줄이 생겨요. 콩국수 철이 아닐 때는 김치볶음밥도 많이 찾아요. 메뉴가 단출해 빨리 나와요.",
    menus: [{ name: "콩국수" }, { name: "김치볶음밥" }],
    situations: ["quick", "solo"],
    hashtags: ["시청점심", "콩국수", "서소문"],
  },
  {
    slug: "lunch-dadong-nampo",
    area: "시청·서소문",
    center: CITYHALL,
    q: ["남포면옥"],
    match: "남포면옥",
    tags: ["tasty", "group", "quiet"],
    title: "손님 모시고 가기 좋은 평양냉면·어복쟁반",
    body: "다동 골목 안쪽이라 생각보다 조용해요. 냉면 한 그릇으로 가볍게 먹어도 좋고, 여럿이라면 어복쟁반을 가운데 두고 나눠 먹기 좋아 손님 접대 점심으로 자주 가요.",
    menus: [{ name: "평양냉면" }, { name: "어복쟁반" }],
    situations: ["guest", "team"],
    hashtags: ["시청점심", "평양냉면", "접대점심"],
  },

  /* ------------------------------ 을지로 ------------------------------ */
  {
    slug: "lunch-euljiro-woolaeok",
    area: "을지로",
    center: EULJIRO,
    q: ["우래옥"],
    match: "우래옥",
    tags: ["tasty", "group", "early"],
    title: "기분 내고 싶은 날의 냉면과 불고기",
    body: "평양냉면과 불고기로 오래 사랑받은 곳이에요. 점심 피크에는 대기가 생기니 조금 일찍 출발하는 걸 추천해요. 쉬는 날이 따로 있어 가기 전에 영업일을 확인해 주세요.",
    menus: [{ name: "평양냉면" }, { name: "불고기" }],
    situations: ["treat", "guest"],
    hashtags: ["을지로점심", "평양냉면", "노포"],
  },
  {
    slug: "lunch-euljiro-dongwonjip",
    area: "을지로",
    center: EULJIRO,
    q: ["동원집 을지로", "동원집"],
    match: "동원집",
    tags: ["hangover", "value", "solo"],
    title: "을지로 골목의 감자국 한 그릇",
    body: "돼지 등뼈가 들어간 감자국이 대표 메뉴예요. 혼자서도 편하게 먹을 수 있는 분위기고, 을지로3가역에서 가까워 점심시간 안에 넉넉히 다녀올 수 있어요.",
    menus: [{ name: "감자국" }, { name: "순대국" }],
    situations: ["solo", "quick"],
    hashtags: ["을지로점심", "감자국", "해장"],
  },
  {
    slug: "lunch-euljiro-ogu",
    area: "을지로",
    center: EULJIRO,
    q: ["오구반점"],
    match: "오구반점",
    tags: ["tasty", "value", "group"],
    title: "군만두 하나는 꼭 시키는 중국집",
    body: "오래된 동네 중국집 분위기 그대로예요. 짜장면 한 그릇에 군만두를 곁들이는 게 정석이고, 팀원들과 우르르 가서 나눠 먹기 좋아요.",
    menus: [{ name: "군만두" }, { name: "짜장면" }],
    situations: ["team", "quick"],
    hashtags: ["을지로점심", "중식", "군만두"],
  },
  {
    slug: "lunch-euljiro-coffeehanyakbang",
    area: "을지로",
    center: EULJIRO,
    q: ["커피한약방"],
    match: "커피한약방",
    tags: ["coffee", "dessert", "quiet"],
    title: "점심 뒤 골목 안쪽 커피 한 잔",
    body: "을지로 좁은 골목 끝에 숨어 있는 카페예요. 오래된 가구와 조명이 있는 공간에서 핸드드립 한 잔 하면 오후 시작이 조금 느긋해져요. 자리가 많지 않아 2~3명이 가기 좋아요.",
    situations: ["after"],
    hashtags: ["을지로카페", "핸드드립"],
  },

  /* ------------------------------ 여의도 ------------------------------ */
  {
    slug: "lunch-yeouido-jinjujip",
    area: "여의도",
    center: YEOUIDO,
    q: ["진주집 여의도", "진주집"],
    match: "진주집",
    tags: ["fast", "generous", "early"],
    title: "여의도 점심 줄 서기의 원조, 닭칼국수",
    body: "여의도 직장인이라면 한 번은 줄 서 봤을 곳이에요. 닭칼국수와 콩국수가 대표 메뉴이고, 줄은 길어도 회전이 빨라요. 11시 40분 전에 도착하면 훨씬 수월해요.",
    menus: [{ name: "닭칼국수" }, { name: "콩국수" }],
    situations: ["quick", "solo"],
    hashtags: ["여의도점심", "칼국수"],
  },
  {
    slug: "lunch-yeouido-jeongin",
    area: "여의도",
    center: YEOUIDO,
    q: ["정인면옥"],
    match: "정인면옥",
    tags: ["tasty", "quiet", "group"],
    title: "슴슴한 평양냉면이 당기는 날",
    body: "깔끔한 평양냉면으로 여의도에서 손꼽히는 곳이에요. 만두나 수육을 함께 시키면 팀 점심이나 손님과의 식사로도 손색없어요.",
    menus: [{ name: "평양냉면" }, { name: "만두" }],
    situations: ["guest", "team"],
    hashtags: ["여의도점심", "평양냉면"],
  },
  {
    slug: "lunch-yeouido-hamok",
    area: "여의도",
    center: YEOUIDO,
    q: ["화목순대국"],
    match: "화목순대국",
    tags: ["generous", "hangover", "early"],
    title: "건더기 가득한 순대국으로 든든하게",
    body: "순대와 고기가 넉넉하게 들어가 한 그릇이면 저녁까지 든든해요. 인기가 많아 점심 피크엔 줄이 생기니 조금 일찍 나서는 걸 추천해요.",
    menus: [{ name: "순대국" }],
    situations: ["solo", "quick"],
    hashtags: ["여의도점심", "순대국", "해장"],
  },
  {
    slug: "lunch-yeouido-hadongkwan",
    area: "여의도",
    center: YEOUIDO,
    q: ["하동관 여의도"],
    match: "하동관",
    tags: ["fast", "tasty", "solo"],
    title: "맑은 곰탕 한 그릇, 빠르게",
    body: "맑고 담백한 곰탕이라 호불호가 거의 없어요. 앉자마자 나오다시피 해서 점심시간이 빠듯한 날에 좋고, 깍두기 국물을 곁들여 먹는 단골이 많아요.",
    menus: [{ name: "곰탕" }],
    situations: ["quick", "solo"],
    hashtags: ["여의도점심", "곰탕"],
  },

  /* ------------------------------ 강남역 ------------------------------ */
  {
    slug: "lunch-gangnam-gyoja",
    area: "강남역",
    center: GANGNAM,
    q: ["강남교자"],
    match: "강남교자",
    tags: ["fast", "solo", "tasty"],
    title: "칼국수와 만두로 빠르게 끝내는 점심",
    body: "진한 닭 육수 칼국수에 만두 한 접시면 충분해요. 김치가 맛있다는 이야기를 많이 들어요. 메뉴가 단순해서 혼자 가도, 바쁜 날에도 부담 없어요.",
    menus: [{ name: "칼국수" }, { name: "만두" }],
    situations: ["quick", "solo"],
    hashtags: ["강남역점심", "칼국수", "신논현"],
  },
  {
    slug: "lunch-gangnam-ttamttam",
    area: "강남역",
    center: GANGNAM,
    q: ["땀땀 강남", "땀땀"],
    match: "땀땀",
    tags: ["tasty", "early", "variety"],
    title: "강남역에서 쌀국수가 당길 때",
    body: "곱창쌀국수로 유명한 베트남 음식점이에요. 점심엔 대기가 생기는 편이라 일찍 가거나 조금 늦게 가는 게 좋아요. 동료와 여러 메뉴를 나눠 먹기 좋아요.",
    menus: [{ name: "곱창쌀국수" }],
    situations: ["team", "treat"],
    hashtags: ["강남역점심", "쌀국수", "아시안"],
  },
  {
    slug: "lunch-gangnam-albert",
    area: "강남역",
    center: GANGNAM,
    q: ["카페 알베르 강남", "알베르"],
    match: "알베르",
    tags: ["spacious", "meeting", "work"],
    title: "자리가 넉넉한 강남역 대형 카페",
    body: "여러 층으로 된 큰 카페라 점심 뒤 팀원들과 한꺼번에 가도 자리 잡기 수월해요. 외부 미팅 장소로도 자주 쓰여요.",
    situations: ["after", "guest"],
    hashtags: ["강남역카페", "미팅장소"],
  },

  /* ------------------------------ 역삼·선릉 ------------------------------ */
  {
    slug: "lunch-seolleung-nongmin",
    area: "역삼·선릉",
    center: SEOLLEUNG,
    q: ["농민백암순대 본점", "농민백암순대"],
    match: "농민백암순대",
    tags: ["tasty", "generous", "early"],
    title: "테헤란로 직장인 순대국 1순위",
    body: "부추를 듬뿍 올려 먹는 순대국으로 유명해요. 12시가 되면 금방 줄이 길어지니 11시 40분쯤 도착하는 걸 추천해요. 회전은 빠른 편이에요.",
    menus: [{ name: "순대국" }],
    situations: ["solo", "team"],
    hashtags: ["선릉점심", "역삼점심", "순대국"],
  },
  {
    slug: "lunch-seolleung-terarosa",
    area: "역삼·선릉",
    center: SEOLLEUNG,
    radius: 2000,
    q: ["테라로사 포스코센터", "테라로사 선릉"],
    match: "테라로사",
    tags: ["coffee", "spacious", "meeting"],
    title: "천장 높은 카페에서 점심 뒤 커피",
    body: "탁 트인 공간이라 점심 뒤 잠깐 머리 식히기 좋고, 커피 맛도 안정적이에요. 자리가 넓어 외부 손님과 가볍게 이야기 나누기에도 좋아요.",
    situations: ["after", "guest"],
    hashtags: ["선릉카페", "미팅장소"],
  },

  /* ------------------------------ 성수 ------------------------------ */
  {
    slug: "lunch-seongsu-gamjatang",
    area: "성수",
    center: SEONGSU,
    q: ["소문난성수감자탕"],
    match: "소문난성수감자탕",
    tags: ["generous", "group", "hangover"],
    title: "성수 팀 점심은 감자탕으로 든든하게",
    body: "고기가 푸짐한 감자탕으로 유명해요. 혼자라면 뼈해장국, 여럿이면 감자탕 하나 시켜 나눠 먹기 좋아요. 주말엔 줄이 길지만 평일 점심은 비교적 수월해요.",
    menus: [{ name: "감자탕" }, { name: "뼈해장국" }],
    situations: ["team"],
    hashtags: ["성수점심", "감자탕"],
  },
  {
    slug: "lunch-seongsu-daelim",
    area: "성수",
    center: SEONGSU,
    q: ["대림창고"],
    match: "대림창고",
    tags: ["spacious", "meeting", "dessert"],
    title: "창고를 고친 넓은 카페에서 숨 돌리기",
    body: "오래된 창고를 고친 공간이라 천장이 높고 자리가 넓어요. 전시처럼 꾸며진 곳이 많아 점심 뒤 잠깐 바람 쐬러 가기 좋아요.",
    situations: ["after", "guest"],
    hashtags: ["성수카페", "대형카페"],
  },
  {
    slug: "lunch-seongsu-onion",
    area: "성수",
    center: SEONGSU,
    q: ["어니언 성수"],
    match: "어니언",
    tags: ["dessert", "coffee", "spacious"],
    title: "빵이 맛있는 성수 카페",
    body: "오래된 공장 건물을 살린 카페로, 빵 종류가 많아요. 점심을 가볍게 빵과 커피로 대신하는 날에도 좋아요. 오후엔 붐비니 점심 직후가 비교적 한가해요.",
    situations: ["after"],
    hashtags: ["성수카페", "베이커리"],
  },

  /* ------------------------------ 공덕·마포 ------------------------------ */
  {
    slug: "lunch-mapo-mapook",
    area: "공덕·마포",
    center: GONGDEOK,
    radius: 2000,
    q: ["마포옥"],
    match: "마포옥",
    tags: ["tasty", "hangover", "quiet"],
    title: "진한 양지 설렁탕으로 차분한 점심",
    body: "오래된 설렁탕집으로, 양지를 넉넉히 넣은 국물이 진해요. 자리가 정돈된 편이라 상사나 손님과 함께 가기에도 무난해요.",
    menus: [{ name: "양지설렁탕" }],
    situations: ["guest", "solo"],
    hashtags: ["마포점심", "설렁탕"],
  },
  {
    slug: "lunch-mapo-yeokjeon",
    area: "공덕·마포",
    center: GONGDEOK,
    radius: 2000,
    q: ["역전회관"],
    match: "역전회관",
    tags: ["tasty", "group", "generous"],
    title: "바싹불고기로 기분 내는 팀 점심",
    body: "얇게 펴서 바싹 구운 불고기가 대표 메뉴예요. 여럿이 가서 나눠 먹기 좋고, 손님 접대나 팀 축하 자리에도 잘 어울려요.",
    menus: [{ name: "바싹불고기" }],
    situations: ["team", "guest", "treat"],
    hashtags: ["공덕점심", "마포점심", "불고기"],
  },
  {
    slug: "lunch-mapo-eulmildae",
    area: "공덕·마포",
    center: GONGDEOK,
    radius: 2000,
    q: ["을밀대 본점", "을밀대"],
    match: "을밀대",
    tags: ["tasty", "early", "fast"],
    title: "공덕에서 가까운 평양냉면 명가",
    body: "굵은 면과 시원한 육수로 유명한 평양냉면집이에요. 여름 점심엔 줄이 길어지니 일찍 출발하는 걸 추천해요. 녹두전을 곁들이면 여럿이 나눠 먹기 좋아요.",
    menus: [{ name: "물냉면" }, { name: "녹두전" }],
    situations: ["team", "treat"],
    hashtags: ["공덕점심", "평양냉면"],
  },

  /* ------------------------------ 서울역·남대문 ------------------------------ */
  {
    slug: "lunch-namdaemun-buwon",
    area: "서울역·남대문",
    center: SEOULSTN,
    q: ["부원면옥"],
    match: "부원면옥",
    tags: ["value", "fast", "solo"],
    title: "남대문시장 안 냉면과 빈대떡",
    body: "남대문시장 안쪽 2층에 있는 오래된 냉면집이에요. 시장 가격이라 부담이 적고, 냉면과 빈대떡을 함께 먹는 사람이 많아요. 혼자 가도 편해요.",
    menus: [{ name: "물냉면" }, { name: "빈대떡" }],
    situations: ["solo", "quick"],
    hashtags: ["서울역점심", "남대문", "냉면"],
  },
];

/** 글 id (official-…) → 정의 */
const BY_ID = new Map(OFFICIAL_LUNCH.map((d) => [`${OFFICIAL_LUNCH_PREFIX}${d.slug}`, d]));

export function officialLunchOf(postId: string): OfficialLunchDef | undefined {
  return BY_ID.get(postId);
}

/** 에디터 글 줄: "광화문·종각 점심 · 맘대로 운영팀이 직접 골랐어요" */
export function officialLunchLabel(d: OfficialLunchDef) {
  return `${d.area} 점심 · 맘대로 운영팀이 직접 골랐어요`;
}
