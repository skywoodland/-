-- 8단계 업그레이드: 게시 꾸미기 (이미 7단계까지 반영한 DB에서 한 번만 실행: Supabase > SQL Editor에 붙여넣고 Run)
-- 추가: Course."publishMeta" — 게시할 때 정한 소개글·해시태그·추천 대상·공개 항목(시간표·비용·메모)·장소별 별점·한줄평·추가 사진.
-- 기존 데이터·다른 표는 바뀌지 않아요. 실행 전에는 게시 꾸미기 내용만 저장되지 않고(화면에 안내가 떠요) 나머지는 그대로 동작해요.

ALTER TABLE "Course" ADD COLUMN IF NOT EXISTS "publishMeta" JSONB;
