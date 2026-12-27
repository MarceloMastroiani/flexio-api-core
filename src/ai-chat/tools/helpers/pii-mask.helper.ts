export function sanitizeName(value: string, maxLength = 100): string {
  let cleaned = '';
  for (const char of value) {
    const code = char.charCodeAt(0);
    cleaned += code < 32 || code === 127 ? ' ' : char;
  }
  return cleaned.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  const visible = digits.slice(-4) || phone.trim().slice(-4);
  return visible ? `***${visible}` : '***';
}

export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const trimmed = email.trim();
  const at = trimmed.lastIndexOf('@');
  if (at <= 0 || at === trimmed.length - 1) return '***';
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  return `${local.slice(0, 1)}***@${domain}`;
}

export function redactSensitiveText(value: string): string {
  return value
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, '[EMAIL_REDACTED]')
    .replace(/\+?\d[\d\s().-]{6,}\d/g, (match) =>
      /^\d{4}-\d{2}-\d{2}$/.test(match.trim()) ? match : '[PHONE_REDACTED]',
    );
}

function sanitizeValue(value: unknown, key: string): unknown {
  if (/notes?|password|token|secret/i.test(key)) return '[REDACTED]';
  if (typeof value === 'string') return redactSensitiveText(value);
  if (Array.isArray(value))
    return value.map((item) => sanitizeValue(item, key));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [childKey, childValue] of Object.entries(
      value as Record<string, unknown>,
    )) {
      out[childKey] = sanitizeValue(childValue, childKey);
    }
    return out;
  }
  return value;
}

/**
 * Parámetros saneados para auditoría: redacta notas/teléfonos/emails,
 * nunca recibe resultados de tools y trunca a 1000 caracteres serializados.
 */
export function sanitizeAuditParams(params: unknown): unknown {
  let sanitized: unknown;
  if (params && typeof params === 'object' && !Array.isArray(params)) {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(
      params as Record<string, unknown>,
    )) {
      out[key] = sanitizeValue(value, key);
    }
    sanitized = out;
  } else {
    sanitized = sanitizeValue(params, 'params');
  }

  let serialized: string;
  try {
    serialized = JSON.stringify(sanitized) ?? 'null';
  } catch {
    return { truncated: true, preview: '[UNSERIALIZABLE]' };
  }
  if (serialized.length > 1000) {
    return { truncated: true, preview: serialized.slice(0, 900) };
  }
  return sanitized;
}
