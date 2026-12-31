export const specialColor="#6366F1";
export type DateColor={date:string;color:string};
export function specialWork(day:string,title?:string|null){
 return (day==="2027-01-28"||day==="2027-07-29")&&/cavalinh/i.test(title||"")&&/cambon/i.test(title||"");
}
export function hex(value:unknown){
 return typeof value==="string"&&/^#[\da-f]{6}$/i.test(value)?value.toUpperCase():"";
}
export function dateColors(raw:unknown):DateColor[]{
 if(!Array.isArray(raw))return [];
 return raw.filter(x=>x&&typeof x.date==="string"&&hex(x.color)).map(x=>({date:x.date,color:hex(x.color)}));
}
export function eventColor(meta:Record<string,unknown>|null|undefined,day:string,title?:string|null){
 return dateColors(meta?.calendarDateColors).find(x=>x.date===day)?.color||hex(meta?.calendarHex)||(specialWork(day,title)?specialColor:"");
}
export function customTone(value:unknown){
 const background=hex(value);
 if(!background)return undefined;
 const linear=[1,3,5].map(i=>parseInt(background.slice(i,i+2),16)/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4);
 const light=linear[0]*.2126+linear[1]*.7152+linear[2]*.0722;
 const text=light>.179?"#000000":"#FFFFFF";
 return {background,text,border:light>.82?"#64748B":background,soft:background};
}
