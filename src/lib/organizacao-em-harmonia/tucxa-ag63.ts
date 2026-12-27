// Compartilhado com o cliente. Nenhum acesso ao banco ou informacao pessoal aqui.
export const AG63_EMAIL_OCCUPIED = "Este e-mail já está vinculado a outro cadastro. Informe outro e-mail ou deixe o campo em branco.";
export const AG63_EMAIL_UNAVAILABLE = "Não foi possível validar o e-mail agora. Tente novamente antes de continuar.";
export const AG63_EMAIL_INVALID = "Informe um e-mail válido ou deixe o campo em branco.";

export function ag63Email(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function ag63ValidEmail(value: string): boolean {
  const normalized = ag63Email(value);
  return !normalized || (normalized.length <= 254 && !normalized.endsWith("@organizacao-em-harmonia.local") && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized));
}

export function ag63Error(error: unknown): { message: string; status: number } | null {
  const info = error && typeof error === "object" ? error as Record<string, unknown> : {};
  const message = typeof info.message === "string" ? info.message : "";
  if (message.includes("AG63_EMAIL_OCCUPIED") || message.includes("AG57_EMAIL_OCCUPIED") || message.includes(AG63_EMAIL_OCCUPIED) ||
      (info.code === "23505" && message.includes("oh_people_email_lower_unique")) ||
      info.code === "email_exists" || info.code === "user_already_exists") {
    return { message: AG63_EMAIL_OCCUPIED, status: 409 };
  }
  if (message.includes("AG63_EMAIL_UNAVAILABLE") || message === AG63_EMAIL_UNAVAILABLE)
    return { message: AG63_EMAIL_UNAVAILABLE, status: 503 };
  if (message === AG63_EMAIL_INVALID) return { message, status: 400 };
  return null;
}
