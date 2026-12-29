export const preferencePath = "/solucoes/organizacao-em-harmonia/tucxa/agenda-viva/lembretes";
export const invitation = "Já ficou em dúvida se esta quinta é a do seu grupo? Cada encontro de desenvolvimento é uma oportunidade de aprender com a corrente e fortalecer os laços da Casa. Para reservar esse tempo na sua semana, você pode receber no WhatsApp a data e o horário do seu grupo e dos encontros conjuntos. Abra o link, confira seu grupo, escolha quando quer ser avisado e confirme. Só enviamos com seu aceite. Você pode mudar ou cancelar quando quiser. Sua participação nos trabalhos independe dessa escolha.";
export function groupOf(value: string) {
  const s = value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const one = /\b(?:grupo|g)[ _-]*0?1\b/.test(s);
  const two = /\b(?:grupo|g)[ _-]*0?2\b/.test(s);
  if ((one && two) || /grupos?\s*1\s*(?:e|\+|\/)\s*2\b/.test(s) ||
      (s.includes("cavalinh") && s.includes("cambon"))) return 3;
  return one ? 1 : two ? 2 : 0;
}
export function hours(value: unknown, allowed?: number[]) {
  if (!Array.isArray(value) || !value.length || value.length > 8 ||
      !value.every(n => Number.isInteger(n) && n >= 1 && n <= 168 && (!allowed || allowed.includes(n)))) return [];
  return [...new Set<number>(value)].sort((a,b) => b-a);
}
export function phoneOf(value: string | null) {
  const digits = (value || "").replace(/\D/g,"");
  const phone = digits.length === 11 ? "55"+digits : digits;
  return /^55[1-9]\d9\d{8}$/.test(phone) ? phone : "";
}
export function due(start: number, lead: number, now: number, since: number) {
  const at = start - lead * 3600000;
  return since <= at && at <= now && now-at < 30*60000 && now < start;
}
export function coordination(profile: {functionSlugs?:string[],selectedFunctions?:{slug:string}[],validationStatus?:string}) {
  return (!profile.validationStatus || profile.validationStatus==="ativo") &&
    (profile.functionSlugs?.includes("coordenacao") === true || profile.selectedFunctions?.some(f=>f.slug==="coordenacao") === true);
}
