-- 9단계 업그레이드: 장소 품질 캐시 (이미 8단계까지 반영한 DB에서 한 번만 실행: Supabase > SQL Editor에 붙여넣고 Run)
-- 추가: "PlaceStat" 표 — 카카오 장소마다 구글 평점·리뷰 수·가격대·영업시간·영업 상태(+ 선택: 네이버 블로그 글 수)를 30일 동안 저장해 재사용해요.
-- 기존 데이터·다른 표는 바뀌지 않아요. 실행 전에는 캐시 없이(매번 구글 조회) 예전처럼 동작해요.

CREATE TABLE IF NOT EXISTS "PlaceStat" (
  "id"             TEXT PRIMARY KEY,
  "googlePlaceId"  TEXT,
  "rating"         DOUBLE PRECISION,
  "reviewCount"    INTEGER,
  "priceLevel"     INTEGER,
  "openingHours"   JSONB,
  "businessStatus" TEXT NOT NULL DEFAULT 'ok',
  "notFound"       BOOLEAN NOT NULL DEFAULT false,
  "naverBlogCount" INTEGER,
  "fetchedAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "PlaceStat_fetchedAt_idx" ON "PlaceStat" ("fetchedAt");

-- 이 표는 서버(Prisma)만 읽고 써요. Supabase API로 바깥에서 읽지 못하게 RLS를 켜 둬요 (정책 없음 = 막힘)
ALTER TABLE "PlaceStat" ENABLE ROW LEVEL SECURITY;
