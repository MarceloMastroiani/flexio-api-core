import { describe, expect, it } from 'vitest';
import {
  daysSince,
  parseLocalDate,
  previousLocalDay,
  resolveToolRange,
  todayInTimezone,
} from './date-input.helper';
import {
  assertAllowedKeys,
  expectObject,
  optionalBoolean,
  optionalEnum,
  optionalInteger,
  optionalString,
  optionalUuid,
} from './input.helper';
import {
  maskEmail,
  maskPhone,
  redactSensitiveText,
  sanitizeAuditParams,
  sanitizeName,
} from './pii-mask.helper';
import {
  enforceResultBudget,
  finalizeToolResult,
  jsonBytes,
  limitSeries,
} from './result-budget.helper';
import { ToolInputError } from '../tool.errors';

const TZ = 'America/Argentina/Buenos_Aires';
const NOW = new Date('2026-12-27T15:00:00.000Z');

describe('date-input helper', () => {
  it('calcula hoy local y valida fechas reales', () => {
    expect(todayInTimezone(TZ, NOW)).toBe('2026-12-27');
    expect(parseLocalDate('2026-02-28', TZ)).toBe('2026-02-28');
    expect(() => parseLocalDate('2026-02-30', TZ)).toThrow(ToolInputError);
    expect(() => parseLocalDate('27-12-2026', TZ)).toThrow(/YYYY-MM-DD/);
  });

  it('resuelve rangos default, valida orden, mínimo y máximo', () => {
    expect(
      resolveToolRange({}, { timezone: TZ, now: NOW, defaultDays: 30 }),
    ).toEqual({ from: '2026-11-28', to: '2026-12-27' });

    expect(
      resolveToolRange(
        { from: '2026-12-01', to: '2026-12-07' },
        { timezone: TZ, now: NOW },
      ),
    ).toEqual({ from: '2026-12-01', to: '2026-12-07' });

    expect(() =>
      resolveToolRange(
        { from: '2026-12-08', to: '2026-12-07' },
        { timezone: TZ, now: NOW },
      ),
    ).toThrow(/anterior o igual/);
    expect(() =>
      resolveToolRange(
        { from: '2019-12-01', to: '2019-12-31' },
        { timezone: TZ, now: NOW },
      ),
    ).toThrow(/2020-01-01/);
    expect(() =>
      resolveToolRange(
        { from: '2025-01-01', to: '2026-12-27' },
        { timezone: TZ, now: NOW },
      ),
    ).toThrow(/366 días/);
    expect(() =>
      resolveToolRange(
        { from: '2026-12-01', to: '2026-12-31' },
        { timezone: TZ, now: NOW, maxDays: 20 },
      ),
    ).toThrow(/20 días/);
  });

  it('calcula día anterior y días transcurridos', () => {
    expect(previousLocalDay('2026-03-01', TZ)).toBe('2026-02-28');
    expect(daysSince('2026-12-20T00:00:00.000Z', NOW)).toBe(7);
    expect(daysSince('invalida', NOW)).toBe(0);
  });
});

describe('input helper', () => {
  it('valida objetos, claves permitidas y tipos', () => {
    expect(expectObject({ a: 1 })).toEqual({ a: 1 });
    expect(() => expectObject([])).toThrow(ToolInputError);
    expect(() => expectObject(null)).toThrow(ToolInputError);
    expect(() => assertAllowedKeys({ a: 1, b: 2 }, ['a'])).toThrow(
      /no permitidos: b/,
    );
    expect(optionalString({ q: ' hola ' }, 'q', { max: 10 })).toBe('hola');
    expect(() => optionalString({ q: '' }, 'q', { max: 10 })).toThrow(
      ToolInputError,
    );
    expect(optionalInteger({ n: '5' }, 'n', { min: 1, max: 10 })).toBe(5);
    expect(optionalInteger({}, 'n', { min: 1, defaultValue: 3 })).toBe(3);
    expect(() => optionalInteger({ n: 1.5 }, 'n', { min: 1 })).toThrow(
      ToolInputError,
    );
    expect(optionalBoolean({ b: true }, 'b', false)).toBe(true);
    expect(() => optionalBoolean({ b: 'true' }, 'b')).toThrow(ToolInputError);
    expect(optionalEnum({ e: 'a' }, 'e', ['a', 'b'] as const)).toBe('a');
    expect(() => optionalEnum({ e: 'c' }, 'e', ['a', 'b'] as const)).toThrow(
      ToolInputError,
    );
    expect(
      optionalUuid({ id: '123e4567-e89b-12d3-a456-426614174000' }, 'id'),
    ).toBe('123e4567-e89b-12d3-a456-426614174000');
    expect(() => optionalUuid({ id: 'nope' }, 'id')).toThrow(ToolInputError);
  });
});

describe('pii-mask helper', () => {
  it('sanea nombres y enmascara contacto', () => {
    expect(sanitizeName('  Ana\u0000\nPérez  ')).toBe('Ana Pérez');
    expect(sanitizeName('x'.repeat(150)).length).toBe(100);
    expect(maskPhone('+54 11 5555-1234')).toBe('***1234');
    expect(maskPhone(null)).toBeNull();
    expect(maskEmail('ana.perez@example.com')).toBe('a***@example.com');
    expect(maskEmail('invalido')).toBe('***');
    expect(maskEmail(undefined)).toBeNull();
  });

  it('redacta PII y saneando parámetros de auditoría', () => {
    expect(
      redactSensitiveText('mail ana@example.com tel +54 11 5555-1234'),
    ).toBe('mail [EMAIL_REDACTED] tel [PHONE_REDACTED]');
    const sanitized = sanitizeAuditParams({
      query: 'ana@example.com',
      notes: 'nota privada',
      nested: { token: 'secreto', phone: '+54 11 5555-1234' },
      long: 'a'.repeat(1200),
    }) as Record<string, unknown>;
    expect(JSON.stringify(sanitized)).not.toContain('ana@example.com');
    expect(JSON.stringify(sanitized)).not.toContain('nota privada');
    expect(JSON.stringify(sanitized)).not.toContain('secreto');
    expect(sanitized.truncated).toBe(true);
  });
});

describe('result-budget helper', () => {
  it('limita series y presupuesto de bytes', () => {
    expect(limitSeries([1, 2, 3], 2)).toEqual({
      points: [1, 2],
      truncated: true,
    });
    const big = {
      items: Array.from({ length: 300 }, (_, i) => ({
        name: `cliente-${i}`,
        value: 'x'.repeat(20),
      })),
    };
    const result = enforceResultBudget(big, false);
    expect(result.truncated).toBe(true);
    expect(result.bytes).toBeLessThanOrEqual(12_000);
    expect(result.data.items.length).toBeLessThan(300);
  });

  it('finaliza tool result con bytes medidos y bloques opcionales', () => {
    const result = finalizeToolResult({
      data: { ok: true },
      summary: 'ok',
      blocks: [],
      rowCount: 1,
      truncated: false,
    });
    expect(result.bytes).toBe(jsonBytes({ ok: true }));
    expect(result.blocks).toEqual([]);
    expect(result.rowCount).toBe(1);
  });
});
