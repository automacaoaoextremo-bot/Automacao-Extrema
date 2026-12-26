// AG57: shared rules for assisted registration (server must recheck permissions).
export const AG57_RECEPTION_PHONE = "19989045150";
export type Ag57Mode = "own" | "responsible" | "reception" | "self";
export function ag57Phone(value: unknown): string {
  if (typeof value !== "string" || !/^[+()\d\s.-]+$/.test(value.trim())) return "";
  const digits = value.replace(/\D/g, "").replace(/^55(?=\d{11}$)/, "");
  return /^[1-9]\d9\d{8}$/.test(digits) ? digits : "";
}
export function ag57InstitutionalQuery(value: string): boolean {
  const name = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+/g, " ");
  return ag57Phone(value) === AG57_RECEPTION_PHONE || ["recepcao do tucxa", "recepcao tucxa"].includes(name);
}
export function ag57Name(value: unknown): boolean {
  return typeof value === "string" && value.trim().length <= 160 && /^\S+\s+\S+/.test(value.trim()) && !/\p{N}/u.test(value);
}
export function ag57Modes(reception: boolean): Ag57Mode[] {
  return reception ? ["own", "responsible", "reception"] : ["own", "self"];
}
