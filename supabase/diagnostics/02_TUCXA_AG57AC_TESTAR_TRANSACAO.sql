-- SOMENTE HOMOLOGACAO. Execute o arquivo INTEIRO, inclusive ROLLBACK.
-- Teste da persistencia SQL sem Auth, email, agendamentos nem WhatsApp.
-- Nenhum cadastro do teste permanece se executado como um bloco completo.
begin;
do $$
declare org uuid; actor uuid; inst uuid; own_id uuid; dep_id uuid; reception_id uuid;
  mobile text; suffix text; n integer; rec record; denied boolean:=false;
begin
 select id into strict org from public.oh_organizations where slug='tucxa';
 -- Usa operador ativo com funcao expressamente aprovada, sem modificar seu cadastro.
 select p.id into actor from public.oh_people p
 join lateral (select m.* from public.oh_memberships m where m.organization_id=org and m.person_id=p.id and m.active
 order by m.updated_at desc,m.id desc limit 1) m on true
 where p.organization_id=org and p.active and p.auth_user_id is not null and lower(trim(m.status))='ativo'
 and exists(select from public.oh_roles r where r.organization_id=org and r.active and r.slug='recepcao'
 and ((case when jsonb_typeof(m.agenda_viva_profile->'functionSlugs')='array' then m.agenda_viva_profile->'functionSlugs' else '[]'::jsonb end) ? r.slug
 or exists(select from jsonb_array_elements(case when jsonb_typeof(m.agenda_viva_profile->'selectedFunctions')='array' then m.agenda_viva_profile->'selectedFunctions' else '[]'::jsonb end) f where f->>'slug'=r.slug)))
 limit 1;
 if actor is null then raise exception 'Nao ha operador de Recepcao ativo para testar';end if;
 select id into strict inst from public.oh_ag57_phone_lookup(org,'19989045150') where active and phone='19989045150';
 -- Numero nao usado no ambiente. Nao e utilizado para qualquer envio.
 for n in 0..99 loop
  mobile:='199999900'||lpad(n::text,2,'0');
  exit when not exists(select from public.oh_ag57_phone_lookup(org,mobile));
 end loop;
 if exists(select from public.oh_ag57_phone_lookup(org,mobile)) then raise exception 'Sem telefone de teste livre';end if;
 suffix:=translate(replace(gen_random_uuid()::text,'-',''),'0123456789','abcdefghij');
 own_id:=public.oh_ag57_create_own(org,actor,'Teste Responsavel '||suffix,mobile,'','ag57-'||suffix||'@example.invalid',null);
 if not exists(select from public.oh_people where id=own_id and public.oh_ag50_phone(whatsapp)=mobile) then raise exception 'Falha no WhatsApp proprio';end if;
 begin
  perform public.oh_ag57_create_own(org,actor,'Teste Duplicado '||suffix,mobile,'','duplicado-'||suffix||'@example.invalid',null);
 exception when others then
  if sqlerrm='AG57_PHONE_OCCUPIED' then denied:=true;else raise;end if;
 end;
 if not denied then raise exception 'Falha: aceitou telefone duplicado';end if;
 dep_id:=public.oh_ag57_create_dependent(org,actor,'Teste Dependente '||suffix,'','responsible',own_id,mobile,'Amigo(a)');
 if exists(select from public.oh_people where id=dep_id and coalesce(whatsapp,'')<>'') then raise exception 'Falha: copiou WhatsApp do responsavel';end if;
 select * into rec from public.oh_ag50_recipients(org,array[dep_id]);
 if rec.recipient_id is distinct from own_id or rec.phone is distinct from mobile then raise exception 'Falha: destinatario errado';end if;
 if not exists(select from public.oh_tucxa_consulente_relationships where organization_id=org and owner_person_id=own_id and related_person_id=dep_id and active) then raise exception 'Falha: vinculo ausente';end if;
 reception_id:=public.oh_ag57_create_dependent(org,actor,'Teste Recepcao '||suffix,'','reception',inst,'19989045150','Recepcao');
 select * into rec from public.oh_ag50_recipients(org,array[reception_id]);
 if rec.recipient_id is distinct from inst or rec.phone is distinct from '19989045150' then raise exception 'Falha: destinatario institucional errado';end if;
 denied:=false;
 begin
  perform public.oh_ag57_create_dependent(org,actor,'Teste Incorreto '||suffix,'','responsible',inst,'19989045150','Amigo(a)');
 exception when others then
  if sqlerrm='AG57_ROLE' then denied:=true;else raise;end if;
 end;
 if not denied then raise exception 'Falha: aceitou telefone institucional na modalidade responsavel';end if;
 raise notice 'AG57AC: testes SQL aprovados; ROLLBACK a seguir.';
end $$;
rollback;
select 'AG57AC: transacao de teste revertida; confira se nao houve erro acima' as resultado;
