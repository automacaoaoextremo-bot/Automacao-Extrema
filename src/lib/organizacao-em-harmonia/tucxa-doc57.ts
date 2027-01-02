export const HISTORY_START="2026-09-28";
type Member={personId:string;fullName:string;approved?:boolean};
type Booking={person_id:string;scheduled_by_person_id:string|null;appointment_date:string;entity_id:string|null};
export type Summary={id:string;name:string;limited:boolean;count:number;groups:{id:string;name:string;dates:string[]}[]};

export function summarize(owner:Member,related:Member[],rows:Booking[],names:Map<string,string>,today:string):Summary[]{
  const members=new Map([[owner.personId,{...owner,approved:true}]]);
  for(const p of related)if(p.personId&&!members.has(p.personId))members.set(p.personId,{...p,approved:p.approved===true});
  return Array.from(members.values(),p=>{
    const groups=new Map<string,Summary["groups"][number]>();
    let count=0;
    for(const row of rows){
      if(row.person_id!==p.personId||row.appointment_date<HISTORY_START||row.appointment_date>today)continue;
      if(!p.approved&&row.scheduled_by_person_id!==owner.personId)continue;
      const id=row.entity_id||"";
      const group=groups.get(id)??{id,name:names.get(id)||"Entidade não identificada",dates:[] as string[]};
      group.dates.push(row.appointment_date);
      groups.set(id,group);
      count++;
    }
    for(const g of groups.values())g.dates.sort().reverse();
    return {id:p.personId,name:p.fullName,limited:!p.approved,count,groups:[...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,"pt-BR"))};
  });
}
export function standardSlot<T extends {date:string;standard?:{available:number}|null;entities:{isDefault:boolean}[]}>(dates:T[]){
  const sorted=[...dates].sort((a,b)=>a.date.localeCompare(b.date));
  return sorted.find(d=>d.standard&&(d.standard.available===0||d.entities.some(e=>e.isDefault)));
}
