import { ToolInputError } from '../tool.errors';

export function expectObject(raw: unknown): Record<string, unknown> {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ToolInputError(
      'Los parámetros deben ser un objeto JSON.',
      'INVALID_INPUT',
    );
  }
  return raw as Record<string, unknown>;
}

export function assertAllowedKeys(
  input: Record<string, unknown>,
  allowed: readonly string[],
): void {
  const unknown = Object.keys(input).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) {
    throw new ToolInputError(
      `Parámetros no permitidos: ${unknown.join(', ')}. Usá solo: ${allowed.join(', ')}.`,
      'INVALID_INPUT',
    );
  }
}

export function optionalString(
  input: Record<string, unknown>,
  key: string,
  opts: { min?: number; max: number; trim?: boolean },
): string | undefined {
  const value = input[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new ToolInputError(
      `El parámetro "${key}" debe ser texto.`,
      'INVALID_INPUT',
    );
  }
  const text = opts.trim === false ? value : value.trim();
  if (text.length < (opts.min ?? 1) || text.length > opts.max) {
    throw new ToolInputError(
      `El parámetro "${key}" debe tener entre ${opts.min ?? 1} y ${opts.max} caracteres.`,
      'INVALID_INPUT',
    );
  }
  return text;
}

export function optionalInteger(
  input: Record<string, unknown>,
  key: string,
  opts: { min: number; max?: number; defaultValue?: number },
): number | undefined {
  const value = input[key];
  if (value === undefined || value === null) return opts.defaultValue;
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^-?\d+$/.test(value.trim())
        ? Number(value)
        : Number.NaN;
  if (
    !Number.isInteger(parsed) ||
    parsed < opts.min ||
    (opts.max !== undefined && parsed > opts.max)
  ) {
    const maxText = opts.max !== undefined ? ` y ${opts.max}` : '';
    throw new ToolInputError(
      `El parámetro "${key}" debe ser un entero entre ${opts.min}${maxText}.`,
      'INVALID_INPUT',
    );
  }
  return parsed;
}

export function optionalBoolean(
  input: Record<string, unknown>,
  key: string,
  defaultValue?: boolean,
): boolean | undefined {
  const value = input[key];
  if (value === undefined || value === null) return defaultValue;
  if (typeof value !== 'boolean') {
    throw new ToolInputError(
      `El parámetro "${key}" debe ser booleano.`,
      'INVALID_INPUT',
    );
  }
  return value;
}

export function optionalEnum<T extends string>(
  input: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  defaultValue?: T,
): T | undefined {
  const value = input[key];
  if (value === undefined || value === null) return defaultValue;
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new ToolInputError(
      `El parámetro "${key}" debe ser uno de: ${allowed.join(', ')}.`,
      'INVALID_INPUT',
    );
  }
  return value as T;
}

export function optionalUuid(
  input: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = optionalString(input, key, { max: 64 });
  if (value === undefined) return undefined;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    )
  ) {
    throw new ToolInputError(
      `El parámetro "${key}" debe ser un UUID válido.`,
      'INVALID_INPUT',
    );
  }
  return value;
}
