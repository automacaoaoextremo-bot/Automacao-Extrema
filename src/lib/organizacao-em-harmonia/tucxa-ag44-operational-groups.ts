/** AG44: operational groups come from the selected day's schedule, not just reservations. */
type DayEntity = { id: string; name: string; isAvailable: boolean; available: number };
type AppointmentEntity = { entityId: string; entityName: string };

export type OperationalGroup<A extends AppointmentEntity, E extends DayEntity> = {
  key: string;
  entityName: string;
  entity: E | undefined;
  appointments: A[];
};

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleUpperCase("pt-BR");
}

export function entityMatchesOperationalFilter(name: string, query: string, letter = "") {
  const normalized = normalize(name);
  return (!query.trim() || normalized.includes(normalize(query))) && (!letter || normalized.charAt(0) === letter);
}

export function groupOperationalAppointments<A extends AppointmentEntity, E extends DayEntity>(
  appointments: readonly A[],
  scheduledEntities: readonly E[],
  includeEmpty: boolean,
  includeEntity: (entity: E) => boolean = () => true,
): OperationalGroup<A, E>[] {
  const byId = new Map(scheduledEntities.map((entity) => [entity.id, entity]));
  const groups = new Map<string, OperationalGroup<A, E>>();
  for (const appointment of appointments) {
    let entity = byId.get(appointment.entityId);
    // Never match by name when a known ID differs. Legacy records with no ID
    // may use a unique exact label (or a label with an appended medium).
    if (!entity && !appointment.entityId) {
      const label = normalize(appointment.entityName);
      const candidates = scheduledEntities.filter((candidate) => {
        const name = normalize(candidate.name);
        return label === name || label.startsWith(`${name} (`);
      });
      if (candidates.length === 1) entity = candidates[0];
    }
    const id = entity?.id || appointment.entityId;
    const key = id ? `id:${id}` : `name:${normalize(appointment.entityName)}`;
    let group = groups.get(key);
    if (!group) {
      group = { key, entityName: entity?.name || appointment.entityName, entity, appointments: [] };
      groups.set(key, group);
    }
    group.appointments.push(appointment);
  }
  if (includeEmpty) {
    for (const entity of scheduledEntities) {
      // Full entities remain visible; capacity/excess is handled by the button.
      if (!entity.isAvailable || !includeEntity(entity)) continue;
      const key = `id:${entity.id}`;
      if (!groups.has(key)) groups.set(key, { key, entityName: entity.name, entity, appointments: [] });
    }
  }
  return [...groups.values()];
}

/** Preserve the existing row quota; an empty entity takes one display slot,
 * without manufacturing an appointment or repeating the empty card on other pages. */
export function paginateOperationalGroups<A extends AppointmentEntity, E extends DayEntity>(
  groups: readonly OperationalGroup<A, E>[],
  requestedPage: number,
  pageSize: number,
  enabled: boolean,
) {
  if (!enabled) return { groups: [...groups], page: 1, pageCount: 1 };
  const rows = groups.flatMap((group) => group.appointments.length
    ? group.appointments.map((appointment) => ({ group, appointment: appointment as A | null }))
    : [{ group, appointment: null }]);
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.max(1, Math.min(requestedPage, pageCount));
  const selected = new Map<string, OperationalGroup<A, E>>();
  for (const { group, appointment } of rows.slice((page - 1) * pageSize, page * pageSize)) {
    let result = selected.get(group.key);
    if (!result) {
      result = { ...group, appointments: [] };
      selected.set(group.key, result);
    }
    if (appointment) result.appointments.push(appointment);
  }
  return { groups: [...selected.values()], page, pageCount };
}

export function operationalBookingAllowed(entity: DayEntity | undefined, canAuthorizeExcess: boolean, stageClosed: boolean) {
  return Boolean(entity?.isAvailable && (entity.available > 0 || canAuthorizeExcess) && !stageClosed);
}

/** ISO date only, with UTC arithmetic to avoid local timezone shifts. */
export function operationalServiceDateLabel(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const date = new Date(`${value}T12:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return value;
  const day = date.getUTCDay();
  const label = `${match[3]}/${match[2]}/${match[1]}`;
  if (day !== 1 && day !== 2) return label;
  const occurrence = Math.floor((date.getUTCDate() - 1) / 7) + 1;
  return `${label}-${occurrence}ª ${day === 1 ? "segunda" : "terça"}/mês`;
}
