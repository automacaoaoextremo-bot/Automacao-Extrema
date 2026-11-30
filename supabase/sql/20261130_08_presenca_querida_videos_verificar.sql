-- Somente leitura. Nao exibe chaves de acesso.
select id,public,file_size_limit,allowed_mime_types from storage.buckets where id in ('presenca-querida-fotos','presenca-querida-videos') order by id;
select column_name,data_type,column_default from information_schema.columns where table_schema='public' and table_name in ('pq_event_photos','pq_event_photo_settings') and column_name in ('auto_publish','videos_open','media_kind','mime_type','duration_seconds','quota_released');
select policyname,permissive,roles from pg_policies where schemaname='storage' and tablename='objects' and policyname in ('pq_photos_private_only','pq_videos_private_only');
select routine_name,grantee,privilege_type from information_schema.routine_privileges where specific_schema='public' and routine_name in ('pq_reserve_event_photo','pq_reserve_event_video','pq_finish_event_video') order by routine_name,grantee;
select e.slug,s.uploads_open,s.album_open,s.auto_publish,s.videos_open,count(p.id) as tentativas,
 coalesce(sum(case when p.quota_released then 0 when p.media_kind='video' then 31457280 else p.byte_size end),0) as bytes_reservados,
 471859200-coalesce(sum(case when p.quota_released then 0 when p.media_kind='video' then 31457280 else p.byte_size end),0) as bytes_restantes
from public.pq_events e join public.pq_event_photo_settings s on s.event_id=e.id left join public.pq_event_photos p on p.event_id=e.id
where e.slug='daniela-50-anos' group by e.slug,s.uploads_open,s.album_open,s.auto_publish,s.videos_open;
