// Explicit, never infer first visit from an empty digital history.
export type Ag62Visit = { firstTime: boolean | null; defaultEntityId: string };
export const AG62_EMPTY_VISIT: Ag62Visit = { firstTime: null, defaultEntityId: "" };
export const AG62_VISIT_ERROR = "Informe se é a primeira vez que frequenta o TUCXA. Se já frequentou, escolha a Entidade habitual.";
export function ag62FirstEntity(entity: { name?: string; slug?: string }) {
  return /(^|[\s-])primeira[\s-]+vez($|[\s-])/.test(((entity.slug || "") + " " + (entity.name || "")).toLowerCase().replace(/_/g, "-"));
}
export function ag62Visit(value: Record<string, unknown>): { firstTime: boolean; defaultEntityId: string | null } | null {
  if (typeof value.firstTime !== "boolean") return null;
  const entity = typeof value.defaultEntityId === "string" ? value.defaultEntityId.trim() : "";
  if (value.firstTime) return entity ? null : { firstTime: true, defaultEntityId: null };
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entity) ? { firstTime: false, defaultEntityId: entity } : null;
}
// AG66: the selected First Visit entity is an explicit declaration, not an inference from missing history.
type Ag66Entity = { name?: string; slug?: string; active?: boolean; appointmentEnabled?: boolean; pilot_accepts_first_time_transfers?: boolean | null };
export function ag66IsPasse(entity: Ag66Entity | null | undefined) {
  return [entity?.slug, entity?.name].some(text => /^(passe|passes)$/i.test(text?.trim() || ""));
}
export function ag66FirstDestination(entity: Ag66Entity | null | undefined, role: string | null) {
  return Boolean(entity && entity.active !== false && entity.appointmentEnabled !== false && !ag62FirstEntity(entity)
    && (entity.pilot_accepts_first_time_transfers === true || (role === "recepcao" && ag66IsPasse(entity))));
}
export function ag66DirectFirstVisit(entity: Ag66Entity | null | undefined, directlyByEntity: boolean) {
  return Boolean(directlyByEntity && entity && entity.active !== false && entity.appointmentEnabled !== false && ag62FirstEntity(entity));
}
export function ag66AssistedVisit(visit: Ag62Visit, directFirstVisit: boolean): Ag62Visit {
  return directFirstVisit ? { firstTime: true, defaultEntityId: "" } : visit;
}
export const AG66_FIRST_BOOKING = "O primeiro agendamento de consulentes que ainda nunca frequentaram a casa deve ser feito com a entidade Primeira Vez. Após o agendamento, alguém da Recepção irá transferi-lo para uma entidade que atende novos consulentes ou para Passe.";
export function ag67FirstBooking(name: string) {
  const person = name.trim();
  return person ? 'O primeiro agendamento de consulentes que ainda nunca frequentaram a casa deve ser feito com a entidade “Primeira Vez”. Após o agendamento, alguém da Recepção irá transferi-lo para uma Entidade que atende novos consulentes, como é o caso de ' + person + '.' : AG66_FIRST_BOOKING;
}
export const AG66_FIRST_DESTINATION = "A Entidade de destino deve estar ativa e aceitar troca de Primeira Vez. Pela Recepção, Passe também é permitido quando disponível.";
const AG66_CONTACT_PREFIX = "Consulente sem WhatsApp próprio obrigatoriamente requer vínculo no sistema com alguém com WhatsApp. Favor vincular outro consulente ou a Recepção do TUCXA antes de desvincular";
export function ag66LastContactMessage(name?: unknown) {
  const displayName = typeof name === "string" ? name.trim() : "";
  return AG66_CONTACT_PREFIX + (displayName ? " " + displayName : "") + ".";
}
export const AG65_LAST_CONTACT = ag66LastContactMessage();
export const AG65_CHOOSE_CONTACT = "Selecione outro responsável vinculado como contato de WhatsApp no cadastro antes de desvincular o atual.";
export function ag62Message(error: string, removedName?: unknown) {
  if (error.includes("AG67_LIMIT_2")) return "Com Passe como padrão, já foram usados os dois agendamentos com outra Entidade. Escolha Passe ou procure a Recepção.";
  if (error.includes("AG67_LIMIT_1")) return "Este consulente já usou o agendamento permitido com outra Entidade. Escolha a padrão ou procure a Recepção.";
  if (error.includes("AG67_FIRST_FULL")) return "As vagas de Primeira Vez estão ocupadas, incluindo as já transferidas. Somente a Recepção pode autorizar excedentes.";
  if (error.includes("AG65_LAST_CONTACT")) return ag66LastContactMessage(removedName);
  if (error.includes("AG65_CHOOSE_CONTACT")) return AG65_CHOOSE_CONTACT;
  if (error.includes("AG65_FIRST_CONFIG")) return "É necessário existir exatamente uma Entidade Primeira Vez ativa e habilitada para agendamentos. Revise o cadastro das Entidades.";
  if (error.includes("AG65_FIRST_ONLY")) return AG66_FIRST_BOOKING;
  if (error.includes("AG65_FIRST_DESTINATION") || error.includes("AG36B_FIRST_TIME_DESTINATION_FORBIDDEN")) return AG66_FIRST_DESTINATION;
  if (error.includes("AG65_PENDING_TRANSFER")) return "A Entidade padrão Primeira Vez só pode ser alterada após a troca do agendamento pela Recepção.";
  if (error.includes("AG65_TRANSFER_CONTEXT")) return "Não foi possível validar a troca de Primeira Vez. Nenhuma alteração foi concluída.";
  if (error.includes("AG62_VISIT_REQUIRED")) return AG62_VISIT_ERROR;
  if (error.includes("AG62_ENTITY")) return "A Entidade habitual não está ativa para agendamentos. Atualize a lista e escolha outra.";
  if (error.includes("AG62_CONTACT")) return "O cadastro exige WhatsApp próprio ou um responsável ativo com WhatsApp válido.";
  if (error.includes("AG62_ROLE")) return "Somente quem possui a função Recepção pode executar esta operação.";
  if (error.includes("AG62_FIRST_BOOKING")) return AG66_FIRST_BOOKING;
  if (error.includes("AG62_FIRST_ALREADY")) return "Primeira Vez é exclusiva de quem ainda não tem atendimento de Primeira Vez registrado.";
  if (error.includes("AG62_CHANGE_USED")) return "A troca única da Entidade padrão já foi utilizada.";
  if (error.includes("AG62_NO_DEFAULT")) return "Sua Entidade padrão ainda não foi definida pela Recepção.";
  if (error.includes("AG62_SAME_ENTITY")) return "Selecione uma Entidade diferente da atual.";
  return "";
}
