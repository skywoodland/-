-- 13단계 업그레이드: 함께 보는 코스 (공유 링크 편집 허용 · 장소별 동의/반대 투표 · 활동 알림)
-- 이미 12단계까지 반영한 DB에서 한 번만 실행: Supabase > SQL Editor에 붙여넣고 Run
-- 추가: "CourseShare"    — 공유 링크 설정 (보기만 / 함께 편집, 투표 허용, 주인 알림)
--       "CourseMember"   — 공유 링크로 함께 보기·편집에 들어온 사람
--       "CourseVote"     — 장소별 동의·반대
--       "CourseActivity" — 들어옴·편집·투표 기록 (알림)
-- 기존 데이터·다른 표는 바뀌지 않아요. 실행 전에는 공유 링크 보기·내 코스로 복사만 되고 함께 편집·투표·알림은 "준비 중"으로 보여요.

CREATE TABLE IF NOT EXISTS "CourseShare" (
  "courseId"    TEXT PRIMARY KEY REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "linkRole"    TEXT NOT NULL DEFAULT 'view',
  "allowVotes"  BOOLEAN NOT NULL DEFAULT true,
  "ownerNotify" BOOLEAN NOT NULL DEFAULT true,
  "ownerSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "CourseMember" (
  "id"        TEXT PRIMARY KEY,
  "courseId"  TEXT NOT NULL REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId"    TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "role"      TEXT NOT NULL DEFAULT 'view',
  "notify"    BOOLEAN NOT NULL DEFAULT true,
  "seenAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "CourseMember_courseId_userId_key" ON "CourseMember" ("courseId", "userId");
CREATE INDEX IF NOT EXISTS "CourseMember_userId_idx" ON "CourseMember" ("userId");

CREATE TABLE IF NOT EXISTS "CourseVote" (
  "id"        TEXT PRIMARY KEY,
  "courseId"  TEXT NOT NULL REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "stopKey"   TEXT NOT NULL,
  "userId"    TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "value"     INTEGER NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "CourseVote_courseId_stopKey_userId_key" ON "CourseVote" ("courseId", "stopKey", "userId");
CREATE INDEX IF NOT EXISTS "CourseVote_courseId_idx" ON "CourseVote" ("courseId");

CREATE TABLE IF NOT EXISTS "CourseActivity" (
  "id"        TEXT PRIMARY KEY,
  "courseId"  TEXT NOT NULL REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId"    TEXT NOT NULL,
  "type"      TEXT NOT NULL,
  "text"      TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "CourseActivity_courseId_createdAt_idx" ON "CourseActivity" ("courseId", "createdAt");

-- 다른 표처럼 Supabase 공개 API로는 못 읽게 (앱 서버만 Prisma로 접근)
ALTER TABLE "CourseShare" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CourseMember" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CourseVote" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CourseActivity" ENABLE ROW LEVEL SECURITY;
