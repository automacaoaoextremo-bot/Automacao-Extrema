import { NextResponse } from "next/server";
import { sendTucxaCancellationReceptionNotice } from "@/lib/organizacao-em-harmonia/tucxa-reception-event-notice";
import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  addDaysIso,
  closePreviousPilotFirstTimeIndicators,
  confirmationDeadlineIso,
  currentPilotConsulente,
  expirePastPilotConfirmations,
  isPastConfirmationDeadline,
  loadPilotAppointments,
  loadPilotDates,
  loadPilotDay,
  loadPilotPersonPreferences,
  isPilotFirstTimeEntity,
  loadPilotSettings,
  markPilotFirstTimeAppointment,
  personHasUsedPilotFirstTimeEntity,
  pilotReservationError,
  resolvePilotConsulenteBookingRule,
  savePilotPersonPreferences,
  todayInSaoPaulo,
} from "@/lib/organizacao-em-harmonia/tucxa-appointment-pilot";

export const dynamic = "force-dynamic";

function asText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function hourList(value: unknown) {
  const source = Array.isArray(value) ? value : asText(value).split(/[;,\s]+/);
  const parsed = source
    .map((item) => Number(item))
    .filter((item) => Number.isFinite(item) && item > 0 && item <= 720)
    .map((item) => Math.round(item));
  return Array.from(new Set(parsed)).sort((a, b) => b - a).slice(0, 8);
}

function requestId() {
  return crypto.randomUUID().slice(0, 8);
}

async function buildPayload(context: NonNullable<Awaited<ReturnType<typeof currentPilotConsulente>>>, selectedDate?: string) {
  await expirePastPilotConfirmations(context.organizationId, context.personId);
  const settings = await loadPilotSettings(context.organizationId);
  const dates = await loadPilotDates(context.organizationId, settings.daysAhead);
  const selected = dates.some((item) => item.date === selectedDate) ? selectedDate! : dates[0]?.date || todayInSaoPaulo();
  const matrixDates = dates.slice(0, 16);
  const [rawEntities, appointments, preferences, bookingRule, rawMatrixEntities] = await Promise.all([
    loadPilotDay(context.organizationId, selected),
    loadPilotAppointments(context.organizationId, todayInSaoPaulo(), addDaysIso(todayInSaoPaulo(), settings.daysAhead), context.personId),
    loadPilotPersonPreferences(context.organizationId, context.personId),
    resolvePilotConsulenteBookingRule(context.organizationId, context.personId),
    Promise.all(matrixDates.map(async (item) => ({ date: item.date, label: item.label, entities: await loadPilotDay(context.organizationId, item.date) }))),
  ]);

  const filterEntities = (items: Awaited<ReturnType<typeof loadPilotDay>>) => {
    if (bookingRule.mode === "first_time_only") return items.filter((item) => isPilotFirstTimeEntity(item));
    if (bookingRule.mode === "awaiting_default_entity") return [];
    return items;
  };

  const entities = filterEntities(rawEntities);
  const calendar = rawMatrixEntities.map((item) => ({ ...item, entities: filterEntities(item.entities) }));
  return { settings, dates, selectedDate: selected, entities, appointments: appointments.filter((item) => !item.archived), preferences, bookingRule, calendar };
}

export async function GET(request: Request) {
  const code = requestId();
  try {
    const context = await currentPilotConsulente(request);
    if (!context) return NextResponse.json({ error: "Sua sessão expirou ou este acesso não pertence a um Filho de Fora/Consulente.", requestId: code }, { status: 401 });
    const date = asText(new URL(request.url).searchParams.get("date"));
    return NextResponse.json({
      ok: true,
      profile: { fullName: context.fullName },
      ...(await buildPayload(context, date)),
    });
  } catch (error) {
    console.error("[TUCXA piloto consulente GET]", { requestId: code, error });
    return NextResponse.json({ error: "Não foi possível carregar seus agendamentos.", requestId: code }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const code = requestId();
  try {
    const context = await currentPilotConsulente(request);
    if (!context) return NextResponse.json({ error: "Sua sessão expirou. Entre novamente.", requestId: code }, { status: 401 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = asText(body.action);
    const settings = await loadPilotSettings(context.organizationId);

    if (action === "book") {
      if (!settings.selfServiceEnabled) {
        return NextResponse.json({
          error: "Nesta etapa do piloto, os agendamentos são feitos pela Recepção. Aguarde a mensagem no WhatsApp para confirmar sua presença.",
          requestId: code,
        }, { status: 403 });
      }

      let entityId = asText(body.entityId);
      const appointmentDate = asText(body.appointmentDate);
      const notes = asText(body.notes);
      const bookingRule = await resolvePilotConsulenteBookingRule(context.organizationId, context.personId);
      const preferences = await loadPilotPersonPreferences(context.organizationId, context.personId);

      if (!appointmentDate) return NextResponse.json({ error: "Escolha a data do atendimento.", requestId: code }, { status: 400 });
      if (bookingRule.mode === "awaiting_default_entity") {
        return NextResponse.json({
          error: "Sua Entidade padrão ainda não está definida. Nesta fase, fale com a Recepção para confirmar a Entidade antes de fazer um novo agendamento.",
          requestId: code,
        }, { status: 409 });
      }

      if (bookingRule.mode === "default_entity") {
        if (!preferences.allowDifferentEntity) entityId = bookingRule.defaultEntityId;
        if (preferences.allowDifferentEntity && !entityId) entityId = bookingRule.defaultEntityId;
      }

      const dayEntities = await loadPilotDay(context.organizationId, appointmentDate);
      if (bookingRule.mode === "first_time_only") {
        const firstTimeEntity = dayEntities.find((item) => isPilotFirstTimeEntity(item));
        if (!firstTimeEntity?.id) {
          return NextResponse.json({ error: "A Entidade Primeira Vez não está disponível nesta data.", requestId: code }, { status: 409 });
        }
        if (entityId && entityId !== firstTimeEntity.id) {
          return NextResponse.json({ error: "Seu primeiro agendamento deve ser realizado somente com a Entidade Primeira Vez.", requestId: code }, { status: 409 });
        }
        entityId = firstTimeEntity.id;
      }

      if (!entityId) return NextResponse.json({ error: "Escolha a Entidade.", requestId: code }, { status: 400 });
      if (bookingRule.mode === "default_entity") {
        const { data: passeRows, error: passeError } = await supabaseAdmin.from("oh_spiritual_entities").select("id,name,slug").eq("organization_id", context.organizationId).eq("active", true);
        if (passeError) throw passeError;
        const passeIds = new Set((passeRows ?? []).filter((item) => /passe/i.test(`${asText(item.name)} ${asText(item.slug)}`)).map((item) => asText(item.id)));
        if (entityId !== bookingRule.defaultEntityId && !passeIds.has(entityId)) {
          return NextResponse.json({ error: "Para seu próprio atendimento, escolha sua Entidade padrão ou Passe.", requestId: code }, { status: 409 });
        }
      }

      const deadline = confirmationDeadlineIso(appointmentDate, settings.confirmationCutoff);
      if (isPastConfirmationDeadline(deadline)) {
        return NextResponse.json({ error: `O prazo de confirmação desta data encerrou às ${settings.confirmationCutoff}. Escolha outra data.`, requestId: code }, { status: 409 });
      }
      const entity = dayEntities.find((item) => item.id === entityId);
      if (!entity) return NextResponse.json({ error: "A Entidade não está prevista para esta data.", requestId: code }, { status: 409 });
      if (!entity.isAvailable || entity.available < 1) return NextResponse.json({ error: entity.suspendedReason || "Não há vagas para esta Entidade.", requestId: code }, { status: 409 });

      const firstTimeBooking = isPilotFirstTimeEntity(entity);
      if (firstTimeBooking && await personHasUsedPilotFirstTimeEntity(context.organizationId, context.personId)) {
        return NextResponse.json({ error: "Você já possui um atendimento de Primeira Vez registrado e não pode utilizar esta Entidade novamente.", requestId: code }, { status: 409 });
      }

      const { data, error } = await supabaseAdmin.rpc("oh_tucxa_pilot_reserve_appointment", {
        p_organization_id: context.organizationId,
        p_person_id: context.personId,
        p_entity_id: entityId,
        p_appointment_date: appointmentDate,
        p_scheduled_by_person_id: context.personId,
        p_booking_channel: "consulente_piloto",
        p_consulente_name: context.fullName,
        p_whatsapp: context.whatsapp || null,
        p_email: context.email || null,
        p_notes: notes || null,
        p_confirmation_token_hash: null,
        p_confirmation_expires_at: deadline,
        p_appointment_time: settings.appointmentTime,
      });
      if (error) throw error;
      const reservation = (Array.isArray(data) ? data[0] : data) as { appointment_id?: string; confirmed_order?: number; confirmed_capacity?: number; confirmed_status?: string } | null;
      if (!reservation?.appointment_id) throw new Error("Reserva criada sem identificador.");
      if (firstTimeBooking) {
        await markPilotFirstTimeAppointment(context.organizationId, reservation.appointment_id, {
          id: entity.id,
          name: entity.name.replace(/\s*\([^)]*\)\s*$/, "").trim() || "Primeira Vez",
        });
      } else {
        await closePreviousPilotFirstTimeIndicators(context.organizationId, context.personId, reservation.appointment_id);
      }
      return NextResponse.json({
        ok: true,
        appointment: {
          id: reservation.appointment_id,
          appointmentDate,
          appointmentTime: settings.appointmentTime,
          entityName: entity.name,
          order: Number(reservation.confirmed_order ?? 0) || null,
          status: reservation.confirmed_status || "solicitado",
          confirmationDeadline: deadline,
        },
        message: "Agendamento reservado. Agora confirme sua presença em Meus agendamentos.",
      });
    }

    if (action === "change-default-entity") {
      const newEntityId = asText(body.entityId);
      if (!newEntityId) return NextResponse.json({ error: "Escolha a nova Entidade padrão.", requestId: code }, { status: 400 });
      const current = await loadPilotPersonPreferences(context.organizationId, context.personId);
      if (!current.defaultEntityId) return NextResponse.json({ error: "Sua Entidade padrão ainda não foi definida pela Recepção.", requestId: code }, { status: 409 });
      if (current.defaultEntityChangedAt) return NextResponse.json({ error: "A troca única da Entidade padrão já foi utilizada.", requestId: code }, { status: 409 });
      if (newEntityId === current.defaultEntityId) return NextResponse.json({ error: "Escolha uma Entidade diferente da atual.", requestId: code }, { status: 400 });
      const { data: target, error: targetError } = await supabaseAdmin.from("oh_spiritual_entities").select("id,name").eq("organization_id", context.organizationId).eq("id", newEntityId).eq("active", true).maybeSingle();
      if (targetError) throw targetError; if (!target?.id) return NextResponse.json({ error: "Entidade não localizada.", requestId: code }, { status: 404 });
      const now = new Date().toISOString();
      const { error: prefError } = await supabaseAdmin.from("oh_tucxa_pilot_person_preferences").update({ default_entity_id: newEntityId, default_entity_changed_at: now, default_entity_changed_by_person_id: context.personId, updated_at: now }).eq("organization_id", context.organizationId).eq("person_id", context.personId);
      if (prefError) throw prefError;
      const { error: historyError } = await supabaseAdmin.from("oh_tucxa_default_entity_history").insert({ organization_id: context.organizationId, person_id: context.personId, previous_entity_id: current.defaultEntityId, new_entity_id: newEntityId, changed_by_person_id: context.personId, changed_at: now });
      if (historyError) throw historyError;
      return NextResponse.json({ ok: true, message: `Entidade padrão alterada para ${asText(target.name)}. Esta troca única ficou registrada.` });
    }

    if (action === "save-reminders") {
      const offsets = hourList(body.reminderOffsetsHours);
      await savePilotPersonPreferences(context.organizationId, context.personId, {
        reminderWhatsappEnabled: body.reminderWhatsappEnabled !== false,
        reminderOffsetsHours: offsets,
      });
      return NextResponse.json({ ok: true, message: "Preferências de lembretes atualizadas." });
    }

    if (action === "confirm") {
      const appointmentId = asText(body.appointmentId);
      if (!appointmentId) return NextResponse.json({ error: "Agendamento não informado.", requestId: code }, { status: 400 });
      const { data: appointment, error: appointmentError } = await supabaseAdmin
        .from("oh_consulente_appointments")
        .select("id, confirmation_expires_at, status")
        .eq("organization_id", context.organizationId)
        .eq("person_id", context.personId)
        .eq("id", appointmentId)
        .maybeSingle();
      if (appointmentError) throw appointmentError;
      if (!appointment?.id) return NextResponse.json({ error: "Agendamento não localizado.", requestId: code }, { status: 404 });
      const deadline = asText(appointment.confirmation_expires_at);
      if (deadline && isPastConfirmationDeadline(deadline)) {
        if (settings.autoCancelExpiredConfirmations) {
          const now = new Date().toISOString();
          await supabaseAdmin.from("oh_consulente_appointments").update({
            status: "cancelado",
            confirmation_status: "expired",
            cancelled_at: now,
            cancellation_reason: "Prazo de confirmação do piloto encerrado",
            updated_at: now,
          }).eq("id", appointment.id);
        }
        return NextResponse.json({ error: `O prazo de confirmação encerrou às ${settings.confirmationCutoff}. Fale com a Recepção.`, requestId: code }, { status: 410 });
      }
      const now = new Date().toISOString();
      const { error } = await supabaseAdmin.from("oh_consulente_appointments").update({ status: "confirmado", confirmation_status: "confirmed", confirmed_at: now, confirmation_channel: "painel_consulente", updated_at: now }).eq("id", appointment.id);
      if (error) throw error;
      return NextResponse.json({ ok: true, message: "Presença confirmada. Seu atendimento está reservado." });
    }

    if (action === "cancel") {
      const appointmentId = asText(body.appointmentId);
      if (!appointmentId) return NextResponse.json({ error: "Agendamento não informado.", requestId: code }, { status: 400 });
      const now = new Date().toISOString();
      const { data, error } = await supabaseAdmin
        .from("oh_consulente_appointments")
        .update({ status: "cancelado", confirmation_status: "declined", cancelled_at: now, cancellation_reason: "Cancelado pelo Filho de Fora/Consulente no piloto", updated_at: now })
        .eq("organization_id", context.organizationId)
        .eq("person_id", context.personId)
        .eq("id", appointmentId)
        .neq("status", "cancelado")
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data?.id) return NextResponse.json({ error: "Agendamento não localizado.", requestId: code }, { status: 404 });
      await sendTucxaCancellationReceptionNotice(context.organizationId, appointmentId);
      return NextResponse.json({ ok: true, message: "Agendamento cancelado e vaga liberada." });
    }

    return NextResponse.json({ error: "Ação não reconhecida.", requestId: code }, { status: 400 });
  } catch (error) {
    const friendly = pilotReservationError(error);
    if (friendly.status >= 500) console.error("[TUCXA piloto consulente POST]", { requestId: code, error });
    return NextResponse.json({ error: friendly.message, requestId: code }, { status: friendly.status });
  }
}
