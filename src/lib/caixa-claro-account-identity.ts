/** Dados extraídos são SUGESTÕES e sempre precisam de conferência humana. */
export type AccountDocumentHints = {
  institution: string;
  holderName: string;
  accountSuffix: string;
  cardSuffix: string;
};

export function normalizeHolderName(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z ]/g, " ").replace(/\s+/g, " ").trim().toUpperCase();
}

export function holderMatches(registered: string | null, fileHolder: string | null): boolean {
  if (!registered || !fileHolder) return false;
  const expected = normalizeHolderName(registered);
  const received = normalizeHolderName(fileHolder);
  return expected.length >= 5 && expected === received;
}

/** Não usa o número completo da conta/cartão; só preserva os quatro dígitos finais. */
export function extractAccountHints(text: string): AccountDocumentHints {
  const clipped = text.slice(0, 100_000);
  const find = (pattern: RegExp) => clipped.match(pattern)?.[1]?.trim() ?? "";
  const inst = find(/(?:^|\n)\s*(?:banco|institui[çc][ãa]o)\s*[:=]\s*([^\r\n]+)/im);
  const name = find(/(?:^|\n)\s*(?:titular|cliente)\s*[:=]\s*([^\r\n]+)/im);
  const account = find(/(?:^|\n)\s*(?:conta(?:\s+corrente)?)\s*[:=]\s*([^\r\n]+)/im);
  const card = find(/(?:^|\n)\s*(?:cart[ãa]o)\s*[:=]\s*([^\r\n]+)/im);
  const suffix = (raw: string) => raw.replace(/\D/g, "").slice(-4);
  return {
    institution: inst.slice(0, 120),
    holderName: name.slice(0, 160),
    accountSuffix: account ? suffix(account) : "",
    cardSuffix: card ? suffix(card) : "",
  };
}
