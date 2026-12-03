-- 11단계 업그레이드: 직장인 점심 커뮤니티 (이미 10단계까지 반영한 DB에서 한 번만 실행: Supabase > SQL Editor에 붙여넣고 Run)
-- 추가: "Workplace"      — 내 직장 (사용자당 1곳, 회사 이름 공개 여부, 동네 이름, 100m 단위 좌표)
--       "OfficePost"     — 식당·카페 추천 글 (칩 1~5개, 한줄 꿀팁, 사진)
--       "OfficePostLike" — 나도 추천
--       "OfficeReport"   — 신고 (3번이면 숨김)
--       "OfficePlace"    — 모아보기용 장소별 집계 + AI 요약
-- 기존 데이터·다른 표는 바뀌지 않아요. 실행 전에는 [직장인 점심] 화면에 "준비 중" 안내만 보여요.

CREATE TABLE IF NOT EXISTS "Workplace" (
  "userId"      TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "placeName"   TEXT NOT NULL,
  "companyName" TEXT NOT NULL,
  "showCompany" BOOLEAN NOT NULL DEFAULT false,
  "areaName"    TEXT NOT NULL,
  "lat"         DOUBLE PRECISION NOT NULL,
  "lng"         DOUBLE PRECISION NOT NULL,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "OfficePost" (
  "id"           TEXT PRIMARY KEY,
  "userId"       TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "placeId"      TEXT NOT NULL,
  "placeName"    TEXT NOT NULL,
  "placeKind"    TEXT NOT NULL,
  "category"     TEXT NOT NULL,
  "categoryName" TEXT NOT NULL,
  "address"      TEXT NOT NULL,
  "lat"          DOUBLE PRECISION NOT NULL,
  "lng"          DOUBLE PRECISION NOT NULL,
  "tags"         TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "tip"          TEXT,
  "photos"       TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "likesCount"   INTEGER NOT NULL DEFAULT 0,
  "reportsCount" INTEGER NOT NULL DEFAULT 0,
  "hidden"       BOOLEAN NOT NULL DEFAULT false,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "OfficePost_userId_placeId_key" ON "OfficePost" ("userId", "placeId");
CREATE INDEX IF NOT EXISTS "OfficePost_lat_lng_idx" ON "OfficePost" ("lat", "lng");
CREATE INDEX IF NOT EXISTS "OfficePost_placeId_idx" ON "OfficePost" ("placeId");
CREATE INDEX IF NOT EXISTS "OfficePost_createdAt_idx" ON "OfficePost" ("createdAt");

CREATE TABLE IF NOT EXISTS "OfficePostLike" (
  "id"        TEXT PRIMARY KEY,
  "userId"    TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "postId"    TEXT NOT NULL REFERENCES "OfficePost"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "OfficePostLike_userId_postId_key" ON "OfficePostLike" ("userId", "postId");

CREATE TABLE IF NOT EXISTS "OfficeReport" (
  "id"        TEXT PRIMARY KEY,
  "userId"    TEXT NOT NULL,
  "postId"    TEXT NOT NULL,
  "reason"    TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "OfficeReport_userId_postId_key" ON "OfficeReport" ("userId", "postId");

CREATE TABLE IF NOT EXISTS "OfficePlace" (
  "id"           TEXT PRIMARY KEY,
  "name"         TEXT NOT NULL,
  "placeKind"    TEXT NOT NULL,
  "category"     TEXT NOT NULL,
  "categoryName" TEXT NOT NULL,
  "address"      TEXT NOT NULL,
  "lat"          DOUBLE PRECISION NOT NULL,
  "lng"          DOUBLE PRECISION NOT NULL,
  "postCount"    INTEGER NOT NULL DEFAULT 0,
  "likeCount"    INTEGER NOT NULL DEFAULT 0,
  "tagCounts"    JSONB NOT NULL DEFAULT '{}'::jsonb,
  "aiSummary"    TEXT,
  "summaryPosts" INTEGER NOT NULL DEFAULT 0,
  "summaryAt"    TIMESTAMP(3),
  "updatedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "OfficePlace_lat_lng_idx" ON "OfficePlace" ("lat", "lng");

-- 서버(Prisma)만 읽고 써요. Supabase API로 바깥에서 읽지 못하게 RLS를 켜 둬요 (정책 없음 = 막힘)
ALTER TABLE "Workplace" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OfficePost" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OfficePostLike" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OfficeReport" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OfficePlace" ENABLE ROW LEVEL SECURITY;
