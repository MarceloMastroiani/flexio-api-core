import { DateTime } from 'luxon';
import { ToolInputError } from '../tool.errors';

export const MIN_TO_DATE = '2020-01-01';

export interface ToolRange {
  from: string;
  to: string;
}

export function todayInTimezone(timezone: string, now: Date): string {
  const iso = DateTime.fromJSDate(now).setZone(timezone).toISODate();
  return iso ?? DateTime.utc().toISODate() ?? '';
}

export function parseLocalDate(
  value: string,
  timezone: string,
  field = 'date',
): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ToolInputError(
      `Fecha inválida en "${field}": se espera YYYY-MM-DD.`,
      'INVALID_DATE',
    );
  }
  const dt = DateTime.fromISO(value, { zone: timezone });
  if (!dt.isValid || dt.toISODate() !== value) {
    throw new ToolInputError(
      `Rango inválido: '${value}' no existe. Usá fechas reales YYYY-MM-DD.`,
      'INVALID_DATE',
    );
  }
  return value;
}

export function optionalLocalDate(
  value: unknown,
  timezone: string,
  field = 'date',
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new ToolInputError(
      `Fecha inválida en "${field}": se espera YYYY-MM-DD.`,
      'INVALID_DATE',
    );
  }
  return parseLocalDate(value, timezone, field);
}

export function resolveToolRange(
  input: { from?: unknown; to?: unknown },
  opts: {
    timezone: string;
    now: Date;
    maxDays?: number;
    defaultDays?: number;
  },
): ToolRange {
  const tz = opts.timezone;
  const today = todayInTimezone(tz, opts.now);
  const defaultDays = opts.defaultDays ?? 30;
  const maxDays = opts.maxDays ?? 366;

  const parsedTo = optionalLocalDate(input.to, tz, 'to');
  const parsedFrom = optionalLocalDate(input.from, tz, 'from');
  const to = parsedTo ?? today;
  const from =
    parsedFrom ??
    DateTime.fromISO(to, { zone: tz })
      .minus({ days: defaultDays - 1 })
      .toISODate()!;

  const fromDt = DateTime.fromISO(from, { zone: tz });
  const toDt = DateTime.fromISO(to, { zone: tz });

  if (fromDt > toDt) {
    throw new ToolInputError(
      'Rango inválido: "from" debe ser anterior o igual a "to".',
      'INVALID_DATE',
    );
  }
  if (to < MIN_TO_DATE) {
    throw new ToolInputError(
      `Rango inválido: "to" no puede ser anterior a ${MIN_TO_DATE}.`,
      'INVALID_DATE',
    );
  }
  const days = Math.round(toDt.diff(fromDt, 'days').days) + 1;
  if (days > maxDays) {
    throw new ToolInputError(
      `Rango inválido: no puede superar ${maxDays} días (pediste ${days}).`,
      'RANGE_TOO_LONG',
    );
  }
  return { from, to };
}

export function previousLocalDay(date: string, timezone: string): string {
  return DateTime.fromISO(date, { zone: timezone })
    .minus({ days: 1 })
    .toISODate()!;
}

export function daysSince(fromIso: string, now: Date): number {
  const from = DateTime.fromISO(fromIso, { zone: 'utc' });
  const current = DateTime.fromJSDate(now);
  if (!from.isValid) return 0;
  return Math.max(0, Math.floor(current.diff(from, 'days').days));
}
