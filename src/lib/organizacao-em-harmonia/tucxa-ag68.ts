// AG68: regras de apresentação. A API e o banco validam novamente ao gravar.
export function effectiveForwardingLetter(enabled: boolean, selected: string, letters: readonly string[]) {
  return enabled && letters.includes(selected) ? selected : "";
}

export function forwardingAction(
  item: { status: string; arrivalStatus: string; forwardedAt: string },
  booking: boolean, eligible: boolean, triageClosed: boolean, forwardingClosed: boolean,
) {
  if (item.status === "cancelado" || forwardingClosed) return "locked";
  if (item.forwardedAt) return "undo";
  if (!eligible) return "locked";
  if (item.arrivalStatus === "arrived") return "forward";
  if (booking && !triageClosed && ["", "pending"].includes(item.arrivalStatus)
    && ["solicitado", "confirmado", "aprovado", "presente"].includes(item.status)) return "both";
  return "locked";
}
