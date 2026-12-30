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
export const AG65_LAST_CONTACT = "Este consulente não possui WhatsApp próprio. Antes de desvincular, vincule outro responsável ativo com WhatsApp válido.";
export const AG65_CHOOSE_CONTACT = "Selecione outro responsável vinculado como contato de WhatsApp no cadastro antes de desvincular o atual.";
export function ag62Message(error: string) {
  if (error.includes("AG65_LAST_CONTACT")) return AG65_LAST_CONTACT;
  if (error.includes("AG65_CHOOSE_CONTACT")) return AG65_CHOOSE_CONTACT;
  if (error.includes("AG65_FIRST_CONFIG")) return "É necessário existir exatamente uma Entidade Primeira Vez ativa e habilitada para agendamentos. Revise o cadastro das Entidades.";
  if (error.includes("AG65_FIRST_ONLY")) return "Com Entidade padrão Primeira Vez, somente é permitido agendar com essa Entidade.";
  if (error.includes("AG65_FIRST_DESTINATION")) return "A Entidade de destino deve estar ativa e aceitar troca de Primeira Vez.";
  if (error.includes("AG65_PENDING_TRANSFER")) return "A Entidade padrão Primeira Vez só pode ser alterada após a troca do agendamento pela Recepção.";
  if (error.includes("AG65_TRANSFER_CONTEXT")) return "Não foi possível validar a troca de Primeira Vez. Nenhuma alteração foi concluída.";
  if (error.includes("AG62_VISIT_REQUIRED")) return AG62_VISIT_ERROR;
  if (error.includes("AG62_ENTITY")) return "A Entidade habitual não está ativa para agendamentos. Atualize a lista e escolha outra.";
  if (error.includes("AG62_CONTACT")) return "O cadastro exige WhatsApp próprio ou um responsável ativo com WhatsApp válido.";
  if (error.includes("AG62_ROLE")) return "Somente quem possui a função Recepção pode executar esta operação.";
  if (error.includes("AG62_FIRST_BOOKING")) return "O primeiro agendamento deve ser com Primeira Vez; a Recepção definirá a Entidade.";
  if (error.includes("AG62_FIRST_ALREADY")) return "Primeira Vez é exclusiva de quem ainda não tem atendimento de Primeira Vez registrado.";
  if (error.includes("AG62_CHANGE_USED")) return "A troca única da Entidade padrão já foi utilizada.";
  if (error.includes("AG62_NO_DEFAULT")) return "Sua Entidade padrão ainda não foi definida pela Recepção.";
  if (error.includes("AG62_SAME_ENTITY")) return "Selecione uma Entidade diferente da atual.";
  return "";
}
