/**
 * Busca un código de error de Prisma en cualquier parte del error (incluyendo
 * meta/cause), porque con adapter-pg el código puede venir anidado.
 */
export function hasPrismaErrorCode(
  error: unknown,
  code: string,
  seen: WeakSet<object> = new WeakSet(),
): boolean {
  if (typeof error === 'string') {
    return error.includes(code);
  }
  if (error === null || error === undefined || typeof error !== 'object') {
    return false;
  }
  if (seen.has(error)) {
    return false;
  }
  seen.add(error);

  if (Array.isArray(error)) {
    return error.some((item) => hasPrismaErrorCode(item, code, seen));
  }

  const record = error as Record<string, unknown>;
  if (record.code === code) {
    return true;
  }

  for (const key of Object.getOwnPropertyNames(record)) {
    let value: unknown;
    try {
      value = record[key];
    } catch {
      continue;
    }
    if (hasPrismaErrorCode(value, code, seen)) {
      return true;
    }
  }

  return false;
}

const EXCLUSION_VIOLATION_CODE = '23P01';
const OVERLAP_CONSTRAINTS = [
  'no_overlapping_appointments',
  'no_overlapping_booking_verifications',
];

function containsOverlapMarker(value: string): boolean {
  return (
    value.includes(EXCLUSION_VIOLATION_CODE) ||
    OVERLAP_CONSTRAINTS.some((constraint) => value.includes(constraint))
  );
}

/**
 * Detecta la violación de una constraint de exclusión de turnos sin depender
 * de la forma exacta que exponga Prisma/adapter-pg: busca el código 23P01 y
 * el nombre de la constraint en cualquier parte del error.
 */
export function isOverlapError(
  error: unknown,
  seen: WeakSet<object> = new WeakSet(),
): boolean {
  if (typeof error === 'string') {
    return containsOverlapMarker(error);
  }
  if (error === null || error === undefined || typeof error !== 'object') {
    return false;
  }
  if (seen.has(error)) {
    return false;
  }
  seen.add(error);

  if (Array.isArray(error)) {
    return error.some((item) => isOverlapError(item, seen));
  }

  const record = error as Record<string, unknown>;
  if (
    record.code === EXCLUSION_VIOLATION_CODE ||
    (typeof record.code === 'string' && containsOverlapMarker(record.code))
  ) {
    return true;
  }

  for (const key of Object.getOwnPropertyNames(record)) {
    let value: unknown;
    try {
      value = record[key];
    } catch {
      continue;
    }
    if (isOverlapError(value, seen)) {
      return true;
    }
  }

  return false;
}
