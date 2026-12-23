export function firstTimeLabel(name: string, accepts?: boolean | null) {
  const normalized = name.trim().toLowerCase().replace(/\s+/g, " ");
  if (/^(primeira[ -]vez|passes?)(?:$|[ (])/i.test(normalized)) return "";
  return accepts ? "Primeira vez: Sim" : "Primeira vez: Não";
}
