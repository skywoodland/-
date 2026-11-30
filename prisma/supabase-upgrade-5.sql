-- 5단계 업그레이드 (이미 4단계 테이블을 만든 DB에서 한 번만 실행: Supabase > SQL Editor에 붙여넣고 Run)
-- 추가: 인증 사진(StopPhoto), 좋아요(Like), 댓글(Comment), Course 게시·인증 칸, 발자국 중복 방지 키
-- 기존 데이터는 그대로 남아요.

-- AlterTable
ALTER TABLE "Course" ADD COLUMN     "commentsCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "coverPhotoUrl" TEXT,
ADD COLUMN     "publishedAt" TIMESTAMP(3),
ADD COLUMN     "remixedFromId" TEXT,
ADD COLUMN     "verifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "FootprintLog" ADD COLUMN     "dedupeKey" TEXT;

-- CreateTable
CREATE TABLE "StopPhoto" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "stopIndex" INTEGER NOT NULL,
    "placeId" TEXT NOT NULL,
    "placeName" TEXT NOT NULL,
    "photoUrl" TEXT NOT NULL,
    "tags" JSONB NOT NULL,
    "bookingProvider" TEXT,
    "bookingUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StopPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Like" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Like_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Comment" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Comment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StopPhoto_courseId_stopIndex_key" ON "StopPhoto"("courseId", "stopIndex");

-- CreateIndex
CREATE INDEX "Like_courseId_createdAt_idx" ON "Like"("courseId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Like_userId_courseId_key" ON "Like"("userId", "courseId");

-- CreateIndex
CREATE INDEX "Comment_courseId_createdAt_idx" ON "Comment"("courseId", "createdAt");

-- CreateIndex
CREATE INDEX "Course_isPublic_publishedAt_idx" ON "Course"("isPublic", "publishedAt");

-- CreateIndex
CREATE INDEX "Course_isPublic_region_idx" ON "Course"("isPublic", "region");

-- CreateIndex
CREATE UNIQUE INDEX "FootprintLog_dedupeKey_key" ON "FootprintLog"("dedupeKey");

-- AddForeignKey
ALTER TABLE "StopPhoto" ADD CONSTRAINT "StopPhoto_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Like" ADD CONSTRAINT "Like_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Like" ADD CONSTRAINT "Like_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Supabase 자동 API(anon 키)로는 이 테이블들에 접근하지 못하게 잠급니다.
-- 앱은 Prisma로 DB 비밀번호를 써서 직접 접속하므로 영향이 없어요.
ALTER TABLE "StopPhoto" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Like" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Comment" ENABLE ROW LEVEL SECURITY;
