-- 7단계 업그레이드: 인증 코스 '그림 지도' (이미 6단계까지 반영한 DB에서 한 번만 실행: Supabase > SQL Editor에 붙여넣고 Run)
-- 추가: RouteArt 표 — 모든 장소를 인증한 코스를 고른 스타일(빈티지 종이 지도·수채화 동네·클레이 미니어처)로 그린 그림 기록.
-- 기존 데이터·다른 표는 바뀌지 않아요. 실행 전에는 그림 지도 기능만 "DB 업그레이드 필요" 안내가 나오고 나머지는 그대로 동작해요.

CREATE TABLE IF NOT EXISTS "RouteArt" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "style" TEXT NOT NULL,
    "imageUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RouteArt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "RouteArt_courseId_createdAt_idx" ON "RouteArt"("courseId", "createdAt");
CREATE INDEX IF NOT EXISTS "RouteArt_userId_createdAt_idx" ON "RouteArt"("userId", "createdAt");

-- 코스를 지우면 그림 기록도 함께 지워져요
ALTER TABLE "RouteArt" ADD CONSTRAINT "RouteArt_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Supabase 자동 API(anon 키)로는 접근하지 못하게 잠급니다. (앱은 Prisma로 접속해서 영향 없음)
ALTER TABLE "RouteArt" ENABLE ROW LEVEL SECURITY;
