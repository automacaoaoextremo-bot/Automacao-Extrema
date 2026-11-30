-- Pacote 06B. Requer SQL 03 e 05. Aditivo; nao muda tokens nem status existentes.
begin;
alter table public.pq_event_photo_settings add column if not exists videos_open boolean not null default false;
alter table public.pq_event_photos add column if not exists media_kind text not null default 'photo';
alter table public.pq_event_photos add column if not exists mime_type text not null default 'image/jpeg';
alter table public.pq_event_photos add column if not exists duration_seconds double precision;
alter table public.pq_event_photos add column if not exists quota_released boolean not null default false;
alter table public.pq_event_photos drop constraint if exists pq_event_photos_byte_size_check;
alter table public.pq_event_photos drop constraint if exists pq_event_media_size_check;
alter table public.pq_event_photos add constraint pq_event_media_size_check check (
 (media_kind='photo' and mime_type='image/jpeg' and byte_size between 1 and 3145728 and duration_seconds is null and not quota_released)
 or (media_kind='video' and mime_type in ('video/mp4','video/quicktime') and byte_size between 1 and 31457280
 and (duration_seconds is null or (duration_seconds>0 and duration_seconds<=30.05))
 and (status not in ('approved','pending','hidden') or duration_seconds is not null)
 and (not quota_released or status in ('failed','deleted')))
);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('presenca-querida-videos','presenca-querida-videos',false,31457280,array['video/mp4','video/quicktime']) on conflict(id) do nothing;
do $$ begin
 if not exists(select 1 from storage.buckets where id='presenca-querida-videos' and public=false and file_size_limit=31457280 and allowed_mime_types @> array['video/mp4','video/quicktime'] and cardinality(allowed_mime_types)=2) then raise exception 'Bucket de videos incompativel'; end if;
end $$;
drop policy if exists pq_videos_private_only on storage.objects;
create policy pq_videos_private_only on storage.objects as restrictive for all to anon,authenticated using(bucket_id<>'presenca-querida-videos') with check(bucket_id<>'presenca-querida-videos');
-- Both reservation functions lock the same event settings row. Video reserves the full bucket object limit,
-- even if the client declares a smaller file; the client cannot bypass quota by lying about size.
create or replace function public.pq_reserve_event_photo(p_event uuid,p_token uuid,p_id uuid,p_size integer,p_rate text,p_author text,p_caption text,p_share boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
declare s public.pq_event_photo_settings%rowtype; n bigint; b bigint; recent bigint;
begin
 select * into s from public.pq_event_photo_settings where event_id=p_event for update;
 if not found or s.upload_token is distinct from p_token or not s.uploads_open or p_size is null or p_size not between 1 and 3145728 then return false; end if;
 select count(*),coalesce(sum(case when quota_released then 0 when media_kind='video' then 31457280 else byte_size end),0),count(*) filter(where rate_key=p_rate and created_at>now()-interval '1 hour') into n,b,recent from public.pq_event_photos where event_id=p_event;
 if n>=600 or b+p_size>471859200 or recent>=200 then return false; end if;
 insert into public.pq_event_photos(id,event_id,object_path,byte_size,rate_key,author_name,caption,share_allowed) values(p_id,p_event,'eventos/'||p_event||'/'||p_id||'.jpg',p_size,p_rate,p_author,p_caption,p_share);
 return true;
end $$;
create or replace function public.pq_reserve_event_video(p_event uuid,p_token uuid,p_id uuid,p_size integer,p_mime text,p_rate text,p_author text,p_caption text,p_share boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
declare s public.pq_event_photo_settings%rowtype; n bigint; b bigint; recent bigint;
begin
 select * into s from public.pq_event_photo_settings where event_id=p_event for update;
 if not found or s.upload_token is distinct from p_token or not s.uploads_open or not s.videos_open then return false; end if;
 if p_size is null or p_size not between 1 and 31457280 or p_mime is null or p_mime not in ('video/mp4','video/quicktime') or p_share is null then return false; end if;
 select count(*),coalesce(sum(case when quota_released then 0 when media_kind='video' then 31457280 else byte_size end),0),count(*) filter(where rate_key=p_rate and created_at>now()-interval '1 hour') into n,b,recent from public.pq_event_photos where event_id=p_event;
 if n>=600 or b+31457280>471859200 or recent>=200 then return false; end if;
 insert into public.pq_event_photos(id,event_id,object_path,byte_size,rate_key,author_name,caption,share_allowed,consent_version,media_kind,mime_type) values(p_id,p_event,'eventos/'||p_event||'/'||p_id||case when p_mime='video/quicktime' then '.mov' else '.mp4' end,p_size,p_rate,p_author,p_caption,p_share,'2026-11-v3','video',p_mime);
 return true;
end $$;
create or replace function public.pq_finish_event_video(p_event uuid,p_token uuid,p_id uuid,p_duration double precision)
returns text language plpgsql security invoker set search_path='' as $$
declare s public.pq_event_photo_settings%rowtype; result text;
begin
 select * into s from public.pq_event_photo_settings where event_id=p_event for update;
 if not found or s.upload_token is distinct from p_token or not s.uploads_open or not s.videos_open or p_duration is null or not (p_duration>0 and p_duration<=30.05) then return null; end if;
 update public.pq_event_photos set duration_seconds=p_duration,status=case when s.auto_publish and share_allowed then 'approved' else 'pending' end
 where event_id=p_event and id=p_id and media_kind='video' and status='uploading' and consent_version='2026-11-v3' and created_at>now()-interval '2 hours'
 returning status into result;
 if result is null then select status into result from public.pq_event_photos where event_id=p_event and id=p_id and media_kind='video' and status in ('approved','pending','hidden'); end if;
 return result;
end $$;
revoke all on function public.pq_reserve_event_photo(uuid,uuid,uuid,integer,text,text,text,boolean) from public,anon,authenticated;
revoke all on function public.pq_reserve_event_video(uuid,uuid,uuid,integer,text,text,text,text,boolean) from public,anon,authenticated;
revoke all on function public.pq_finish_event_video(uuid,uuid,uuid,double precision) from public,anon,authenticated;
grant execute on function public.pq_reserve_event_photo(uuid,uuid,uuid,integer,text,text,text,boolean) to service_role;
grant execute on function public.pq_reserve_event_video(uuid,uuid,uuid,integer,text,text,text,text,boolean) to service_role;
grant execute on function public.pq_finish_event_video(uuid,uuid,uuid,double precision) to service_role;
notify pgrst, 'reload schema';
commit;
