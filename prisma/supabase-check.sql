-- DB 점검: 지금까지의 SQL(init, upgrade-5 ~ 12)이 다 반영됐는지 확인해요.
-- Supabase > SQL Editor에 붙여넣고 Run. 아무것도 바꾸지 않고 읽기만 해요.
-- 결과에 '❌'가 있으면 오른쪽에 적힌 파일을 그 번호부터 차례로 Run 하세요.

select 항목, case when ok then '✅ 있음' else '❌ 없음 → ' || 실행할_파일 end as 상태
from (values
  ('기본 표 (User·Profile·Course·FootprintLog)',
     to_regclass('public."User"') is not null and to_regclass('public."Profile"') is not null
     and to_regclass('public."Course"') is not null and to_regclass('public."FootprintLog"') is not null,
     'supabase-init.sql'),
  ('5단계: 인증 사진·좋아요·댓글 표',
     to_regclass('public."StopPhoto"') is not null and to_regclass('public."Like"') is not null
     and to_regclass('public."Comment"') is not null,
     'supabase-upgrade-5.sql'),
  ('5단계: Course.commentsCount·coverPhotoUrl',
     (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'Course'
        and column_name in ('commentsCount', 'coverPhotoUrl', 'publishedAt', 'remixedFromId', 'verifiedAt')) = 5,
     'supabase-upgrade-5.sql'),
  ('5단계: FootprintLog.dedupeKey',
     exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'FootprintLog' and column_name = 'dedupeKey'),
     'supabase-upgrade-5.sql'),
  ('6단계: AI 아바타 기록 (AvatarGeneration)', to_regclass('public."AvatarGeneration"') is not null, 'supabase-upgrade-6.sql'),
  ('7단계: 그림 지도 (RouteArt)',            to_regclass('public."RouteArt"') is not null,         'supabase-upgrade-7.sql'),
  ('8단계: 게시 꾸미기 (Course.publishMeta)',
     exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'Course' and column_name = 'publishMeta'),
     'supabase-upgrade-8.sql'),
  ('9단계: 장소 품질 캐시 (PlaceStat)',       to_regclass('public."PlaceStat"') is not null,        'supabase-upgrade-9.sql'),
  ('10단계: 장소 행동 기록 (PlaceEvent·PlaceFeedback)',
     to_regclass('public."PlaceEvent"') is not null and to_regclass('public."PlaceFeedback"') is not null,
     'supabase-upgrade-10.sql'),
  ('11단계: 직장인 점심 (Workplace·OfficePost·OfficePostLike·OfficeReport·OfficePlace)',
     to_regclass('public."Workplace"') is not null and to_regclass('public."OfficePost"') is not null
     and to_regclass('public."OfficePostLike"') is not null and to_regclass('public."OfficeReport"') is not null
     and to_regclass('public."OfficePlace"') is not null,
     'supabase-upgrade-11.sql'),
  ('12단계: 점심 글 꾸미기·댓글·저장 (OfficePost.meta·OfficeComment·OfficeSave)',
     exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'OfficePost' and column_name = 'meta')
     and to_regclass('public."OfficeComment"') is not null and to_regclass('public."OfficeSave"') is not null,
     'supabase-upgrade-12.sql'),
  ('잠금(RLS) 안 켜진 표: ' || coalesce((
     select string_agg(c.relname, ', ') from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity), '없음'),
     not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                 where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
     '그 표의 업그레이드 파일 맨 아래 ENABLE ROW LEVEL SECURITY 줄')
) as t(항목, ok, 실행할_파일);
