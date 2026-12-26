-- Somente leitura, depois da migration.
select p.proname, pg_get_function_identity_arguments(p.oid) as argumentos,
 has_function_privilege('service_role',p.oid,'EXECUTE') as service_role_pode,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as autenticado_pode,
 has_function_privilege('anon',p.oid,'EXECUTE') as anon_pode
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in ('oh_ag57_phone_lookup','oh_ag57_actor_is_reception','oh_ag57_create_own','oh_ag57_create_dependent')
order by p.proname;

-- Verifica somente cadastros gravados por este novo fluxo; nao altera historico.
select e.event, count(*) as cadastros,
 count(*) filter (where c.contact_id=e.other_id and p.active and coalesce(p.whatsapp,'')='' and r.recipient_id=e.other_id and length(r.phone)=11) as contato_atual_ok,
 count(*) filter (where c.contact_id is distinct from e.other_id or not coalesce(p.active,false) or coalesce(p.whatsapp,'')<>'' or r.recipient_id is distinct from e.other_id or coalesce(length(r.phone),0)<>11) as revisar
from public.oh_tucxa_ag50_events e
join public.oh_organizations o on o.id=e.organization_id and o.slug='tucxa'
left join public.oh_people p on p.organization_id=e.organization_id and p.id=e.person_id
left join public.oh_tucxa_ag50_contacts c on c.organization_id=e.organization_id and c.person_id=e.person_id
left join lateral public.oh_ag50_recipients(e.organization_id,array[e.person_id]) r on true
where e.event like 'ag57-assisted-%'
group by e.event order by e.event;
