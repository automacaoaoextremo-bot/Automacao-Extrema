import { supabaseAdmin } from "@/lib/supabase-admin";
import { ag59ValidEmail } from "@/lib/organizacao-em-harmonia/tucxa-ag59";
import { sendTucxaAppointmentEventEmail } from "@/lib/organizacao-em-harmonia/tucxa-reception-event-notice";

export async function ag59EmailAddress(organizationId: string, personId: unknown): Promise<string> {
  if (typeof personId !== "string" || !personId || process.env.VERCEL_ENV !== "production") return "";
  const { data, error } = await supabaseAdmin.from("oh_people")
    .select("notification_email").eq("organization_id", organizationId).eq("id", personId).eq("active", true).maybeSingle();
  if (error) { console.error("[AG59 consulta e-mail]", error.code); return ""; }
  const email = typeof data?.notification_email === "string" ? data.notification_email.trim() : "";
  if (!ag59ValidEmail(email)) return "";
  const { data: events, error: eventError } = await supabaseAdmin.from("oh_tucxa_ag50_events").select("event")
    .eq("organization_id", organizationId).eq("person_id", personId)
    .in("event", ["ag59-assisted-self", "ag59-assisted-reception"]).limit(1);
  if (eventError) { console.error("[AG59 consulta evento]", eventError.code); return ""; }
  return events?.length ? email : "";
}
export async function sendAg59Email(organizationId: string, personId: unknown,
  kind: "confirmation" | "reminder" | "entity_change", details: string): Promise<boolean> {
  const email = await ag59EmailAddress(organizationId, personId);
  return email ? sendTucxaAppointmentEventEmail(email, kind, details) : false;
}
