-- 10단계 업그레이드: 장소 행동 기록·집계 (이미 9단계까지 반영한 DB에서 한 번만 실행: Supabase > SQL Editor에 붙여넣고 Run)
-- 추가: "PlaceEvent" 표 — 코스에 들어감(shown)·끝까지 남음(kept)·바뀜(swapped_out)·월드컵 우승(won)·빠짐(removed)·사진 인증(verified)·게시 별점(rated)
--       "PlaceFeedback" 표 — 장소마다 위 기록의 누적 수 + 최근 7일 노출(감쇠). 기록을 쓸 때 함께 늘려요 (요청마다 다시 세지 않게)
-- 기존 데이터·다른 표는 바뀌지 않아요. 실행 전에는 기록 없이(행동 보정 없이) 예전처럼 동작해요.

CREATE TABLE IF NOT EXISTS "PlaceEvent" (
  "id"        TEXT PRIMARY KEY,
  "placeId"   TEXT NOT NULL,
  "courseId"  TEXT NOT NULL,
  "userId"    TEXT,
  "type"      TEXT NOT NULL,
  "value"     DOUBLE PRECISION,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "PlaceEvent_courseId_idx" ON "PlaceEvent" ("courseId");
CREATE INDEX IF NOT EXISTS "PlaceEvent_placeId_type_idx" ON "PlaceEvent" ("placeId", "type");
CREATE INDEX IF NOT EXISTS "PlaceEvent_createdAt_idx" ON "PlaceEvent" ("createdAt");

CREATE TABLE IF NOT EXISTS "PlaceFeedback" (
  "id"            TEXT PRIMARY KEY,
  "name"          TEXT,
  "category"      TEXT,
  "region"        TEXT,
  "shownCount"    INTEGER NOT NULL DEFAULT 0,
  "keptCount"     INTEGER NOT NULL DEFAULT 0,
  "swappedCount"  INTEGER NOT NULL DEFAULT 0,
  "removedCount"  INTEGER NOT NULL DEFAULT 0,
  "wonCount"      INTEGER NOT NULL DEFAULT 0,
  "verifiedCount" INTEGER NOT NULL DEFAULT 0,
  "ratingSum"     DOUBLE PRECISION NOT NULL DEFAULT 0,
  "ratingCount"   INTEGER NOT NULL DEFAULT 0,
  "recentShown7d" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "recentAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "PlaceFeedback_recentShown7d_idx" ON "PlaceFeedback" ("recentShown7d");

-- 서버(Prisma)만 읽고 써요. Supabase API로 바깥에서 읽지 못하게 RLS를 켜 둬요 (정책 없음 = 막힘)
ALTER TABLE "PlaceEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlaceFeedback" ENABLE ROW LEVEL SECURITY;
