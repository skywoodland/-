# 맘대로 (Mamdaero) — 1단계 UI 껍데기

규칙 기준 문서는 [CLAUDE.md](./CLAUDE.md) 입니다. 이 단계는 DB·실제 API 없이 목업 데이터로만 동작합니다.

## 실행

```bash
npm install
npm run dev   # http://localhost:3000 → /community 로 이동
```

브라우저 개발자 도구에서 모바일 화면(예: iPhone 14, 390px)으로 보면 가장 정확합니다.

## 화면 / 경로

| 경로 | 화면 |
|---|---|
| `/community` | 커뮤니티 피드 (첫 진입) — 지역, 이달의 인기/최신순, 🏅 인증 코스만 보기 |
| `/community/[id]` | 코스 상세 — 동선 지도(목업), 취향 카드, 사진 위 + 메뉴 / # 스팟 태그, 좋아요·담기·댓글 |
| `/my-courses` | 내 코스 — 취향 프로필(편집/순서 바꾸기/추가), 새 코스 만들기, 2열 코스 그리드(📌 고정) |
| `/my-courses/new` | 새 코스 입력 → 생성 모달 → 커뮤니티 이동 3초 뒤 🎉 완성 배너 |
| `/my-courses/[id]` | 코스 결과 & 에디터 — 드래그로 순서 변경, ±30분, AI 3줄 요약, 네이버 지도, B~E 예비안 교체 |
| `/account` | 내 계정 — 닉네임(규칙 검증), 👣 발자국 지갑, 친구 초대 링크 복사, 설정 |

## 구조

- `src/lib/mock.ts` — 지역별 장소 풀(성수동·경주·부산, 슬롯마다 A~E 5곳), 커뮤니티 코스, 프로필, 생성 흉내 함수
- `src/components/AppProvider.tsx` — 목업 로그인, 프로필, 내 코스, 좋아요/댓글, 코스 생성 상태, 토스트
- `src/components/ui.tsx` — 바텀시트, 모달, 목업 사진, 목업 동선 지도, 스위치
- 상태는 메모리에만 있어서 **새로고침하면 처음 상태로 돌아갑니다** (2~4단계에서 DB 연결 예정).

## 포인트 컬러

컴포넌트는 `primary` 토큰(`bg-primary`, `text-primary`, `bg-primary-soft`)만 씁니다.
값은 `src/app/globals.css`의 `:root` 에서 바꾸며, 내 계정 > 포인트 컬러 미리보기로 블루(#2563EB)·코랄(#FF5A36)을 바로 비교할 수 있습니다.

---

## 2단계: AI 코스 생성 엔진 (`POST /api/generate-course`)

### 키 설정

```bash
cp .env.example .env.local   # 그리고 KAKAO_REST_API_KEY, GEMINI_API_KEY(또는 GROQ_API_KEY·OPENAI_API_KEY) 입력
npm run dev                  # .env 파일을 바꾸면 dev 서버를 다시 켜 주세요
```

- 카카오 키: [카카오 디벨로퍼스](https://developers.kakao.com) > 내 애플리케이션 > 앱 키 > **REST API 키**. 카카오맵(로컬) 사용 설정을 켜야 해요.
- 키가 없거나 호출이 실패하면 **목업으로 대체하지 않고**, 어떤 키가 빠졌는지·어떤 API가 어떤 에러를 냈는지 화면에 그대로 보여 줘요.
- Vercel에 배포할 때는 같은 이름의 환경변수를 프로젝트 설정에 넣어 주세요.

### 흐름

1. 화면 → `{ profileName, tasteCards, title, region, day, timeSlot, mustVisit }` 전송 (`src/app/my-courses/new/page.tsx`)
2. `src/lib/server/kakao.ts` — 필수 방문 장소를 먼저 검색해 고정 → 지역 중심 좌표 반경 4km 안에서 맛집·카페·가볼만한곳·놀거리 + 취향 카드별 키워드로 검색 → 중복 제거 후 맛집·카페·놀거리 고르게 최대 30곳
3. `src/lib/server/ai.ts` — 실제 장소 목록만 넘기고 JSON 스키마로 강제(Gemini `responseSchema` / Groq·OpenAI `json_schema strict`). 기본 Gemini → Groq → OpenAI 순서로, 붐비면 다음 AI로 자동 전환. A안 3~4곳 + 슬롯마다 예비안 B~E 4곳 + 모든 장소의 3줄 요약(대표 메뉴 / 핵심 장점 / 방문 팁)
4. `src/lib/server/engine.ts` — AI 응답 검증·보정: 목록에 없는 ID 제거, A~E 전체 중복 제거, 빠진 필수 장소 삽입, 예비안이 4곳 미만이면 같은 종류 후보로 채움, 머무는 시간 30~180분
5. 결과 화면의 🔄 바꾸기는 미리 받은 B~E로 즉시 교체 (추가 API 호출 없음)

### 영업시간·휴무 (Google Places, 선택)

`GOOGLE_PLACES_API_KEY`가 있으면 AI가 고른 장소(A~E, 약 20곳)만 Google Places API (New) Text Search로 영업시간을 조회해요 (`src/lib/server/places.ts`).

- 카카오 좌표에서 250m 안에 있는 결과만 같은 가게로 인정해요. 못 찾으면 "영업시간 정보 없음"으로 둬요.
- 폐업·임시휴업·그 요일 정기 휴무인 예비안은 빼고, 같은 종류 후보로 다시 채워요. A안이 쉬면 영업하는 예비안으로 바꿔요. A안이 그 시간대에 닫혀 있으면 여는 예비안을 먼저 추천해요.
- 결과 화면은 요일별 영업시간을 들고 있어서, ±30분이나 순서를 바꾸면 "이 시간엔 영업하지 않아요" 경고가 바로 다시 계산돼요.
- 바뀐 내용은 결과 화면 상단 노란 상자에 보여 줘요.
- Google Cloud 콘솔에서 **Places API (New)**를 사용 설정해야 해요. 요금은 요청 필드(영업시간 포함)에 따라 정해지니 콘솔에서 예산 알림을 걸어 두세요.

### 알아 둘 한계

- 카카오 로컬 API에는 **영업시간·휴무일 정보가 없어요.** Google Places 키가 없으면 요일 휴무는 AI의 일반 지식(예: 국공립 박물관 월요일 휴관)으로만 걸러 내고, 확실하지 않으면 방문 팁에 "방문 전 영업일 확인"을 넣어요.
- Google에도 국내 작은 가게의 영업시간은 비어 있거나 오래된 경우가 있어요. 공휴일·임시 휴무는 반영되지 않아요.
- 대표 메뉴는 이름·카테고리로 추정한 것이라 "~가 주력인 곳이에요"처럼 단정하지 않게 했어요.
- 카카오 로컬 API는 사진을 주지 않아서 장소 사진은 아직 카테고리 이모지 이미지예요.

---

## 3단계: 카카오맵 동선 지도

- `NEXT_PUBLIC_KAKAO_JS_KEY` 를 넣고, 카카오 디벨로퍼스 > 앱 설정 > 플랫폼 > **Web 사이트 도메인**에 `http://localhost:3000` 과 배포 주소(`https://….vercel.app`)를 등록하세요. 등록하지 않으면 지도가 뜨지 않고 그림 지도로 대신 보여요.
- `src/components/CourseMap.tsx` — 코스 결과·게시글 상세 상단 지도. 줌·이동·컨트롤 없는 고정 지도, 번호 핀(CustomOverlay) + 동선 선(Polyline). 예비안 교체·순서 변경 시 핀과 선을 바로 다시 그려요. 키가 없거나 SDK 로드에 실패하면 SVG 그림 지도로 대체.
- `RouteThumb` (`src/components/ui.tsx`) — 인증 사진이 없는 내 코스 카드 썸네일. 목록에 여러 개라 SDK 대신 가벼운 SVG 동선 카드로 그려요. `coverPhotoUrl` 이 생기면 사진으로 바뀌어요.
- `src/components/useLongPressReorder.ts` — 타임라인 카드 길게 누르기(0.32초) → 드래그로 순서 변경. 누르기 전에 손가락이 움직이면 그냥 스크롤, 드래그 중엔 스크롤 막고 화면 끝에서 자동 스크롤, 다른 카드는 부드럽게 자리 이동. 왼쪽 손잡이는 바로 드래그.
- 목업 장소에도 지도용 가상 좌표를 붙였어요 (실제 가게 위치 아님).

## 4단계: 회원·DB (Supabase PostgreSQL + Prisma + Auth.js)

### 설정 순서
1. **Supabase 프로젝트 만들기** (리전: Seoul) → 상단 **Connect**에서 연결 문자열 복사.
   - `DATABASE_URL` = Transaction pooler(6543) + `?sslmode=require` — 앱(Vercel 서버리스)이 사용
   - `DIRECT_URL` = Session pooler(5432) + `?sslmode=require` — `prisma db push`가 사용
   - `[YOUR-PASSWORD]` 자리는 DB 비밀번호로 바꾸기 (특수문자는 URL 인코딩)
   - Supabase의 Auth·Storage·자동 API는 쓰지 않고, Postgres DB로만 씁니다 (로그인은 Auth.js).
2. **테이블 만들기** (둘 중 하나)
   - PC 없이: Supabase **SQL Editor**에 `prisma/supabase-init.sql` 전체를 붙여넣고 Run (RLS로 자동 API 접근도 잠가요)
   - PC에서: `.env.local`에 두 값을 넣고
   ```bash
   npx prisma db push      # prisma/schema.prisma 내용을 Supabase DB에 반영
   npx prisma studio       # (선택) 브라우저에서 데이터 보기
   ```
   스키마를 바꾼 뒤에도 `npx prisma db push`를 다시 실행하면 돼요.
3. **로그인 키**: `AUTH_SECRET`, `AUTH_KAKAO_ID/SECRET`, `AUTH_NAVER_ID/SECRET` (`.env.example` 참고). Redirect URI는 `https://도메인/api/auth/callback/kakao`, `.../naver`.
4. Vercel 환경변수에도 똑같이 넣고 Redeploy. (`npm install` 때 `prisma generate`가 자동 실행돼요)

### 구조
- `prisma/schema.prisma` — User · Profile · Course · FootprintLog. 클라이언트는 `src/generated/prisma`(git 제외)로 생성.
- `src/auth.ts` — Auth.js v5, JWT 세션, 로그인 순간 `User`를 만들거나 찾음(`authProvider` + `authProviderId`).
- 온보딩 `/onboarding`: 약관 동의 → 닉네임(실시간 중복 확인 `GET /api/nickname/check`) → 첫 취향 프로필(`/profile/new?from=onboarding`). 서버 상태로 단계를 정해서 중간에 나가도 이어져요.
- 취향 프로필 만들기 `/profile/new` · 편집 `/profile/[id]/edit` (같은 화면): 누구와 → 밸런스 게임 6장 → 상세 취향(선택) → 이름·사진. 상세 취향은 `Profile.tasteCards`에 `{ v: 2, ... }` JSON으로 저장(`src/lib/taste.ts`), 코스 생성 반영 규칙은 `src/lib/server/tasteRules.ts`.
- AI 취향 아바타 `GET/POST /api/generate-avatar`: OpenAI 이미지 API, 프로필당 2회·하루 6회(`AvatarGeneration` 표). S3가 설정돼 있으면 S3에, 아니면 작은 DataURL로 임시 저장. DB에 `prisma/supabase-upgrade-6.sql` 실행 필요.
- API: `GET/PATCH /api/me`, `POST /api/me/terms`, `POST /api/profiles`, `PATCH·DELETE /api/profiles/[id]`, `PUT /api/profiles/order`, `POST /api/courses`, `PATCH·DELETE /api/courses/[id]`. 모두 로그인 필수, 본인 데이터만.
- 코스 편집(장소 교체·순서·±30분·📌)은 화면에 바로 반영하고 0.6초 모아서 저장.
- 초대 링크 `/invite/코드` → 그 브라우저로 가입하면 초대한 사람·가입한 사람 모두 무료 발자국 5개(60일).
- 코스 만들기(`/api/generate-course`)도 이제 로그인 필수 (AI·지도 API 비용 보호).

## 5단계: 사진 인증 · 커뮤니티 · 발자국

### 흐름
- 내 코스 결과 화면 → **다녀와서 인증하고 게시하기** (`/my-courses/[id]/publish`)
  - 장소마다 대표 사진 1장 → 브라우저에서 긴 변 1600px JPEG로 줄이고(위치 정보 제거) `POST /api/upload-url`로 받은 Presigned URL에 **S3로 직접 PUT**
  - 사진을 탭한 위치(x%, y%)에 **+ 메뉴 / # 스팟** 태그와 글자
  - 숙소(카카오 카테고리에 숙박·호텔·펜션 등)면 예약처(여기어때 / 야놀자 / 네이버 예약) + 링크 (도메인 검사)
  - 사진이 있으면 "직접 촬영·도용 시 이용 제한" 동의 필수, 내 취향 카드 공개 토글
  - 모든 장소에 사진 → 🏅 인증 코스, 처음 인증한 코스면 **하루 1회 발자국 3개**(60일)
- 커뮤니티 피드·상세는 DB에서 (`/api/community`, 비로그인도 열람). 좋아요·댓글(`Like`·`Comment`), **내 코스로 담기**는 원본을 복사(`remixedFromId`)해서 자유롭게 수정
- 친구 초대: `/invite/코드`로 가입한 친구가 **첫 AI 코스**를 만들면 친구·초대한 사람 각각 발자국 5개(60일, 1단계만)
- 보상은 `FootprintLog.dedupeKey`(유니크)로 한 번만, Prisma 트랜잭션 안에서 지급. 잔액 = 유효기간 남은 무료 발자국 합계

### DB 반영 (Supabase SQL Editor)
- 처음 만드는 DB: `prisma/supabase-init.sql`
- 4단계 테이블이 이미 있는 DB: `prisma/supabase-upgrade-5.sql` (기존 데이터 유지)
- 직장인 점심 커뮤니티: `prisma/supabase-upgrade-11.sql` (10단계까지 반영한 DB에서 한 번, 기존 데이터 유지)

### S3 설정
1. **버킷 만들기** (리전 `ap-northeast-2`). "모든 퍼블릭 액세스 차단"에서 *버킷 정책* 관련 두 항목만 해제
2. **버킷 정책** — 업로드 폴더만 공개 읽기:
   ```json
   { "Version": "2012-10-17", "Statement": [{ "Effect": "Allow", "Principal": "*", "Action": "s3:GetObject", "Resource": "arn:aws:s3:::버킷이름/uploads/*" }] }
   ```
3. **CORS** (권한 탭):
   ```json
   [{ "AllowedOrigins": ["https://내주소.vercel.app", "http://localhost:3000"], "AllowedMethods": ["PUT", "GET"], "AllowedHeaders": ["*"], "MaxAgeSeconds": 3000 }]
   ```
4. **IAM 사용자** (콘솔 로그인 없음) + 인라인 정책 — 업로드만 허용:
   ```json
   { "Version": "2012-10-17", "Statement": [{ "Effect": "Allow", "Action": "s3:PutObject", "Resource": "arn:aws:s3:::버킷이름/uploads/*" }] }
   ```
   → 액세스 키 발급 → `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`
5. Vercel에 `AWS_REGION`, `S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` 넣고 Redeploy
