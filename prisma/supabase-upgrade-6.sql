-- 6단계 업그레이드: 취향 프로필 4단계 개편 (이미 5단계까지 반영한 DB에서 한 번만 실행: Supabase > SQL Editor에 붙여넣고 Run)
-- 추가: AI 아바타 생성 기록(AvatarGeneration) — 프로필당 2회 제한에 씁니다.
-- 기존 데이터는 그대로 남아요. (취향 상세는 기존 Profile.tasteCards 칸에 저장해서 다른 표는 바뀌지 않아요)

CREATE TABLE IF NOT EXISTS "AvatarGeneration" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "avatarKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AvatarGeneration_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AvatarGeneration_userId_avatarKey_idx" ON "AvatarGeneration"("userId", "avatarKey");
CREATE INDEX IF NOT EXISTS "AvatarGeneration_userId_createdAt_idx" ON "AvatarGeneration"("userId", "createdAt");

ALTER TABLE "AvatarGeneration" ADD CONSTRAINT "AvatarGeneration_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Supabase 자동 API(anon 키)로는 접근하지 못하게 잠급니다. (앱은 Prisma로 접속해서 영향 없음)
ALTER TABLE "AvatarGeneration" ENABLE ROW LEVEL SECURITY;
