type Day = {date:string; entities:{id:string;name:string;isDefault:boolean;isPass?:boolean}[];
  standard?:{booked:number;capacity:number;available:number}|null};
export function agenda<T extends Day>(days:T[]){
  const sorted=[...days].sort((a,b)=>a.date.localeCompare(b.date));
  const first=sorted.find(d=>d.standard);
  const next=sorted.find(d=>d.entities.some(e=>e.isDefault));
  const pass=first?.entities.find(e=>e.isPass && !e.isDefault);
  return {first,next,pass,full:first?.standard?.available===0};
}
export function confirmation(value:string){
  switch(value){
    case "confirmed":return "Presença confirmada";
    case "declined":return "Presença recusada";
    case "expired":return "Prazo de confirmação encerrado";
    case "pending":return "Aguardando confirmação";
    default:return "Sem confirmação registrada";
  }
}
export function canManage(own:boolean,approved:boolean,bookedByMe:boolean){
  return own || approved || bookedByMe;
}
export function receptionLink(phone:string,entity:string,date:string){
  return "https://wa.me/"+phone+"?text="+encodeURIComponent("Olá, Recepção! Posso solicitar uma vaga excedente para "+entity+" em "+date+"? Aguardo a confirmação.");
}
