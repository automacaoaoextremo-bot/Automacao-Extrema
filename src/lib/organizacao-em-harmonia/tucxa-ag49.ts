export type Existing = { id:string; name:string; allows:boolean };
export function conflict(name:string,day:string,prior:Existing[],id:string,allows:boolean) {
  if (!prior.length) return "";
  const date=day.split("-").reverse().join("/");
  const prefix=name+" já tem agendamento em "+date+" com "+prior.map(e=>e.name).join(" e ")+". ";
  if(prior.length>=2) return prefix+"O limite é de dois atendimentos por dia. Escolha outra data.";
  if(id===prior[0].id) return prefix+"Não é possível repetir a mesma entidade. Escolha outra entidade ou data.";
  if(!prior[0].allows && !allows) return prefix+"Nenhuma das duas entidades permite combinar atendimentos. Escolha uma entidade autorizada ou outra data.";
  return "";
}
export function totalCapacity(items:{isAvailable:boolean;capacity:number}[]) {
  return items.reduce((sum,item)=>sum+(item.isAvailable?Math.max(0,item.capacity):0),0);
}
export function initial(name:string){
  return name.trim().normalize("NFD").replace(/[\u0300-\u036f]/g,"").charAt(0).toLocaleUpperCase("pt-BR");
}
export function validSize(n:unknown): n is number {
  return typeof n==="number" && Number.isInteger(n) && n>=1 && n<=100;
}
