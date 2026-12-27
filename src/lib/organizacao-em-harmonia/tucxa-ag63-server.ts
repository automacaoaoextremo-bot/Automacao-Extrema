import { supabaseAdmin } from "@/lib/supabase-admin";
import { ag63Email, AG63_EMAIL_UNAVAILABLE, AG63_EMAIL_OCCUPIED } from "./tucxa-ag63";

// Consulta a Base Unica inteira do TUCXA e o Auth global, sem listar usuarios,
// sem filtros de texto interpolados e sem devolver identidades ao navegador.
export async function assertAg63EmailAvailable(organizationId: string, email: string, personId: string | null = null) {
  if (!ag63Email(email)) return;
  const { data, error } = await supabaseAdmin.rpc("oh_ag63_email_available", {
    p_org: organizationId, p_email: ag63Email(email), p_person: personId,
  });
  if (error || typeof data !== "boolean") throw new Error(AG63_EMAIL_UNAVAILABLE);
  if (!data) throw new Error(AG63_EMAIL_OCCUPIED);
}

export async function ag63LoginId(organizationId: string, email: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin.rpc("oh_ag63_login_ids", { p_org: organizationId, p_email: ag63Email(email) });
  if (error || !Array.isArray(data)) throw new Error(AG63_EMAIL_UNAVAILABLE);
  if (data.length > 1) throw new Error("Mais de um cadastro ativo usa este e-mail. Entre com o WhatsApp ou procure a administração do Tucxa.");
  return typeof data[0] === "string" ? data[0] : null;
}
