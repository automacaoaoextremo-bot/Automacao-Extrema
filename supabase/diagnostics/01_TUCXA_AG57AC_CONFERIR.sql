-- Somente leitura. Execute antes da migration em homologacao e producao.
-- Esperado: TUCXA=1, AG48/AG50=true, Recepcao=1 ativa, nome reconhecido.
select
 (select count(*) from public.oh_organizations where slug='tucxa') as organizacoes_tucxa,
 to_regprocedure('public.oh_ag50_recipients(uuid,uuid[])') is not null as ag50_recipients,
 to_regprocedure('public.oh_ag50_phone(text)') is not null as ag50_phone,
 to_regprocedure('public.oh_tucxa_ag48_link(uuid,uuid,uuid,uuid,text,uuid[],boolean)') is not null as ag48_links,
 to_regclass('public.oh_tucxa_ag50_contacts') is not null as ag50_contacts,
 to_regclass('public.oh_tucxa_ag50_events') is not null as ag50_events,
 to_regprocedure('public.oh_ag57_create_dependent(uuid,uuid,text,text,text,uuid,text,text)') is not null as ag57_instalado;

select p.id, p.full_name, p.active, p.whatsapp, p.normalized_whatsapp
from public.oh_people p join public.oh_organizations o on o.id=p.organization_id
where o.slug='tucxa' and (
 regexp_replace(coalesce(p.whatsapp,''),'[^0-9]','','g') in ('19989045150','5519989045150')
 or regexp_replace(coalesce(p.normalized_whatsapp,''),'[^0-9]','','g') in ('19989045150','5519989045150'));

select r.slug,r.active from public.oh_roles r join public.oh_organizations o on o.id=r.organization_id
where o.slug='tucxa' and r.slug in ('recepcao','coordenacao');
