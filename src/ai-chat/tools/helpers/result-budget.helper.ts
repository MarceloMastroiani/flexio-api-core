import type { AiChatBlock } from '../../dto/ai-chat-sse-event.type';
import type { ToolExecutionResult } from '../tool.types';
import { MAX_SERIES_POINTS } from '../tool.constants';

export const MAX_TOOL_RESULT_BYTES = 12_000;
export const MAX_TOOL_ROWS = 50;
export const MAX_SERIES_POINTS_DEFAULT = MAX_SERIES_POINTS;

export function jsonBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value) ?? 'null', 'utf8');
}

export function limitSeries<T>(
  points: T[],
  max = MAX_SERIES_POINTS_DEFAULT,
): { points: T[]; truncated: boolean } {
  if (points.length <= max) return { points, truncated: false };
  return { points: points.slice(0, max), truncated: true };
}

function cloneValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item: unknown) => cloneValue(item));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(
      value as Record<string, unknown>,
    )) {
      out[key] = cloneValue(child);
    }
    return out;
  }
  return value;
}

function trimArrays(value: unknown): boolean {
  let changed = false;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (trimArrays(value[i])) changed = true;
    }
    if (value.length > 1) {
      value.splice(Math.ceil(value.length / 2));
      changed = true;
    }
  } else if (value && typeof value === 'object') {
    for (const child of Object.values(value as Record<string, unknown>)) {
      if (trimArrays(child)) changed = true;
    }
  }
  return changed;
}

export function enforceResultBudget<T>(
  data: T,
  initialTruncated = false,
): { data: T; truncated: boolean; bytes: number } {
  const candidate = cloneValue(data);
  let truncated = initialTruncated;
  let bytes = jsonBytes(candidate);
  let guard = 0;

  while (bytes > MAX_TOOL_RESULT_BYTES && guard < 16) {
    const changed = trimArrays(candidate);
    if (!changed) break;
    truncated = true;
    bytes = jsonBytes(candidate);
    guard += 1;
  }

  return { data: candidate as T, truncated, bytes };
}

export function finalizeToolResult(input: {
  data: unknown;
  summary: string;
  blocks?: AiChatBlock[] | undefined;
  rowCount?: number | undefined;
  truncated?: boolean | undefined;
}): ToolExecutionResult {
  const budget = enforceResultBudget(input.data, input.truncated ?? false);
  return {
    data: budget.data,
    ...(input.blocks ? { blocks: input.blocks } : {}),
    summary: input.summary,
    ...(input.rowCount !== undefined ? { rowCount: input.rowCount } : {}),
    bytes: budget.bytes,
    truncated: budget.truncated,
  };
}
