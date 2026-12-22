export function triageNeighbors(dates: readonly { date: string }[], current: string) {
  const index = dates.findIndex(item => item.date === current);
  return {
    previous: index > 0 ? dates[index - 1].date : undefined,
    next: index >= 0 ? dates[index + 1]?.date : undefined,
  };
}

export function triageMovement(item: {
  status: string;
  historicalMovement?: string;
  targetEntityName?: string;
  previousEntityName: string;
  entityChangeReason: string;
}) {
  const changed = item.status === "cancelado" && item.historicalMovement === "entity_change";
  const origin = item.status === "cancelado" ? "" : item.previousEntityName.trim();
  const reason = item.entityChangeReason.trim();
  return {
    changed,
    destination: changed ? item.targetEntityName?.trim() || "Entidade de destino" : "",
    origin,
    reason: origin && !/^troca realizada pela recep[çc][ãa]o[.]?$/i.test(reason) ? reason : "",
  };
}
