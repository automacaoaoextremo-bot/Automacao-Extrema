import type { Ag57Mode } from "./tucxa-ag57";
export function ag59Modes(reception: boolean): Ag57Mode[] {
  return reception ? ["own", "responsible", "self", "reception"] : ["own", "self"];
}
export function ag59EmailMode(reception: boolean): Ag57Mode {
  return reception ? "reception" : "self";
}
export function ag59ValidEmail(value: string): boolean {
  return value.length <= 254 && !value.toLowerCase().endsWith("@organizacao-em-harmonia.local") && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
