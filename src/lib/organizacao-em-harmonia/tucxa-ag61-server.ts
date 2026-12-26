import { supabaseAdmin } from "@/lib/supabase-admin";
import { ag61Impact, type Ag61Impact } from "@/lib/organizacao-em-harmonia/tucxa-ag61";

export class Ag61Conflict extends Error {
  constructor(public readonly impact: Ag61Impact) {
    super(impact.blocked ? "Há consulentes sem entidade alternativa elegível. Resolva antes de inativar." :
      "Confirme a inativação e as alterações das entidades padrão.");
  }
}
export async function ag61IsTucxa(organizationId: string) {
  const {data,error} = await supabaseAdmin.from("oh_organizations").select("slug").eq("id",organizationId).maybeSingle();
  if (error) throw error;
  return data?.slug === "tucxa";
}
export async function ag61Preview(organizationId: string, entityId: string) {
  const {data,error} = await supabaseAdmin.rpc("oh_ag61_entity_impact",{p_org:organizationId,p_entity:entityId});
  if (error) throw error;
  const impact = ag61Impact(data);
  if (!impact) throw new Error("Não foi possível validar o impacto da entidade. Nenhuma alteração autorizada.");
  return impact;
}
export async function ag61Apply(args: {
  organizationId: string; entityId: string; actorId: string; source: "pilot"|"base-unica";
  patch: Record<string,unknown>; confirmation: unknown;
  pilotSync?: {schedule: {weekday: string; occurrence: number}[]; cavalinhoPersonId: string};
}) {
  const {data,error} = await supabaseAdmin.rpc("oh_ag61_apply_entity_change",{
    p_org:args.organizationId,p_entity:args.entityId,p_actor:args.actorId,p_source:args.source,
    p_patch:args.patch,p_confirm:typeof args.confirmation==="string" && /^[0-9a-f]{32}$/.test(args.confirmation) ? args.confirmation : null,
    p_pilot_sync:args.pilotSync ?? null,
  });
  if(error) throw error;
  if(data?.ok===true && Number.isSafeInteger(data.quantity) && data.quantity>=0) {
    return {quantity:Number(data.quantity),futureAppointments:Number(data.futureAppointments)||0};
  }
  const impact=ag61Impact(data?.impact);
  if(impact) throw new Ag61Conflict(impact);
  throw new Error("Retorno inesperado na inativação. Consulte o cadastro antes de repetir.");
}
export function ag61ResultMessage(quantity:number,futureAppointments:number) {
  return (quantity ? ` ${quantity} entidade(s) padrão atualizada(s).` : " Nenhuma entidade padrão precisou ser alterada.") +
    (futureAppointments ? ` ${futureAppointments} agendamento(s) de hoje/futuros foram preservados; confira a agenda.` : "");
}
