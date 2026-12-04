import type { AvatarKind, TasteDetail } from "./taste";
import type { MoveContext, MoveLeg, MoveMode, SlotType, TransitRoute } from "./itinerary";

export type Region = "성수동" | "경주" | "부산";

export interface PhotoTag {
  /** 사진 위 위치 (0~100 %) */
  x: number;
  y: number;
  label: string;
  detail: string;
}

export interface Place {
  id: string;
  name: string;
  category: string;
  emoji: string;
  /** 목업 사진 그라디언트 색상(hue) */
  hue: number;
  /** AI 3줄 요약 */
  summary: [string, string, string];
  /** 이 장소를 코스에 넣은 이유 (AI, 취향 기준 1~2문장). 예비안은 'OO 대신 갈 수 있는 근처 카페' 같은 기본 문구 */
  reason?: string;
  menuTags: PhotoTag[];
  spotTags: PhotoTag[];
  /** 2단계: 카카오 로컬 API에서 가져온 실제 장소 정보 */
  real?: boolean;
  /** 장소 역할 (식사·카페·놀거리) — 예비안을 같은 역할로 찾을 때 씀 */
  kind?: "food" | "cafe" | "play";
  address?: string;
  phone?: string;
  /** 경도(x), 위도(y) */
  x?: number;
  y?: number;
  /** 카카오맵 장소 상세 URL */
  url?: string;
  /** 네이버 지도 검색 URL (서버에서 실제 이름+주소로 만듦) */
  naverUrl?: string;
  /** AI 추천 방문 시간대 (예: "12:00-13:10") */
  bestTime?: string;
  /** Google Places에서 받은 영업시간 (없으면 정보 없음) */
  openingHours?: OpeningHours;
  /** Google 평점 (1~5)·리뷰 수 — 코스를 만들 때 평점 기준 검증에 써요 */
  googleRating?: number;
  googleReviews?: number;
  /** 코스 흐름용 장소 종류: MEAL 식당 · CAFE 카페 · ACTIVITY 놀거리 · BAR 술집 */
  slotType?: SlotType;
  /** AI가 잡은 총 체류 시간(분) — timeBreakdown이 이 시간 기준이에요 */
  stayMinutes?: number;
  /** 웨이팅·음식(음료) 대기 시간(분) */
  waitMinutes?: number;
  /** 예: "웨이팅·음식 대기 약 20분 + 식사 50분 + 여유 20분" */
  timeBreakdown?: string;
  /** 예비안이 왜 이 자리에 있는지 (바꾸기 월드컵 카드 위 작은 표시, 예: "1순위 한식", "새로운 맛 · 일식", "랜덤") */
  altTag?: string;
  /** 카드 아래 한 줄 소개 (예비안은 AI가 이름·분류만 보고 짧게) */
  blurb?: string;
}

export interface HoursPoint {
  /** 0=일요일 … 6=토요일 (Google Places 기준) */
  day: number;
  hour: number;
  minute: number;
}

export interface OpeningHours {
  /** close가 없으면 24시간 영업 */
  periods: { open: HoursPoint; close?: HoursPoint }[];
  /** 예: "월요일: 오전 11:00~오후 9:00" */
  weekdayText: string[];
}

export interface TasteCard {
  id: string;
  emoji: string;
  label: string;
}

export interface TasteProfile {
  id: string;
  emoji: string;
  name: string;
  /** 표시용 칩 id (새 프로필은 "with:couple" 같은 형식, 예전 프로필은 취향 카드 id). chipOf()로 이름을 얻어요 */
  tasteCardIds: string[];
  /** 4단계 흐름에서 고른 상세 취향 */
  taste: TasteDetail;
  /** 사진·AI 아바타 주소 (없으면 emoji) */
  avatarUrl?: string;
  avatarKind?: AvatarKind;
  /** AI 아바타의 한 줄 칭호·동물 이름 */
  avatarTitle?: string;
  avatarAnimal?: string;
  /** AI 아바타 생성 횟수를 세는 키 */
  avatarKey?: string;
}

/** 프로필 만들기·편집 때 서버로 보내는 값 */
export interface ProfileInput {
  name: string;
  emoji: string;
  taste: TasteDetail;
  avatar: { kind: AvatarKind; url?: string; title?: string; animal?: string };
  avatarKey: string;
}

/** 커뮤니티에 게시된 코스의 장소 (지역 풀의 슬롯/인덱스 참조) */
export interface StopRef {
  slot: number;
  idx: number;
  time: string;
}

export interface CommunityCourse {
  id: string;
  title: string;
  region: Region;
  summary: string;
  verified: boolean;
  likes: number;
  saves: number;
  monthlyScore: number;
  createdAt: string; // ISO
  author: {
    nickname: string;
    tastePublic: boolean;
    profile?: { emoji: string; name: string; tasteCardIds: string[] };
  };
  stops: StopRef[];
}

export interface Comment {
  id: string;
  nickname: string;
  text: string;
  ago: string;
}

/** 에디터에서 다루는 한 장소. options[0..4] = A~E 안 */
export interface EditorStop {
  key: string;
  options: Place[];
  selected: number;
  duration: number; // 분
  fixed?: boolean; // 필수 방문 장소
  /** 예비안 B~E를 아직 찾지 않음 (코스를 먼저 보여 주고 백그라운드에서 찾아요) */
  altsPending?: boolean;
  /** 코스를 만들 때 정한 이동 조건 (이동 수단·서울 여부·동반자 안전) — 장소를 바꾸면 이 기준으로 구간을 다시 계산 */
  travel?: MoveContext;
  /** 만들 때 계산한 다음 장소까지의 구간 (거리·예상 이동 시간·이동 팁) */
  moveToNext?: MoveLeg;
  /** 앞 장소에서 이동한 뒤 이 장소 전까지 비워 둔 시간(분) — 쉬어 가는 여유 시간 */
  gapBefore?: number;
  /** 다음 장소까지 찾아 둔 실제 대중교통 경로 (어느 장소 사이인지 함께 저장, route=null이면 경로 없음) */
  transit?: { fromId: string; toId: string; route: TransitRoute | null };
  /** 내 메모 (예약 시간·주문할 메뉴 등, 200자까지) */
  note?: string;
  /** 예상 비용 (1인, 원) */
  cost?: number;
  /** 다음 장소까지 직접 고른 이동 수단 (toId 장소로 갈 때만 적용. 순서가 바뀌면 자동 추천으로 돌아가요) */
  moveMode?: { mode: MoveMode; toId: string };
  /** 고정: [AI로 다시 짜기]를 해도 이 장소는 남겨요 (최대 3곳) */
  locked?: boolean;
  /** 이 자리에서 이미 보여 줬거나 월드컵에서 떨어진 장소 id — 새 후보를 찾을 때 다시 내놓지 않아요 (최대 SEEN_MAX) */
  seenIds?: string[];
}

/** 장소 하나에 기억해 둘 '이미 본 후보' 수 */
export const SEEN_MAX = 60;

/* ---------------- 게시 꾸미기 (Course.publishMeta) ---------------- */

/** 추천 대상 */
export const AUDIENCES = [
  { id: "solo", label: "혼자" },
  { id: "couple", label: "연인" },
  { id: "friends", label: "친구" },
  { id: "family", label: "가족" },
  { id: "parents", label: "부모님과" },
  { id: "kids", label: "아이와" },
  { id: "pet", label: "반려동물과" },
] as const;
export type AudienceId = (typeof AUDIENCES)[number]["id"];

/** 장소별 게시 내용 (인증 사진은 StopPhoto, 나머지는 여기) */
export interface PublishStopMeta {
  /** 이 장소 id일 때만 보여요 (게시 뒤 장소를 바꾸면 숨김) */
  placeId: string;
  /** 1~5 */
  rating?: number;
  /** 한줄평 (100자까지) */
  review?: string;
  /** 대표 사진 말고 더 올린 사진 (최대 4장, 순서대로) */
  photos?: string[];
}

export interface PublishMeta {
  /** 코스 소개글 (300자까지) */
  intro?: string;
  /** #없이 저장 (최대 8개, 15자까지) */
  hashtags?: string[];
  audience?: AudienceId[];
  /** 공개 항목 (없으면 시간표만 공개) */
  show?: { times: boolean; cost: boolean; memo: boolean };
  /** key = 장소 순서(0부터) */
  stops?: Record<string, PublishStopMeta>;
}

/** 전체 공개(커뮤니티 목록) / 링크가 있는 사람만 */
export type Visibility = "public" | "link";

/** POST /api/alternatives 요청: 예비안을 찾을 장소들 */
export interface AlternativesRequest {
  profileId?: string;
  day: string;
  /** 코스에 이미 들어간 장소 id (예비안에서 제외) */
  excludeIds: string[];
  stops: {
    key: string;
    /** 지금 A안 */
    place: Pick<Place, "id" | "name" | "category" | "kind" | "slotType" | "x" | "y">;
    /** 그 장소 머무는 시간 (자정부터 분) — 영업시간 확인용 */
    start: number;
    end: number;
  }[];
}

/** POST /api/alternatives 응답: stop key → 예비안(최대 4곳) */
export interface AlternativesResponse {
  alternatives: Record<string, Place[]>;
}

export interface MyCourse {
  id: string;
  title: string;
  /** 2단계부터 자유 입력 지역(한국) 허용 */
  region: string;
  day: string;
  timeSlot: string;
  startMin: number;
  profileId?: string;
  pinned: boolean;
  isNew?: boolean;
  createdAt: string;
  stops: EditorStop[];
  /** 코스 한 줄 소개 (AI 생성) */
  summary?: string;
  /** "ai" = 카카오+LLM 실제 생성, "mock" = 목업 */
  source?: "ai" | "mock";
  /** 생성 중 자동으로 바뀐 점 (휴무 교체 등) — 결과 화면 상단에 표시 */
  notices?: string[];
  /** 다녀와서 올린 인증 사진 (없으면 동선 지도 카드로 표시) */
  coverPhotoUrl?: string;
  /** 커뮤니티에 게시됨 */
  published?: boolean;
  /** 모든 장소 사진 인증 완료 (🏅) */
  verified?: boolean;
  showTasteCards?: boolean;
  /** 커뮤니티에서 담아 온 코스면 원본 id */
  remixedFromId?: string;
  /** 함께 보는 코스 (내가 주인이고 함께 보는 사람이 있거나, 공유 링크로 들어온 코스) */
  shared?: SharedInfo;
}

/** GET /api/places/search 결과 한 줄 (필수 방문 장소 자동완성) */
export interface PlaceSuggestion {
  id: string;
  name: string;
  /** 카테고리 마지막 단계, 예: "카페" */
  category: string;
  address: string;
  /** 고른 지역 중심에서의 거리(m). 전국 검색이면 없음 */
  distance?: number;
  /** 경도(x)·위도(y) — 필수 장소를 고른 그 장소로 정확히 넣으려고 함께 보내요 */
  x?: number;
  y?: number;
}

/** 필수 방문 장소: 목록에서 고른 곳이면 카카오 id·좌표가 있어요 (직접 입력한 이름만 있으면 서버가 검색) */
export interface MustPlace {
  name: string;
  id?: string;
  x?: number;
  y?: number;
}

/** POST /api/generate-course 요청 */
export interface GenerateCourseRequest {
  profileName: string;
  tasteCards: string[]; // 취향 카드 라벨 (예: "감성 카페")
  title: string;
  /** 화면에 보여 줄 지역 이름 (2곳이면 "성수동, 강남역") */
  region: string;
  /** 고른 지역 (최대 2곳). 서버는 지역마다 따로 장소를 찾아 섞어요 */
  regions?: string[];
  /** regions와 같은 순서의 중심 좌표 ([📍 내 위치]로 고른 지역처럼 좌표를 아는 곳). 없으면 서버가 이름으로 찾아요 */
  regionCoords?: ({ x: number; y: number } | null)[];
  day: string; // 월~일
  timeSlot: string; // "10:00~21:00" (예전 코스는 오전/오후/저녁/하루 종일)
  mustVisit: string[];
  /** mustVisit과 같은 순서의 고른 장소 (id·좌표가 있으면 이름으로 다시 찾지 않고 그 장소를 그대로 넣어요) */
  mustPlaces?: MustPlace[];
  profileId?: string;
  /** 주 이동 수단 (최대 2개). 비어 있으면 프로필의 이동 수단 */
  transportModes?: MoveMode[];
  /** 코스 구성 (식사·카페 횟수, 산책·취미 넣을지, 직접 입력 요청). 없으면 시간대로 자동 */
  mix?: CourseMix;
  /** 서버가 DB의 프로필에서 채워 넣는 상세 취향 (화면에서 보내는 값은 쓰지 않아요) */
  taste?: TasteDetail;
}

/**
 * 코스 구성 (2026-12-02, 새 코스 만들기 4번)
 * - meals·cafes: 넣을 횟수 (0이면 넣지 않아요)
 * - walk·hobby: 산책·취미 활동을 넣을지. 둘 다 꺼져 있으면 놀거리 없이 남는 시간은 여유 시간으로
 * - note: 직접 입력한 요청 (AI가 해석해서 검색어·코스에 반영)
 */
export interface CourseMix {
  meals: number;
  cafes: number;
  walk: boolean;
  hobby: boolean;
  note?: string;
}

export interface GenerateCourseResponse {
  course: MyCourse;
  source: "ai";
}

/** 실패 시 응답 (HTTP 4xx/5xx) */
export interface GenerateCourseError {
  error: string;
  code: string;
  /** true면 잠시 뒤 같은 요청을 다시 보내면 될 가능성이 높음 (AI 과부하) */
  retryable?: boolean;
}

/** 로그인한 회원 (GET /api/me) */
export interface Me {
  id: string;
  nickname: string | null;
  email: string | null;
  image: string | null;
  authProvider: "kakao" | "naver";
  freeFootprints: number;
  inviteCode: string;
  termsAgreed: boolean;
  marketingAgreed: boolean;
}

export interface FootprintEntry {
  id: string;
  amount: number;
  type: string;
  reason: string;
  expiresAt: string | null;
  createdAt: string;
}

export type AuthProviderId = "kakao" | "naver";

/** 사진 위 태그: + 메뉴(음식/카페) 또는 # 스팟(풍경/위치) */
export interface StoredTag {
  x: number;
  y: number;
  kind: "menu" | "spot";
  label: string;
}

export type BookingProvider = "yeogi" | "yanolja" | "naver";

/** 코스 인증 사진 (장소당 1장) */
export interface StopPhotoData {
  stopIndex: number;
  placeId: string;
  placeName: string;
  photoUrl: string;
  tags: StoredTag[];
  bookingProvider?: BookingProvider;
  bookingUrl?: string;
}

export interface FeedAuthor {
  nickname: string;
  /** 게시자가 취향 카드를 공개했을 때만 */
  profile?: { emoji: string; name: string; tasteCardIds: string[]; avatarUrl?: string };
}

/** 커뮤니티 피드 카드 */
export interface FeedCourse {
  id: string;
  title: string;
  region: string;
  summary?: string;
  verified: boolean;
  /** 운영팀이 만든 코스 (맘대로 에디터, 사진은 카카오맵 대표 사진) */
  official?: boolean;
  likes: number;
  saves: number;
  comments: number;
  likedByMe: boolean;
  coverPhotoUrl?: string;
  publishedAt: string;
  author: FeedAuthor;
  /** 썸네일·지도용 (선택된 장소만) */
  points: { name: string; emoji: string; x?: number; y?: number }[];
}

export interface CommunityComment {
  id: string;
  nickname: string;
  text: string;
  createdAt: string;
  mine: boolean;
}

/** 커뮤니티 상세 */
export interface CourseDetail extends FeedCourse {
  isMine: boolean;
  published: boolean;
  showTasteCards: boolean;
  day: string;
  timeSlot: string;
  startMin: number;
  /** 선택된 장소 + 머무는 시간. 메모·비용은 게시자가 공개했을 때만, 별점·한줄평·추가 사진은 게시할 때 적은 것 */
  stops: {
    /** 장소 자리 key (투표 기준) */
    key: string;
    place: Place;
    duration: number;
    note?: string;
    cost?: number;
    rating?: number;
    review?: string;
    extraPhotos?: string[];
  }[];
  /** 장소별 도착 시각 (게시자가 시간표를 숨기면 없음) */
  times?: number[];
  photos: StopPhotoData[];
  commentList: CommunityComment[];
  intro?: string;
  hashtags?: string[];
  audience?: AudienceId[];
  /** 게시 화면에서 다시 고칠 때 쓰는 원본 (주인에게만) */
  meta?: PublishMeta;
  /** 함께 보기·투표 정보 (공유 링크로 열었거나 주인·함께 보는 사람일 때) */
  collab?: CourseCollab;
}

/** 장소마다 찾아 두는 예비안 수 (바꾸기 월드컵 후보: 1순위 음식 → 2순위 음식 → 새 종류 → 또 새 종류 → 랜덤) */
export const ALT_COUNT = 5;

/* ───────── 함께 보는 코스 (2026-12-04) ───────── */

/** owner = 코스 주인 · edit = 함께 편집 · view = 보기·투표만 */
export type CollabRole = "owner" | "edit" | "view";

/** 내 코스 목록 카드에 붙는 함께 보기 정보 */
export interface SharedInfo {
  role: CollabRole;
  /** 주인 닉네임 (내가 주인이 아닐 때) */
  ownerNickname?: string;
  /** 함께 보는 사람 수 (주인 제외) */
  members: number;
  /** 아직 안 본 다른 사람 활동 수 (알림을 끈 코스는 0) */
  unread: number;
  notify: boolean;
}

/** 장소 key → 동의·반대 */
export type CollabVotes = Record<string, { up: number; down: number; mine: 0 | 1 | -1; upBy: string[]; downBy: string[] }>;

export interface CollabMember {
  userId: string;
  nickname: string;
  role: CollabRole;
}

export interface CollabActivity {
  id: string;
  type: "join" | "edit" | "vote";
  text: string;
  nickname: string;
  mine: boolean;
  createdAt: string;
  unread: boolean;
}

/** 커뮤니티 상세(공유 링크)에서 보는 함께 보기 정보 */
export interface CourseCollab {
  /** 13단계 DB 업그레이드 전이면 false (함께 보기·투표 준비 중) */
  ready: boolean;
  /** 공유 링크로 들어온 사람의 권한 */
  linkRole: "view" | "edit";
  allowVotes: boolean;
  /** 나의 권한 (link = 링크로 열었지만 아직 함께 보기에 안 들어옴, null = 로그인 전 등) */
  myRole: CollabRole | "link" | null;
  members: number;
  votes: CollabVotes;
}

/** GET /api/courses/[id]/collab — 함께 보기 설정·사람·활동 */
export interface CollabState {
  ready: boolean;
  myRole: CollabRole;
  linkRole: "view" | "edit";
  allowVotes: boolean;
  notify: boolean;
  members: CollabMember[];
  activity: CollabActivity[];
  votes: CollabVotes;
  /** 서버에 저장된 코스가 마지막으로 바뀐 시각 (다른 사람이 고쳤는지 확인) */
  updatedAt: string;
}
