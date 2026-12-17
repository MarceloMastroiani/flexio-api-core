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
