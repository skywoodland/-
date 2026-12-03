-- 12단계 업그레이드: 직장인 점심 글 꾸미기 · 댓글 · 저장 (이미 11단계까지 반영한 DB에서 한 번만 실행: Supabase > SQL Editor에 붙여넣고 Run)
-- 추가: OfficePost."meta"  — 제목·별점·추천 메뉴와 가격·해시태그·이럴 때 추천
--       "OfficeComment"    — 추천 글 댓글
--       "OfficeSave"       — 저장한 점심 (북마크)
-- 기존 데이터·다른 표는 바뀌지 않아요. 실행 전에는 꾸미기 내용·댓글·저장만 빠지고(화면에 안내가 떠요) 나머지는 그대로 동작해요.

ALTER TABLE "OfficePost" ADD COLUMN IF NOT EXISTS "meta" JSONB;

CREATE TABLE IF NOT EXISTS "OfficeComment" (
  "id"        TEXT PRIMARY KEY,
  "userId"    TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "postId"    TEXT NOT NULL REFERENCES "OfficePost"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "text"      TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "OfficeComment_postId_createdAt_idx" ON "OfficeComment" ("postId", "createdAt");

CREATE TABLE IF NOT EXISTS "OfficeSave" (
  "id"        TEXT PRIMARY KEY,
  "userId"    TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "postId"    TEXT NOT NULL REFERENCES "OfficePost"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "OfficeSave_userId_postId_key" ON "OfficeSave" ("userId", "postId");
CREATE INDEX IF NOT EXISTS "OfficeSave_userId_createdAt_idx" ON "OfficeSave" ("userId", "createdAt");

-- 다른 표처럼 Supabase 공개 API로는 못 읽게 (앱 서버만 Prisma로 접근)
ALTER TABLE "OfficeComment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OfficeSave" ENABLE ROW LEVEL SECURITY;
