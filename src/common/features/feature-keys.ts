export const FEATURE_KEYS = {
  AI_CHAT: 'ai_chat',
} as const;

export type FeatureKey =
  | (typeof FEATURE_KEYS)[keyof typeof FEATURE_KEYS]
  | (string & {});

export const FEATURE_KEY_METADATA = 'feature_key';

/** Normaliza la lista CSV de features licenciadas. */
export function parseLicensedFeatures(
  value: string | undefined | null,
): FeatureKey[] {
  if (!value) return [];
  return Array.from(
    new Set(
      value
        .split(',')
        .map((key) => key.trim().toLowerCase())
        .filter(Boolean),
    ),
  );
}
