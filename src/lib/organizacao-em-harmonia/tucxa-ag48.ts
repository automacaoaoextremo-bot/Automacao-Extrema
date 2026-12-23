export const relations = ["Mãe","Pai","Filho","Filha","Primo","Prima","Marido","Esposa","Tio","Tia","Irmão","Irmã","Outro"];
export function ag48Search(name: string, phone: string, query: string) {
  const norm = (s:string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
  const digits = query.replace(/\D/g,"");
  return norm(name).includes(norm(query)) || (!!digits && !/[a-z]/i.test(query) && phone.replace(/\D/g,"").includes(digits.replace(/^55(?=\d{11}$)/,"")));
}
export function emailOrder(text: string) {
  return text.replace(/ordem de agendamento(?!\/atendimento)/gi,"Ordem de agendamento/atendimento");
}
export function transferEmail(date:string, rows:{name:string;from:string;to:string;before:number|null;after:number|null}[],reason:string) {
  return ["🌿 TUCXA — TROCA DE ENTIDADE","", "📅 Data: "+date.split("-").reverse().join("/"),
    "Agendamentos alterados: "+rows.length,
    ...rows.flatMap(r=>["","👤 Consulente: "+r.name,"🙏 Entidade anterior: "+r.from,
      "📋 Ordem de agendamento/atendimento anterior: "+(r.before ?? "não informada"),
      "🙏 Nova entidade: "+r.to,"📋 Ordem de agendamento/atendimento atual: "+(r.after ?? "não informada")]),
    "","Motivo: "+reason].join("\n");
}
