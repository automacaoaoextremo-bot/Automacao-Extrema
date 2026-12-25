import { NextResponse } from "next/server";
import { currentPilotReception, loadPilotDates, loadPilotSettings, todayInSaoPaulo } from "@/lib/organizacao-em-harmonia/tucxa-appointment-pilot";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { tucxaExcessAuthorizationLabel } from "@/lib/organizacao-em-harmonia/tucxa-appointment-reception-summary";
import { POST as pilotPost } from "../route";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });
const text = (v: unknown) => typeof v === "string" ? v.trim() : "";
const normalize = (v: unknown) => text(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const uuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const validDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const record = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const batch = 500;
const maxRows = 50000;

export async function GET(request: Request) {
  try {
    const context = await currentPilotReception(request);
    if (!context?.canManage) return json({ error: "Acesso não autorizado." }, 403);
    const p = new URL(request.url).searchParams;
    // Explicit active Recepção function only (AG36B resolves reception before coordination).
    const canReception = context.excessRole === "recepcao";
    if (p.get("access") === "1") return json({ canReception });
    if (p.get("manage") === "1" && !canReception) return json({ error: "Somente Recepção." }, 403);
    const from = text(p.get("from")), to = text(p.get("to"));
    const person = normalize(p.get("person")), entity = text(p.get("entity"));
    if ((from && !validDate(from)) || (to && !validDate(to)) || (from && to && from > to) || (entity && !uuid(entity))) {
      return json({ error: "Filtros inválidos." }, 400);
    }
    const rows: { id: string; personId: string; name: string; entityId: string; date: string; created: string; status: string; arrival: string; priority: number; forwarded: boolean; archived: boolean; archiveReason: string; firstTime: boolean; excess: string }[] = [];
    const entities: { id: string; name: string; monday: number; tuesday: number }[] = [];
    for (let start = 0; ; start += batch) {
      const { data, error } = await supabaseAdmin.from("oh_spiritual_entities").select("id,name,pilot_display_order,pilot_display_order_monday,pilot_display_order_tuesday")
        .eq("organization_id", context.organizationId).order("id").range(start, start + batch - 1);
      if (error) throw error;
      entities.push(...(data ?? []).map(e => ({ id: text(e.id), name: text(e.name), monday: Number(e.pilot_display_order_monday ?? e.pilot_display_order ?? 1000), tuesday: Number(e.pilot_display_order_tuesday ?? e.pilot_display_order ?? 1000) })));
      if ((data ?? []).length < batch) break;
      if (start + batch >= maxRows) return json({ error: "Limite de entidades atingido." }, 413);
    }
    if (p.get("catalog") === "1"){
      const org=context.organizationId;
      const plan=await loadPilotDates(org,(await loadPilotSettings(org)).daysAhead);
      const dates=new Set(plan.map(d=>d.date));
      for(let offset=0;;offset+=batch){
        const r=await supabaseAdmin.from("oh_consulente_appointments").select("appointment_date")
          .eq("organization_id",org).order("appointment_date").order("id").range(offset,offset+batch-1);
        if(r.error)throw r.error;
        for(const row of r.data)if(validDate(text(row.appointment_date)))dates.add(text(row.appointment_date));
        if(r.data.length<batch)break;
      }
      return json({dates:[...dates].sort(),entities:entities.sort((a,b)=>a.name.localeCompare(b.name,"pt-BR"))});
    }
    for (let start = 0; ; start += batch) {
      let query = supabaseAdmin.from("oh_consulente_appointments")
        .select("id,person_id,entity_id,consulente_name,appointment_date,created_at,status,arrival_status,priority_order,forwarded_at,metadata")
        .eq("organization_id", context.organizationId).order("appointment_date").order("id");
      if (from) query = query.gte("appointment_date", from);
      if (to) query = query.lte("appointment_date", to);
      if (entity) query = query.eq("entity_id", entity);
      const { data, error } = await query.range(start, start + batch - 1);
      if (error) throw error;
      const ids = [...new Set((data ?? []).map(r => text(r.person_id)).filter(uuid))];
      const currentNames = new Map<string, string>();
      for (let i = 0; i < ids.length; i += 100) {
        const { data: people, error: peopleError } = await supabaseAdmin.from("oh_people")
          .select("id,full_name").eq("organization_id", context.organizationId).in("id", ids.slice(i, i + 100));
        if (peopleError) throw peopleError;
        for (const p of people ?? []) currentNames.set(text(p.id), text(p.full_name));
      }
      for (const r of data ?? []) {
        const name = currentNames.get(text(r.person_id)) || text(r.consulente_name);
        if (person && !normalize(name).includes(person) && !normalize(r.consulente_name).includes(person)) continue;
        const meta = record(r.metadata);
        const archive = record(meta.ag38Exclusion);
        rows.push({ id: text(r.id), personId: text(r.person_id), name, entityId: text(r.entity_id),
          date: text(r.appointment_date), created: text(r.created_at), status: text(r.status), arrival: text(r.arrival_status),
          priority: Number(r.priority_order) || 0, forwarded: Boolean(r.forwarded_at), archived: Boolean(archive.at),
          archiveReason: text(archive.reason), firstTime: meta.firstTimeClassificationCorrected !== true && (meta.firstTimeAppointment === true || meta.firstTimeIndicatorActive === true),
          excess: tucxaExcessAuthorizationLabel(meta) });
      }
      if ((data ?? []).length < batch) break;
      if (start + batch >= maxRows) return json({ error: "Consulta muito extensa. Reduza o período para evitar resultados incompletos." }, 413);
    }
    return json({ rows, entities: entities.sort((a,b) => a.name.localeCompare(b.name, "pt-BR")), canReception });
  } catch (error) {
    console.error("[AG38 historico]", error);
    return json({ error: "Não foi possível consultar o histórico." }, 500);
  }
}

const allowed = new Set(["reschedule-options", "reschedule-appointment", "entity-change-options", "change-entity", "cancel", "set-service-priority", "mark-arrival"]);
export async function POST(request: Request) {
  try {
    const context = await currentPilotReception(request);
    if (context?.excessRole !== "recepcao") return json({ error: "Somente Recepção." }, 403);
    const body = record(await request.clone().json().catch(() => null));
    const action = text(body.action), id = text(body.appointmentId);
    if (!uuid(id)) return json({ error: "Agendamento inválido." }, 400);
    if (action === "archive") {
      const reason = text(body.reason);
      if (!reason || reason.length > 500 || body.confirmation !== "EXCLUIR") return json({ error: "Informe motivo (até 500 caracteres) e confirme a exclusão." }, 400);
      const { error } = await supabaseAdmin.rpc("oh_tucxa_ag38_archive_appointment", { p_organization_id: context.organizationId, p_appointment_id: id, p_actor_person_id: context.personId, p_reason: reason });
      if (error) {
        if (error.message.includes("AG38_FORBIDDEN")) return json({ error: "Somente Recepção." }, 403);
        if (error.message.includes("AG38_NOT_FOUND")) return json({ error: "Agendamento não localizado." }, 404);
        if (error.message.includes("AG38_BLOCKED")) return json({ error: "Agendamento já excluído, com chegada, encaminhado ou em data finalizada. Nenhuma alteração realizada." }, 409);
        throw error;
      }
      return json({ ok: true, message: "Exclusão lógica registrada. Histórico preservado." });
    }
    if (!allowed.has(action) || (action === "entity-change-options" && body.mode === "bulk")) return json({ error: "Ação não permitida." }, 400);
    const { data, error } = await supabaseAdmin.from("oh_consulente_appointments")
      .select("id,status,metadata,appointment_date,arrival_status,forwarded_at").eq("organization_id", context.organizationId).eq("id", id).maybeSingle();
    if (error) throw error;
    if (!data) return json({ error: "Agendamento não localizado." }, 404);
    if (data.status === "cancelado" || record(record(data.metadata).ag38Exclusion).at) return json({ error: "Agendamento cancelado ou excluído." }, 409);
    const mutation = action !== "reschedule-options" && action !== "entity-change-options";
    if (mutation) {
      const { data: closures, error: closureError } = await supabaseAdmin.from("oh_tucxa_pilot_day_closures")
        .select("stage").eq("organization_id", context.organizationId).eq("appointment_date", data.appointment_date).limit(1);
      if (closureError) throw closureError;
      if (closures?.length) return json({ error: "Data finalizada. Registros operacionais protegidos." }, 409);
      if (action === "cancel" && (data.arrival_status === "arrived" || data.forwarded_at || data.status === "concluido")) return json({ error: "Atendimento com chegada, encaminhado ou concluído não pode ser cancelado nesta tela." }, 409);
      if (action === "mark-arrival" && body.arrivalStatus === "absent" && text(data.appointment_date) > todayInSaoPaulo()) return json({ error: "Não é possível registrar ausência em data futura." }, 409);
    }
    return await pilotPost(request);
  } catch (error) {
    console.error("[AG38 operacao]", error);
    return json({ error: "Não foi possível concluir a operação. Consulte novamente antes de repetir." }, 500);
  }
}
