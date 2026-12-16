-- Somente leitura. Não exibe chaves de envio ou álbum.
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema='public' and table_name='pq_event_photo_settings' and column_name='auto_publish';
select e.slug, s.uploads_open, s.album_open, s.auto_publish,
       count(p.id) filter (where p.status='approved' and p.share_allowed) as autorizadas_publicadas,
       count(p.id) filter (where p.status='pending' and p.share_allowed) as autorizadas_pendentes,
       count(p.id) filter (where p.status='approved' and not p.share_allowed) as publicadas_sem_consentimento
from public.pq_event_photo_settings s join public.pq_events e on e.id=s.event_id
left join public.pq_event_photos p on p.event_id=s.event_id
group by e.slug,s.uploads_open,s.album_open,s.auto_publish;
