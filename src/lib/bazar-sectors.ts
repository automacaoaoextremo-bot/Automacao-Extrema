// Shared, browser-safe event pricing rules. Amounts are represented in reais at the API boundary.
export type Sector = { key: string; name: string; mode: 'fixed' | 'preset' | 'variable' | 'mixed'; prices: number[]; unit: string; active: boolean; categories: string[]; categoryRequired: boolean };
// Reserved sector stored in the existing per-event sector_config. Never a normal grid button.
export const QUICK_VALUE_KEY = 'valor-livre';
export const QUICK_VALUE_NAME = 'Valor livre';
export function quickValueSector(active: boolean): Sector {
  return { key: QUICK_VALUE_KEY, name: QUICK_VALUE_NAME, mode: 'variable', prices: [], unit: 'unidade', active, categories: [], categoryRequired: false };
}
export const NATAL_SECTORS: Sector[] = [
  { key: 'cinco', name: 'Setor R$ 5,00', mode: 'fixed', prices: [5], unit: 'unidade', active: true, categories: [], categoryRequired: false },
  { key: 'roupas', name: 'Roupas', mode: 'preset', prices: [10,15,20,25], unit: 'peça', active: true, categories: [], categoryRequired: false },
  { key: 'presentes', name: 'Presentes', mode: 'mixed', prices: [5,10,15,20,25,30,35,40], unit: 'unidade', active: true, categories: [], categoryRequired: false },
  { key: 'sapatos', name: 'Sapatos', mode: 'fixed', prices: [10], unit: 'par', active: true, categories: [], categoryRequired: false },
];
export function manualAllowed(s: Sector) { return s.mode === 'variable' || s.mode === 'mixed'; }
export function validAmount(n: number) { return Number.isFinite(n) && n > 0 && n <= 999999.99 && Math.abs(n*100 - Math.round(n*100)) < 0.000001; }
export function parseSectorAmount(raw: string) { const v = raw.trim(); return /^\d{1,6}(?:[,.]\d{1,2})?$/.test(v) ? Number(v.replace(',', '.')) : NaN; }
export function allowedAmount(s: Sector, n: number) { return validAmount(n) && (manualAllowed(s) || s.prices.some(p => Math.round(p*100) === Math.round(n*100))); }
export function sectorCategoryAllowed(s: Sector, path: string, visible: string[]) { return !path ? !s.categoryRequired : visible.includes(path) && (!s.categories.length || s.categories.includes(path)); }
export function validateSectors(raw: unknown): Sector[] {
  if (!Array.isArray(raw) || raw.length > 30) throw new Error('Informe até 30 setores.');
  const keys = new Set<string>();
  const names = new Set<string>();
  const sectors: Sector[] = raw.map(v => {
    if (!v || typeof v !== 'object') throw new Error('Setor inválido.');
    const { key, name, mode, prices, unit, active, categories, categoryRequired } = v;
    if (typeof key !== 'string' || !/^[a-z0-9-]{1,64}$/.test(key) || keys.has(key)) throw new Error('Identificador de setor inválido ou duplicado.');
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 80 || names.has(name.trim().toLowerCase()) || typeof unit !== 'string' || !unit.trim() || unit.length > 25) throw new Error('Nome ou unidade inválidos/duplicados.');
    if (!['fixed','preset','variable','mixed'].includes(mode) || typeof active !== 'boolean' || typeof categoryRequired !== 'boolean') throw new Error('Configuração de setor inválida.');
    if (!Array.isArray(prices) || prices.length > 50 || !prices.every(p => typeof p === 'number' && validAmount(p))) throw new Error('Valores de setor inválidos.');
    const uniquePrices = [...new Set<number>(prices)].sort((a,b) => a-b);
    if ((mode === 'fixed' && uniquePrices.length !== 1) || ((mode === 'preset' || mode === 'mixed') && !uniquePrices.length) || (mode === 'variable' && uniquePrices.length)) throw new Error('Confira os preços do modo selecionado.');
    if (!Array.isArray(categories) || categories.length > 100 || !categories.every(c => typeof c === 'string' && c.trim() && c.length <= 300)) throw new Error('Categorias inválidas.');
    if (key === QUICK_VALUE_KEY && (name.trim() !== QUICK_VALUE_NAME || mode !== 'variable' || unit.trim() !== 'unidade' || categories.length !== 0 || categoryRequired)) throw new Error('Registro rápido possui configuração fixa (valor livre, sem categoria).');
    keys.add(key); names.add(name.trim().toLowerCase());
    return { key, name: name.trim(), mode, prices: uniquePrices, unit: unit.trim(), active, categories: [...new Set<string>(categories)], categoryRequired };
  });
  if (sectors.some(s => s.key === QUICK_VALUE_KEY) && !sectors.some(s => s.key !== QUICK_VALUE_KEY)) throw new Error('Configure os setores normais antes de habilitar o registro rápido.');
  return sectors;
}
