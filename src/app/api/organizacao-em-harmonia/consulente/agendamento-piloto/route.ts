import {HISTORY_START,summarize} from "@/lib/organizacao-em-harmonia/tucxa-doc57";
import {canManage} from "@/lib/organizacao-em-harmonia/tucxa-doc56";
import {bookingOrder,isArchived} from "@/lib/organizacao-em-harmonia/tucxa-ag39-order";
import {ag59EmailAddress} from "@/lib/organizacao-em-harmonia/tucxa-ag59-email";
import {sendTucxaCancellationReceptionNotice,sendTucxaAppointmentEventEmail} from "@/lib/organizacao-em-harmonia/tucxa-reception-event-notice";
import { ag63Error, ag63ValidEmail } from "@/lib/organizacao-em-harmonia/tucxa-ag63";
import { ag62Message, ag67FirstBooking } from "@/lib/organizacao-em-harmonia/tucxa-ag62";
import { sendAg59Email } from "@/lib/organizacao-em-harmonia/tucxa-ag59-email";
import {recipientFor} from "@/lib/organizacao-em-harmonia/tucxa-ag50-server";
import { communicationOrder } from "@/lib/organizacao-em-harmonia/tucxa-ag39-order";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  closePreviousPilotFirstTimeIndicators,
  confirmationDeadlineIso,
  confirmationTokenHash,
  createConfirmationToken,
  currentPilotConsulente,
  expirePastPilotConfirmations,
  loadPilotAppointments,
  loadPilotDates,
  loadPilotDay,
  loadPilotPersonPreferences,
  isPilotFirstTimeEntity,
  PILOT_ACTIVE_STATUSES,
  pilotReservationError,
  loadPilotSettings,
  markPilotFirstTimeAppointment,
  normalizeBrazilPhone,
  personHasUsedPilotFirstTimeEntity,
  resolvePilotConsulenteBookingRule,
  savePilotPersonPreferences,
  todayInSaoPaulo,
} from "@/lib/organizacao-em-harmonia/tucxa-appointment-pilot";
import { sendTucxaAppointmentWhatsapp } from "@/lib/botconversa";
import { firstTwoPersonNames } from "@/lib/organizacao-em-harmonia/person-display";
import { sendTucxaAppointmentAuditEmail } from "@/lib/organizacao-em-harmonia/tucxa-appointment-audit-email";
import { appointmentConfirmationMessage, TUCXA_INDIVIDUAL_NOTICE } from "@/lib/organizacao-em-harmonia/tucxa-appointment-messages";
import { buildTucxaConfirmationUrl } from "@/lib/organizacao-em-harmonia/tucxa-confirmation-link";
import { sendNewBookingReceptionNotices } from "@/lib/organizacao-em-harmonia/tucxa-new-booking-notice";
import { sendTucxaReceptionEventNotice } from "@/lib/organizacao-em-harmonia/tucxa-reception-event-notice";

export const dynamic = "force-dynamic";

function asText(value: unknown) { return typeof value === "string" ? value.trim() : ""; }


// AG27: agendamento por terceiros não depende de aprovação de vínculo.
// O vínculo "booking_only" permite somente solicitar reserva, nunca autenticar-se
// como o destinatário ou administrar seus dados privados.
type RelatedPerson = { personId: string; fullName: string; relationship: string; relationshipId: string; approved?: boolean; phone?:string; pending?: boolean };
type Target = { personId: string; fullName: string; whatsapp: string; email: string };

type DateEntityOption = {
  date: string;
  label: string;
  alreadyBooked: boolean;
  standard: {booked:number;capacity:number;available:number}|null;
  alternatives:{id:string;name:string;available:number}[];
  movable:string[];
  entities: Array<{ id: string; name: string; displayName: string; available: number; isPass:boolean; isDefault: boolean }>;
};



async function linkedPeople(organizationId: string, ownerPersonId: string): Promise<RelatedPerson[]> {
  const [{ data: relationships, error: relationError }, { data: history, error: historyError }] = await Promise.all([
    supabaseAdmin.from("oh_tucxa_consulente_relationships")
      .select("id,related_person_id,related_name,relationship,approval_status,active")
      .eq("organization_id", organizationId).eq("owner_person_id", ownerPersonId).eq("active", true),
    // Histórico de reservas não concede acesso a dados particulares de terceiros.
    Promise.resolve({ data: [] as Array<{ person_id: string | null }>, error: null }),
  ]);
  if (relationError) throw relationError;
  if (historyError) throw historyError;
  const linked = new Map<string, RelatedPerson>();
  for (const item of relationships ?? []) {
    const personId = asText(item.related_person_id);
    if (personId && personId !== ownerPersonId && ["approved", "booking_only"].includes(asText(item.approval_status))) linked.set(personId, {
      personId, approved:item.approval_status==="approved", fullName: asText(item.related_name),
      relationship: asText(item.relationship), relationshipId: asText(item.id),
    });
  }
  for (const item of history ?? []) {
    const personId = asText(item.person_id);
    if (personId && personId !== ownerPersonId && !linked.has(personId))
      linked.set(personId, { personId, fullName: "", relationship: "Agendamento anterior", relationshipId: "" });
  }
  const pending = (relationships ?? []).filter((item) => !["approved", "booking_only"].includes(asText(item.approval_status)) || !asText(item.related_person_id)).map((item) => ({
    personId: "", fullName: asText(item.related_name), relationship: asText(item.relationship),
    relationshipId: asText(item.id), pending: true,
  } satisfies RelatedPerson));
  if (!linked.size) return pending;
  const { data: people, error } = await supabaseAdmin.from("oh_people")
    .select("id,full_name,active,whatsapp")
    .eq("organization_id", organizationId).in("id", Array.from(linked.keys()));
  if (error) throw error;
  return (people ?? []).filter((person) => person.active !== false).map((person):RelatedPerson => {
    const item = linked.get(asText(person.id))!;
    const phone=normalizeBrazilPhone(person.whatsapp);
    return { ...item, phone:phone.length!==11?"Sem WhatsApp próprio":item.approved?"("+phone.slice(0,2)+") "+phone.slice(2,7)+"-"+phone.slice(7):"WhatsApp protegido", fullName: asText(person.full_name) || item.fullName };
  }).concat(pending).sort((a, b) => a.fullName.localeCompare(b.fullName, "pt-BR"));
}

async function incomingLinkRequests(organizationId: string, relatedPersonId: string) {
  const { data: requests, error } = await supabaseAdmin.from("oh_tucxa_consulente_relationships")
    .select("id,owner_person_id,relationship").eq("organization_id", organizationId)
    .eq("related_person_id", relatedPersonId).eq("approval_status", "pending");
  if (error) throw error;
  const ids = [...new Set((requests ?? []).map((item) => asText(item.owner_person_id)).filter(Boolean))];
  const { data: people, error: peopleError } = ids.length
    ? await supabaseAdmin.from("oh_people").select("id,full_name").eq("organization_id", organizationId).in("id", ids)
    : { data: [], error: null };
  if (peopleError) throw peopleError;
  const names = new Map((people ?? []).map((person) => [asText(person.id), asText(person.full_name)]));
  return (requests ?? []).map((item) => ({ relationshipId: asText(item.id),
    ownerName: names.get(asText(item.owner_person_id)) || "Consulente", relationship: asText(item.relationship) }));
}

async function resolveTarget(context: { organizationId: string; personId: string; fullName: string; whatsapp: string; email: string }, requestedId: string) {
  const id = requestedId || context.personId;
  if (!/^\d{11}$/.test(normalizeBrazilPhone(context.whatsapp))) {
    if (id !== context.personId) return null;
    return {target: {personId:id,fullName:context.fullName,whatsapp:"",email:context.email},related:[] as RelatedPerson[]};
  }
  if (id === context.personId) return {
    target: { personId: id, fullName: context.fullName, whatsapp: context.whatsapp, email: context.email } satisfies Target,
    related: await linkedPeople(context.organizationId, context.personId),
  };
  const related = await linkedPeople(context.organizationId, context.personId);
  if (!related.some((person) => person.personId === id)) return null;
  const { data, error } = await supabaseAdmin.from("oh_people")
    .select("id,full_name,whatsapp,notification_email,active")
    .eq("organization_id", context.organizationId).eq("id", id).eq("active", true).maybeSingle();
  if (error) throw error;
  if (!data?.id) return null;
  return { target: { personId: id, fullName: asText(data.full_name), whatsapp: normalizeBrazilPhone(data.whatsapp), email: asText(data.notification_email) } satisfies Target, related };
}

// AG25: monta o nome publico com linha e cavalinho sem mudar dados de reserva.
async function publicEntityNames(organizationId: string, rawIds: string[]) {
  const ids = Array.from(new Set(rawIds.filter(Boolean)));
  const labels = new Map<string, string>();
  if (!ids.length) return labels;

  const [{ data: entities, error: entityError }, { data: links, error: linksError }] = await Promise.all([
    supabaseAdmin.from("oh_spiritual_entities").select("id,name,line")
      .eq("organization_id", organizationId).in("id", ids),
    supabaseAdmin.from("oh_person_entity_links").select("entity_id,person_id")
      .eq("organization_id", organizationId).eq("active", true).in("entity_id", ids),
  ]);
  if (entityError) throw entityError;
  if (linksError) throw linksError;

  const linkedIds = Array.from(new Set((links ?? []).map((item) => asText(item.person_id)).filter(Boolean)));
  const { data: people, error: peopleError } = linkedIds.length
    ? await supabaseAdmin.from("oh_people").select("id,full_name")
        .eq("organization_id", organizationId).in("id", linkedIds)
    : { data: [], error: null };
  if (peopleError) throw peopleError;

  const personNames = new Map((people ?? []).map((person) => [asText(person.id), asText(person.full_name)]));
  const mediumNames = new Map<string, string[]>();
  for (const link of links ?? []) {
    const entityId = asText(link.entity_id);
    const personName = personNames.get(asText(link.person_id));
    if (!entityId || !personName) continue;
    const names = mediumNames.get(entityId) ?? [];
    if (!names.includes(personName)) names.push(personName);
    mediumNames.set(entityId, names);
  }

  for (const entity of entities ?? []) {
    const id = asText(entity.id);
    const baseName = asText(entity.name) || "Entidade";
    const line = asText(entity.line);
    const mediums = mediumNames.get(id) ?? [];
    labels.set(id, `${baseName}${line ? ` (${line})` : ""}${mediums.length ? ` (${mediums.join(", ")})` : ""}`);
  }
  return labels;
}

async function payload(request: Request) {
  const context = await currentPilotConsulente(request);
  if (!context) return null;
  const settings = await loadPilotSettings(context.organizationId);
  if (!settings.selfServiceEnabled || settings.rolloutStage === "reception") return { context, blocked: true as const };
  await expirePastPilotConfirmations(context.organizationId, context.personId);
  const requestedId = asText(new URL(request.url).searchParams.get("targetPersonId"));
  const resolved = await resolveTarget(context, requestedId);
  if (!resolved) return { context, unauthorized: true as const };
  const { target, related } = resolved;
  const dates = await loadPilotDates(context.organizationId, settings.daysAhead);
  const bookingRule = await resolvePilotConsulenteBookingRule(context.organizationId, target.personId);
  const own=target.personId===context.personId;
  const approved=own || related.some(p=>p.personId===target.personId && p.approved);
  const preferences=await loadPilotPersonPreferences(context.organizationId,target.personId);
  const start=todayInSaoPaulo();
  const [rows,limit,closed]=await Promise.all([
    supabaseAdmin.from("oh_consulente_appointments")
      .select("id,entity_id,appointment_date,appointment_time,status,confirmation_status,metadata,scheduled_by_person_id,arrival_status,arrived_at,forwarded_at")
      .eq("organization_id",context.organizationId).eq("person_id",target.personId)
      .gte("appointment_date",start).order("appointment_date").order("id"),
    supabaseAdmin.rpc("oh_doc56_avulso",{org:context.organizationId,person:target.personId}),
    supabaseAdmin.from("oh_tucxa_pilot_day_closures").select("appointment_date").eq("organization_id",context.organizationId).eq("stage","triage").gte("appointment_date",start)
  ]);
  if(rows.error||limit.error||closed.error)throw rows.error||limit.error||closed.error;
  const finalDays=new Set(closed.data.map(d=>d.appointment_date));
  const appointments=rows.data.filter(r=>!isArchived(r.metadata)).map(r=>({
    id:asText(r.id),entityId:asText(r.entity_id),appointmentDate:asText(r.appointment_date),appointmentTime:asText(r.appointment_time),
    confirmationStatus:asText(r.confirmation_status),status:asText(r.status),order:bookingOrder(r.metadata),
    firstTimeIndicatorActive:r.metadata?.firstTimeIndicatorActive===true,
    visible:canManage(own,approved,r.scheduled_by_person_id===context.personId),
    editable:["solicitado","confirmado","aprovado"].includes(r.status)&&r.appointment_date>=start&&!finalDays.has(r.appointment_date)&&r.arrival_status!=="arrived"&&!r.arrived_at&&!r.forwarded_at
  }));
  const canChange=approved && bookingRule.mode==="default_entity" && !preferences.defaultEntityChangedAt;
  // AG30: agendamentos adicionais dependem da configuracao individual da Entidade.
  const activeByDate = new Map<string, string[]>();
  for (const item of appointments.filter((item) => PILOT_ACTIVE_STATUSES.includes(item.status))) {
    const ids = activeByDate.get(item.appointmentDate) ?? [];
    ids.push(item.entityId);
    activeByDate.set(item.appointmentDate, ids);
  }
  const defaultEntityId = bookingRule.defaultEntityId;
  const { data: entityCatalog, error: catalogError } = await supabaseAdmin.from("oh_spiritual_entities")
    .select("id,pilot_allows_nondefault_booking,pilot_allows_same_day_booking")
    .eq("organization_id", context.organizationId).eq("active", true).eq("appointment_enabled", true);
  if (catalogError) throw catalogError;
  const eligibleEntityIds = new Set((entityCatalog ?? []).filter((entity) => entity.pilot_allows_nondefault_booking === true).map((entity) => asText(entity.id)));
  const sameDayAllowedIds = new Set((entityCatalog ?? []).filter((entity) => entity.pilot_allows_same_day_booking === true).map((entity) => asText(entity.id)));
  // AG27: processa as datas com concorrência limitada; antes eram consultas
  // estritamente sequenciais, tornando o primeiro carregamento lento no celular.
  const dateOptions: DateEntityOption[] = [];
  for (let offset = 0; offset < dates.length; offset += 5) {
    const batch = dates.slice(offset, offset + 5);
    const options = await Promise.all(batch.map(async (date): Promise<DateEntityOption> => {
      const entities = await loadPilotDay(context.organizationId, date.date);
      const open=entities.filter(e=>e.isAvailable && !finalDays.has(date.date));
      const standard=open.find(e=>e.id===defaultEntityId);
      const authorized = open.filter((entity) => {
        if (!entity.isAvailable || entity.available < 1) return false;
        if (bookingRule.mode === "first_time_only") return isPilotFirstTimeEntity(entity) && (!bookingRule.defaultEntityId || entity.id === bookingRule.defaultEntityId);
        // Sem Entidade padrão: somente Entidades habilitadas pela Coordenação
        // para agendamentos avulsos. Não presumir que seja Primeira Vez.
        if (bookingRule.mode === "awaiting_default_entity")
          return !isPilotFirstTimeEntity(entity) && eligibleEntityIds.has(entity.id);
        if (isPilotFirstTimeEntity(entity)) return false;
        return entity.id === defaultEntityId || (limit.data===true && eligibleEntityIds.has(entity.id));
      });
      const bookings = activeByDate.get(date.date) ?? [];
      // AG31: as duas Entidades devem ser distintas; a autorizacao pode estar
      // na Entidade ja reservada OU na nova, independentemente da ordem.
      // O banco tambem limita a duas reservas ativas por pessoa e data.
      const existingHasPermission = bookings.some((id) => sameDayAllowedIds.has(id));
      const allowed = authorized.filter((entity) =>
        bookings.length < 2 && !bookings.includes(entity.id) &&
        (bookings.length === 0 || existingHasPermission || sameDayAllowedIds.has(entity.id)));
      return {
        standard:standard?{capacity:standard.capacity,booked:standard.booked,available:standard.available}:null,
        alternatives:canChange && standard?.available===0 ? open.filter(e=>e.available>0 && !isPilotFirstTimeEntity(e) && e.id!==defaultEntityId && bookings.length<2 && !bookings.includes(e.id) && (!bookings.length||existingHasPermission||sameDayAllowedIds.has(e.id))).map(e=>({id:e.id,name:e.displayName,available:e.available})):[],
        movable:open.filter(e=>e.available>0 && !bookings.length && appointments.some(a=>a.visible&&a.editable&&a.entityId===e.id)).map(e=>e.id),
        date: date.date, label: date.label, alreadyBooked: bookings.length > 0 && !allowed.length,
        entities: allowed.map((entity) => ({ id: entity.id, name: entity.name,
          displayName: entity.displayName || entity.name, available: entity.available,
          isPass:/^passes?(?:$|[ (])/i.test(entity.name.trim())||/^passes?$/i.test(entity.slug), isDefault: entity.id === defaultEntityId }))
          .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.displayName.localeCompare(b.displayName, "pt-BR")),
      };
    }));
    dateOptions.push(...options);
  }
  let defaultEntityName = "";
  if (defaultEntityId) {
    const { data, error } = await supabaseAdmin.from("oh_spiritual_entities").select("name").eq("organization_id", context.organizationId).eq("id", defaultEntityId).maybeSingle();
    if (error) throw error;
    defaultEntityName = asText(data?.name);
  }
  const labels = await publicEntityNames(context.organizationId, [defaultEntityId, ...appointments.map((item) => item.entityId)]);
  const visible=appointments.filter(a=>a.visible).map(a=>({...a,entityName:labels.get(a.entityId)||"Entidade"}));
  return {
    context, target, related, settings, preferences, bookingRule,canChange,
    appointments:visible.filter(a=>a.appointmentDate>=start&&PILOT_ACTIVE_STATUSES.includes(a.status)),
    dateOptions,
    defaultEntityName: labels.get(defaultEntityId) || defaultEntityName,
    blocked: false as const,
  };
}

export async function GET(request: Request) {
  try {
    const data = await payload(request);
    if (!data) return NextResponse.json({ error: "Sessão de Consulente não encontrada." }, { status: 401 });
    if ("blocked" in data && data.blocked) return NextResponse.json({ error: "O autoagendamento de Consulentes ainda não está liberado." }, { status: 403 });
    if ("unauthorized" in data && data.unauthorized) return NextResponse.json({ error: "Pessoa não vinculada ao contato responsável." }, { status: 403 });
    if (!("target" in data)) return NextResponse.json({ error: "Consulta indisponível." }, { status: 500 });
    return NextResponse.json({
      ok: true, profile: { personId: data.context.personId, fullName: data.context.fullName, whatsapp: data.context.whatsapp, email: data.context.email },
      preferences: { openUpcomingOnLogin: data.preferences.consulenteOpenUpcomingOnLogin, defaultEntityChangedAt:data.preferences.defaultEntityChangedAt },
      bookingRule: data.bookingRule,
      defaultEntity: { id: data.bookingRule.defaultEntityId, name: data.defaultEntityName },
      dates: data.dateOptions,
      relatedPeople: data.related,
      incomingLinks: await incomingLinkRequests(data.context.organizationId, data.context.personId),
      targetPerson: { personId: data.target.personId, fullName: data.target.fullName },
      appointments: data.appointments, canChange:data.canChange,
    });
  } catch (error) {
    console.error("[TUCXA Consulente piloto GET]", error);
    return NextResponse.json({ error: "Não foi possível carregar seus agendamentos." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const context = await currentPilotConsulente(request);
    if (!context) return NextResponse.json({ error: "Sessão de Consulente não encontrada." }, { status: 401 });
    const settings = await loadPilotSettings(context.organizationId);
    if (!settings.selfServiceEnabled || settings.rolloutStage === "reception")
      return NextResponse.json({ error: "O autoagendamento de Consulentes ainda não está liberado." }, { status: 403 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = asText(body.action);
    if(action==="doc57-history"){
      // Use only current links. Never trust a list of people supplied by the browser.
      const people=/^\d{11}$/.test(normalizeBrazilPhone(context.whatsapp))
        ? (await linkedPeople(context.organizationId,context.personId)).filter(p=>p.personId&&!p.pending):[];
      const ids=[context.personId,...people.map(p=>p.personId)];
      const today=todayInSaoPaulo();
      const rows=[];
      for(let offset=0;offset<ids.length;offset+=50){
        const group=ids.slice(offset,offset+50);
        for(let page=0;;page+=300){
          const {data,error}=await supabaseAdmin.from("oh_consulente_appointments")
            .select("id,person_id,scheduled_by_person_id,entity_id,appointment_date,metadata")
            .eq("organization_id",context.organizationId).in("person_id",group)
            .gte("appointment_date",HISTORY_START).lte("appointment_date",today)
            .order("appointment_date").order("id").range(page,page+299);
          if(error)throw error;
          rows.push(...data.filter(r=>!isArchived(r.metadata)));
          if(data.length<300)break;
        }
      }
      const names=await publicEntityNames(context.organizationId,rows.map(r=>asText(r.entity_id)));
      return NextResponse.json({ok:true,summaries:summarize(context,people,rows,names,today)},{headers:{"Cache-Control":"private, no-store"}});
    }


    if(["cancel","move","default"].includes(action)){
      const person=asText(body.targetPersonId);
      const entity=asText(body.entityId);
      const destination=asText(body.destination);
      if(!person||!entity||body.confirm!==true)return NextResponse.json({error:"Confirme a operação."},{status:400});
      const url=new URL(request.url);
      url.searchParams.set("targetPersonId",person);
      const current=await payload(new Request(url,{headers:request.headers}));
      if(!current||!("dateOptions" in current)||!current.dateOptions)
        return NextResponse.json({error:"Acesso não autorizado."},{status:403});
      const item=current.appointments.find(a=>a.id===body.appointmentId&&a.entityId===entity&&a.appointmentDate===body.original&&a.editable);
      const day=current.dateOptions.find(d=>d.date===destination);
      if(action==="default" ? !current.canChange||!day?.alternatives.some(e=>e.id===entity) :
        !item || (action==="move"&&(!day?.movable.includes(entity)||destination===item.appointmentDate)))
        return NextResponse.json({error:"A disponibilidade ou a permissão mudou. Atualize o painel."},{status:409});
      const token=createConfirmationToken();
      const {data:order,error}=await supabaseAdmin.rpc("oh_doc56_manage",{
        org:context.organizationId,actor:context.personId,person,op:action,entity,
        appt:item?.id||null,original:item?.appointmentDate||null,destination:action==="move"?destination:null,
        token_hash:confirmationTokenHash(token),deadline:action==="move"?confirmationDeadlineIso(destination,settings.confirmationCutoff):null
      });
      if(error)return NextResponse.json({error:ag62Message(error.message)||"Não foi possível concluir. Atualize o painel e confira a reserva."},{status:409});
      if(process.env.VERCEL_ENV==="production"&&process.env.TUCXA_AG67_HML!=="1"&&item){
        try{
        if(action==="cancel")await sendTucxaCancellationReceptionNotice(context.organizationId,item.id).catch(()=>false);
        if(action==="move"){
          const details=["Reagendamento TUCXA",current.target.fullName,item.entityName,item.appointmentDate+" → "+destination].join("\n");
          const link=buildTucxaConfirmationUrl(token);
          await Promise.allSettled([
            sendTucxaReceptionEventNotice({organizationId:context.organizationId,eventId:crypto.randomUUID(),kind:"reschedule",details}),
            ag59EmailAddress(context.organizationId,person).then(email=>email?sendTucxaAppointmentEventEmail(email,"reschedule",details+"\n"+link):false),
            process.env.TUCXA_AG30_RESCHEDULE_WHATSAPP_ENABLED==="true"&&recipientFor(context.organizationId,person).then(r=>
              sendTucxaAppointmentWhatsapp({kind:"reschedule",fullName:current.target.fullName,whatsapp:r.phone,appointmentDate:destination,entityName:item.entityName,confirmationUrl:link,appointmentOrder:communicationOrder(settings.serviceOrderMode,order)}))
          ]);
        }
        }catch{console.error("[Doc56] Falha de aviso após salvar operação");}
      }
      return NextResponse.json({ok:true,message:action==="cancel"?"Agendamento cancelado.":action==="move"?"Reagendamento realizado. Confira a nova data.":"Entidade padrão alterada. A vaga ainda precisa ser agendada."});
    }
    if(action==="change-default-entity"){
      const id=asText(body.entityId);
      if(!/^[0-9a-f-]{36}$/i.test(id))return NextResponse.json({error:"Escolha a nova Entidade padrão."},{status:400});
      const {data,error}=await supabaseAdmin.rpc("oh_ag62_change_default",{p_org:context.organizationId,p_id:context.personId,p_entity:id});
      if(error)return NextResponse.json({error:ag62Message(error.message)||"Não foi possível alterar a Entidade. Atualize o cadastro."},{status:409});
      return NextResponse.json({ok:true,message:"Entidade padrão alterada para "+String(data)+". Esta troca única ficou registrada."});
    }
    if (action === "save-settings") {
      await savePilotPersonPreferences(context.organizationId, context.personId, { consulenteOpenUpcomingOnLogin: body.openUpcomingOnLogin !== false });
      return NextResponse.json({ ok: true, message: "Configuração salva." });
    }

    if (action === "update-profile") {
      const fullName = asText(body.fullName);
      const whatsapp = normalizeBrazilPhone(body.whatsapp);
      const email = asText(body.email).toLowerCase();
      if (!fullName || whatsapp.length < 10 || !ag63ValidEmail(email))
        return NextResponse.json({ error: "Confira nome, WhatsApp e e-mail." }, { status: 400 });
      const { error } = await supabaseAdmin.from("oh_people").update({
        full_name: fullName, whatsapp, notification_email: email || null, updated_at: new Date().toISOString(),
      }).eq("organization_id", context.organizationId).eq("id", context.personId);
      if (error) throw error;
      return NextResponse.json({ ok: true, message: "Dados pessoais atualizados." });
    }

    if (action === "request-link") {
      const fullName = asText(body.fullName).replace(/\s+/g, " ");
      const whatsappRaw = asText(body.whatsapp);
      const whatsapp = whatsappRaw ? normalizeBrazilPhone(whatsappRaw) : "";
      const relationship = asText(body.relationship);
      const firstTime = body.firstTime === true;
      const usualEntity = asText(body.usualEntity);
      if (fullName.length < 3 || fullName.length > 160 || !relationship || relationship.length > 80 ||
          (whatsappRaw && !/^\d{11}$/.test(whatsapp)) || (!firstTime && !usualEntity)) {
        return NextResponse.json({ error: "Informe nome completo, relação, WhatsApp válido (se possuir) e Entidade habitual quando não for Primeira Vez." }, { status: 400 });
      }
      const { count, error: countError } = await supabaseAdmin.from("oh_tucxa_link_requests")
        .select("id", { count: "exact", head: true }).eq("organization_id", context.organizationId)
        .eq("requester_person_id", context.personId).eq("status", "pending");
      if (countError) throw countError;
      if ((count || 0) >= 3) return NextResponse.json({ error: "Há solicitações pendentes. Aguarde a Recepção antes de enviar outras." }, { status: 429 });
      const { data: requestRow, error: insertError } = await supabaseAdmin.from("oh_tucxa_link_requests")
        .insert({ organization_id: context.organizationId, requester_person_id: context.personId,
          requested_name: fullName, requested_whatsapp: whatsapp || null,
          relationship, first_time: firstTime, usual_entity: usualEntity || null }).select("id").single();
      if (insertError) throw insertError;
      await sendTucxaReceptionEventNotice({ organizationId: context.organizationId, eventId: asText(requestRow.id),
        kind: "link_request", details: ["Solicitação de vínculo - TUCXA", `Solicitante: ${context.fullName}`,
          `Pessoa: ${fullName}`, `WhatsApp: ${whatsapp || "Sem WhatsApp"}`, `Relação: ${relationship}`,
          `Primeira vez: ${firstTime ? "Sim" : "Não"}`, usualEntity ? `Entidade habitual: ${usualEntity}` : "",
          `Protocolo: ${requestRow.id}`].filter(Boolean).join("\n") });
      return NextResponse.json({ ok: true, requestId: requestRow.id });
    }

    // AG28: vínculo e cadastro de terceiros são exclusivos da Recepção.
    // A pessoa logada pode apenas reservar para IDs já vinculados e ativos.
    if (["lookup-whatsapp", "register-dependent", "decide-link-request"].includes(action)) {
      return NextResponse.json({ error: "Para incluir ou alterar pessoas vinculadas, procure a Recepção do TUCXA." }, { status: 403 });
    }

    if (action === "book") {
      const appointmentDate = asText(body.appointmentDate);
      const entityId = asText(body.entityId);
      const requestedPersonId = asText(body.targetPersonId);
      if (!appointmentDate || !entityId) return NextResponse.json({ error: "Escolha data e Entidade." }, { status: 400 });
      const resolved = await resolveTarget(context, requestedPersonId);
      if (!resolved) return NextResponse.json({ error: "Pessoa não vinculada ao responsável." }, { status: 403 });
      const target = resolved.target;
      const validDates = await loadPilotDates(context.organizationId, settings.daysAhead);
      if (!validDates.some((date) => date.date === appointmentDate))
        return NextResponse.json({ error: "Data não permitida no calendário de atendimentos." }, { status: 409 });
      const rule = await resolvePilotConsulenteBookingRule(context.organizationId, target.personId);
      const entities = await loadPilotDay(context.organizationId, appointmentDate);
      const entity = entities.find((item) => item.id === entityId && item.isAvailable && item.available > 0);
      if (!entity) return NextResponse.json({ error: "Esta Entidade não possui vaga na data selecionada." }, { status: 409 });
      if (rule.mode === "first_time_only") {
        if (!isPilotFirstTimeEntity(entity) || (rule.defaultEntityId && entity.id !== rule.defaultEntityId)) return NextResponse.json({ error: ag67FirstBooking(target.fullName) }, { status: 409 });
      } else {
        if (isPilotFirstTimeEntity(entity)) return NextResponse.json({ error: "Primeira Vez não pode ser escolhida neste atendimento." }, { status: 409 });
        if (entity.id !== rule.defaultEntityId) {
          const { data: permitted, error: permissionError } = await supabaseAdmin.from("oh_spiritual_entities")
            .select("pilot_allows_nondefault_booking")
            .eq("organization_id", context.organizationId).eq("id", entity.id).maybeSingle();
          if (permissionError) throw permissionError;
          if (permitted?.pilot_allows_nondefault_booking !== true)
            return NextResponse.json({ error: "Esta Entidade não permite agendamento fora da Entidade padrão." }, { status: 409 });
        }
      }
      if (isPilotFirstTimeEntity(entity) && await personHasUsedPilotFirstTimeEntity(context.organizationId, target.personId))
        return NextResponse.json({ error: "Esta pessoa já foi atendida em Primeira Vez." }, { status: 409 });
      const today = todayInSaoPaulo();
      const alreadyBooked = await loadPilotAppointments(context.organizationId, today, appointmentDate, target.personId);
      const activeBookings = alreadyBooked.filter((item) => !item.archived && item.appointmentDate === appointmentDate && PILOT_ACTIVE_STATUSES.includes(item.status));
      if (activeBookings.some((item) => item.entityId === entity.id))
        return NextResponse.json({ error: "A pessoa ja possui uma reserva ativa com esta mesma Entidade na data." }, { status: 409 });
      if (activeBookings.length >= 2)
        return NextResponse.json({ error: "O limite e de dois agendamentos por pessoa e data, sempre com Entidades diferentes." }, { status: 409 });
      if (activeBookings.length > 0) {
        // AG31: verifica a permissao em qualquer UMA das duas Entidades,
        // inclusive quando a Entidade autorizada foi agendada primeiro.
        const ids = [...new Set([entity.id, ...activeBookings.map((item) => item.entityId)])];
        const { data: permissions, error: permissionError } = await supabaseAdmin.from("oh_spiritual_entities")
          .select("id,pilot_allows_same_day_booking").eq("organization_id", context.organizationId)
          .in("id", ids);
        if (permissionError) throw permissionError;
        if (!(permissions ?? []).some((item) => item.pilot_allows_same_day_booking === true))
          return NextResponse.json({ error: "Para dois atendimentos na mesma data, pelo menos uma das Entidades deve estar autorizada; as Entidades devem ser diferentes." }, { status: 409 });
      }
      const token = createConfirmationToken();
      const deadline = confirmationDeadlineIso(appointmentDate, settings.confirmationCutoff);
      const delivery=await recipientFor(context.organizationId,target.personId);
      const { data: reservationData, error: reservationError } = await supabaseAdmin.rpc("oh_tucxa_pilot_reserve_appointment", {
        p_organization_id: context.organizationId, p_person_id: target.personId, p_entity_id: entity.id,
        p_appointment_date: appointmentDate, p_scheduled_by_person_id: context.personId,
        p_booking_channel: "consulente_piloto", p_consulente_name: target.fullName,
        p_whatsapp: delivery.phone,
        p_email: (target.email || context.email) || null, p_notes: null,
        p_confirmation_token_hash: confirmationTokenHash(token), p_confirmation_expires_at: deadline,
        p_appointment_time: settings.appointmentTime,
      });
      if (reservationError) {
        const mapped = pilotReservationError(reservationError);
        return NextResponse.json({ error: mapped.message }, { status: mapped.status });
      }
      const reservation = (Array.isArray(reservationData) ? reservationData[0] : reservationData) as { appointment_id?: string; confirmed_order?: number } | null;
      if (!reservation?.appointment_id) throw new Error("Reserva criada sem identificador.");
      if (target.personId !== context.personId) {
        const related = resolved.related.find((person) => person.personId === target.personId);
        // WhatsApp proprio tem prioridade; responsavel recebe somente quando nao ha proprio.
        const recipientPhone = delivery.phone;
        const { error: relationError } = await supabaseAdmin.from("oh_consulente_appointments")
          .update({ notification_contact_type: target.whatsapp ? "consulente" : "alternate",
            source_contact_person_id: context.personId,
            notification_contact_name: delivery.recipient_name,
            notification_contact_whatsapp: recipientPhone || null,
            notification_contact_relationship: related?.relationship || "Pessoa vinculada",
            updated_at: new Date().toISOString() })
          .eq("organization_id", context.organizationId).eq("id", reservation.appointment_id)
          .eq("person_id", target.personId);
        if (relationError) console.error("[TUCXA AG24 contato responsavel]", relationError);
      }
      if (isPilotFirstTimeEntity(entity)) {
        await markPilotFirstTimeAppointment(context.organizationId, reservation.appointment_id, {
          id: entity.id, name: entity.name.replace(/\s*\([^)]*\)\s*$/, "").trim() || "Primeira Vez",
        });
      } else {
        await closePreviousPilotFirstTimeIndicators(context.organizationId, target.personId, reservation.appointment_id);
      }
      // AG26: cada consulente com WhatsApp proprio recebe o link individual.
      const link = buildTucxaConfirmationUrl(token);
      const recipientPhone = delivery.phone;
      const recipientName = delivery.recipient_name;
      const dispatch = process.env.VERCEL_ENV==="production" && process.env.TUCXA_AG67_HML!=="1" && recipientPhone ? await sendTucxaAppointmentWhatsapp({
        kind: "confirmation", fullName: firstTwoPersonNames(target.fullName), recipientName,
        whatsapp: recipientPhone, appointmentDate, entityName: entity.displayName || entity.name,
        confirmationUrl: link, appointmentOrder: communicationOrder(settings.serviceOrderMode, reservation.confirmed_order),
        individualNotice: TUCXA_INDIVIDUAL_NOTICE,
      }) : { sent: false, provider: "disabled" as const, error: "WhatsApp não informado." };
      if (dispatch.sent) {
        await supabaseAdmin.from("oh_consulente_appointments")
          .update({ confirmation_sent_at: new Date().toISOString(), confirmation_channel: "whatsapp_botconversa", updated_at: new Date().toISOString() })
          .eq("id", reservation.appointment_id);
        void sendTucxaAppointmentAuditEmail({
          event: "WhatsApp de confirmação enviado", consulenteName: target.fullName,
          appointmentDate, entityName: entity.displayName || entity.name,
          message: appointmentConfirmationMessage({ fullName: target.fullName, appointmentDate,
            entityName: entity.displayName || entity.name, order: communicationOrder(settings.serviceOrderMode, reservation.confirmed_order), confirmationUrl: link }),
        });
      }
      if(process.env.VERCEL_ENV==="production"&&process.env.TUCXA_AG67_HML!=="1")await sendAg59Email(context.organizationId, target.personId, "confirmation", appointmentConfirmationMessage({
        fullName: target.fullName, appointmentDate, entityName: entity.displayName || entity.name,
        order: communicationOrder(settings.serviceOrderMode, reservation.confirmed_order), confirmationUrl: link,
      })).catch(() => false);
      if(process.env.VERCEL_ENV==="production"&&process.env.TUCXA_AG67_HML!=="1")await sendNewBookingReceptionNotices({ organizationId: context.organizationId,
        appointmentId: reservation.appointment_id, fullName: target.fullName,
        appointmentDate, entityName: entity.displayName || entity.name, confirmationUrl: link, appointmentOrder: Number(reservation.confirmed_order) });
      return NextResponse.json({ ok: true, appointmentId: reservation.appointment_id,
        message: `Agendamento realizado para ${target.fullName} em ${appointmentDate}.` });
    }
    return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  } catch (error) {
    const emailError = ag63Error(error);
    if (emailError) return NextResponse.json({ error: emailError.message }, { status: emailError.status });
    console.error("[TUCXA Consulente piloto POST]", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível concluir a operação." }, { status: 500 });
  }
}
