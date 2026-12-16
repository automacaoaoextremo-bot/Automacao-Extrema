export type ContactStatus = 'authorized' | 'refused' | 'unknown';
export type ContactRow = { id: string; event_id: string; name: string; whatsapp: string | null; updated_at: string | null; created_at: string | null; status: ContactStatus; phone: string | null; orderCount?: number; sold?: number };
export function brazilPhone(raw: string | null | undefined): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  const national = (digits.length === 12 || digits.length === 13) && digits.startsWith('55') ? digits.slice(2) : digits;
  // Brazilian DDD + mobile (9 digits) or landline (8 digits); format only, not proof of WhatsApp ownership.
  const ddds = new Set('11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99'.split(' '));
  if (!ddds.has(national.slice(0,2)) || !/^[0-9]{2}(?:9[0-9]{8}|[2-5][0-9]{7})$/.test(national)) return null;
  return '+55' + national;
}
export function normalName(name: string) { return name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' '); }
export function exportContacts(all: ContactRow[], event: string, operational: boolean, excludedPhones: Set<string> = new Set()) {
  const groups = new Map<string, ContactRow[]>();
  for (const row of all) if (row.phone) groups.set(row.phone, [...(groups.get(row.phone) || []), row]);
  let conflicts = 0, refused = 0, unknown = 0, existing = 0;
  const contacts: {name: string; phone: string}[] = [];
  for (const [phone, rows] of groups) {
    const eligible = rows.filter(r => !event || r.event_id === event);
    if (!eligible.length) continue;
    if (excludedPhones.has(phone)) { existing++; continue; }
    if (rows.some(r => r.status === 'refused')) { refused++; continue; }
    if (new Set(rows.map(r => normalName(r.name))).size > 1) { conflicts++; continue; }
    const candidates = operational ? eligible : eligible.filter(r => r.status === 'authorized');
    if (!candidates.length) { unknown++; continue; }
    const best = [...candidates].sort((a,b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')) || a.id.localeCompare(b.id))[0];
    contacts.push({name: 'BS - ' + best.name.replace(/^BS\s*-\s*/i,'').trim(), phone});
  }
  return { contacts: contacts.sort((a,b) => a.name.localeCompare(b.name,'pt-BR')), conflicts, refused, unknown, existing };
}
function csvCell(value: string, phone = false) {
  // Guard spreadsheet formula injection; the canonical +55 phone is safe and required by Contacts.
  const safe = !phone && /^[\s]*[=+\-@\t\r]/.test(value) ? "'" + value : value;
  return '"' + safe.replace(/"/g,'""') + '"';
}
export function contactsCsv(contacts: {name: string; phone: string}[]) {
  return '\uFEFFFirst Name,Phone 1 - Label,Phone 1 - Value,Labels\r\n' + contacts.map(c => [csvCell(c.name),csvCell('Mobile'),csvCell(c.phone,true),csvCell('Bazar do Sementinha')].join(',')).join('\r\n') + '\r\n';
}
const vEscape = (v: string) => v.replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,');
export function contactsVcf(contacts: {name: string; phone: string}[]) {
  return contacts.map(c => ['BEGIN:VCARD','VERSION:3.0',`FN:${vEscape(c.name)}`,`N:;${vEscape(c.name)};;;`,`TEL;TYPE=CELL:${c.phone}`,'CATEGORIES:Bazar do Sementinha','END:VCARD',''].join('\r\n')).join('');
}

export function managementCsv(rows: ContactRow[], dates: Map<string,string>) {
  return '\uFEFF' + [['Nome','Telefone','Data do evento','Autorização','Pedidos ativos','Vendas (inclui pendentes)'].map(v=>csvCell(v)).join(','),...rows.map(r=>[csvCell(r.name),csvCell(r.phone||r.whatsapp||'',!!r.phone),csvCell(dates.get(r.event_id)||''),csvCell(r.status==='authorized'?'Autorizado':r.status==='refused'?'Recusado':'Não informado'),csvCell(String(r.orderCount||0)),csvCell((r.sold||0).toFixed(2))].join(','))].join('\r\n')+'\r\n';
}
