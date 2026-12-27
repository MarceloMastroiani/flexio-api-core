import * as dotenv from 'dotenv';
import * as Joi from 'joi';
import { parseLicensedFeatures } from '../features/feature-keys';

dotenv.config();

interface EnvVars {
  PORT: number;
  DATABASE_URL: string;
  JWT_SECRET: string;
  SMTP_HOST: string;
  SMTP_PORT: number;
  SMTP_SECURE: boolean;
  SMTP_USER: string;
  SMTP_PASS: string;
  MAIL_FROM: string;
  FRONTEND_URL: string;
  TURNSTILE_SECRET_KEY?: string | undefined;
  BOOKING_VERIFICATION_TTL_MINUTES: number;
  MAX_ACTIVE_BOOKINGS_PER_CONTACT: number;
  BOOKING_VERIFICATION_COOLDOWN_SECONDS: number;
  CORS_ORIGIN: string;
  BUSINESS_TIMEZONE: string;
  CANCELLATION_CUTOFF_HOURS: number;
  TRUST_PROXY: number;
  FEATURES_LICENSED: string;
  AI_CHAT_ENABLED: boolean;
  AI_CHAT_PROVIDER: AiChatProviderName;
  ANTHROPIC_API_KEY?: string | undefined;
  OPENAI_API_KEY?: string | undefined;
  OPENROUTER_API_KEY?: string | undefined;
  GEMINI_API_KEY?: string | undefined;
  DEEPSEEK_API_KEY?: string | undefined;
  AI_CHAT_BASE_URL?: string | undefined;
  AI_CHAT_MODEL: string;
  AI_CHAT_MAX_OUTPUT_TOKENS: number;
  AI_CHAT_MAX_TOTAL_OUTPUT_TOKENS: number;
  AI_CHAT_MAX_ITERATIONS: number;
  AI_CHAT_REQUEST_TIMEOUT_MS: number;
  AI_CHAT_PROVIDER_TIMEOUT_MS: number;
  AI_CHAT_PROVIDER_STREAM_IDLE_TIMEOUT_MS: number;
  AI_CHAT_PROVIDER_MAX_RETRIES: number;
  AI_CHAT_TOOL_TIMEOUT_MS: number;
  AI_CHAT_MAX_HISTORY_MESSAGES: number;
  AI_CHAT_MAX_ACTIVE_STREAMS_PER_USER: number;
  AI_CHAT_DAILY_BUDGET_TOKENS_PER_USER: number;
  AI_CHAT_DAILY_BUDGET_REQUESTS_PER_USER: number;
  AI_CHAT_DAILY_BUDGET_TOKENS_INSTALLATION: number;
  AI_CHAT_DAILY_BUDGET_REQUESTS_INSTALLATION: number;
  AI_CHAT_PERSISTENCE_ENABLED: boolean;
  AI_CHAT_CONVERSATION_RETENTION_DAYS: number;
  AI_CHAT_AUDIT_RETENTION_DAYS: number;
  AI_CHAT_USAGE_RETENTION_DAYS: number;
  AI_CHAT_DEBUG_PROMPTS: boolean;
}

const DEFAULT_TIMEZONE = 'America/Argentina/Buenos_Aires';
const DEFAULT_CANCELLATION_CUTOFF_HOURS = 2;
const DEFAULT_SMTP_PORT = 587;
const DEFAULT_SMTP_SECURE = false;
const DEFAULT_BOOKING_VERIFICATION_TTL_MINUTES = 15;
const DEFAULT_MAX_ACTIVE_BOOKINGS_PER_CONTACT = 2;
const DEFAULT_BOOKING_VERIFICATION_COOLDOWN_SECONDS = 60;
export const AI_CHAT_PROVIDERS = [
  'anthropic',
  'openai',
  'openrouter',
  'gemini',
  'deepseek',
] as const;
export type AiChatProviderName = (typeof AI_CHAT_PROVIDERS)[number];

const DEFAULT_AI_CHAT_MODELS: Record<AiChatProviderName, string> = {
  anthropic: 'claude-haiku-5-5',
  openai: 'gpt-4o-mini',
  openrouter: 'openai/gpt-4o-mini',
  gemini: 'gemini-2.5-flash',
  deepseek: 'deepseek-chat',
};

function providerApiKeySchema(provider: AiChatProviderName) {
  return Joi.string().when('AI_CHAT_ENABLED', {
    is: true,
    then: Joi.when('AI_CHAT_PROVIDER', {
      is: provider,
      then: Joi.string().min(20).required(),
      otherwise: Joi.string().allow('').optional(),
    }),
    otherwise: Joi.string().allow('').optional(),
  });
}

const envsSchema = Joi.object({
  PORT: Joi.number().required(),
  DATABASE_URL: Joi.string().required(),
  JWT_SECRET: Joi.string().min(32).required(),
  SMTP_HOST: Joi.string().min(1).required(),
  SMTP_PORT: Joi.number()
    .integer()
    .min(1)
    .max(65535)
    .default(DEFAULT_SMTP_PORT),
  SMTP_SECURE: Joi.boolean().default(DEFAULT_SMTP_SECURE),
  SMTP_USER: Joi.string().required(),
  SMTP_PASS: Joi.string().required(),
  MAIL_FROM: Joi.string().min(1).required(),
  FRONTEND_URL: Joi.string().uri().required(),
  TURNSTILE_SECRET_KEY: Joi.string().allow('').optional(),
  BOOKING_VERIFICATION_TTL_MINUTES: Joi.number()
    .integer()
    .min(1)
    .default(DEFAULT_BOOKING_VERIFICATION_TTL_MINUTES),
  MAX_ACTIVE_BOOKINGS_PER_CONTACT: Joi.number()
    .integer()
    .min(1)
    .default(DEFAULT_MAX_ACTIVE_BOOKINGS_PER_CONTACT),
  BOOKING_VERIFICATION_COOLDOWN_SECONDS: Joi.number()
    .integer()
    .min(0)
    .default(DEFAULT_BOOKING_VERIFICATION_COOLDOWN_SECONDS),
  CORS_ORIGIN: Joi.string().required(),
  BUSINESS_TIMEZONE: Joi.string().default(DEFAULT_TIMEZONE),
  CANCELLATION_CUTOFF_HOURS: Joi.number()
    .min(0)
    .default(DEFAULT_CANCELLATION_CUTOFF_HOURS),
  TRUST_PROXY: Joi.number().integer().min(0).default(0),
  FEATURES_LICENSED: Joi.string().allow('').default(''),
  AI_CHAT_ENABLED: Joi.boolean().default(false),
  AI_CHAT_PROVIDER: Joi.string()
    .valid(...AI_CHAT_PROVIDERS)
    .default('anthropic'),
  ANTHROPIC_API_KEY: providerApiKeySchema('anthropic'),
  OPENAI_API_KEY: providerApiKeySchema('openai'),
  OPENROUTER_API_KEY: providerApiKeySchema('openrouter'),
  GEMINI_API_KEY: providerApiKeySchema('gemini'),
  DEEPSEEK_API_KEY: providerApiKeySchema('deepseek'),
  AI_CHAT_BASE_URL: Joi.string().uri().allow('').optional(),
  AI_CHAT_MODEL: Joi.string().allow('').default(''),
  AI_CHAT_MAX_OUTPUT_TOKENS: Joi.number()
    .integer()
    .min(128)
    .max(4096)
    .default(1200),
  AI_CHAT_MAX_TOTAL_OUTPUT_TOKENS: Joi.number()
    .integer()
    .min(256)
    .max(16000)
    .default(4000),
  AI_CHAT_MAX_ITERATIONS: Joi.number().integer().min(1).max(10).default(6),
  AI_CHAT_REQUEST_TIMEOUT_MS: Joi.number()
    .integer()
    .min(5000)
    .max(120000)
    .default(45000),
  AI_CHAT_PROVIDER_TIMEOUT_MS: Joi.number()
    .integer()
    .min(1000)
    .max(60000)
    .default(30000),
  AI_CHAT_PROVIDER_STREAM_IDLE_TIMEOUT_MS: Joi.number()
    .integer()
    .min(1000)
    .max(60000)
    .default(15000),
  AI_CHAT_PROVIDER_MAX_RETRIES: Joi.number().integer().min(0).max(3).default(2),
  AI_CHAT_TOOL_TIMEOUT_MS: Joi.number()
    .integer()
    .min(1000)
    .max(30000)
    .default(8000),
  AI_CHAT_MAX_HISTORY_MESSAGES: Joi.number()
    .integer()
    .min(0)
    .max(12)
    .default(12),
  AI_CHAT_MAX_ACTIVE_STREAMS_PER_USER: Joi.number()
    .integer()
    .min(1)
    .max(5)
    .default(1),
  AI_CHAT_DAILY_BUDGET_TOKENS_PER_USER: Joi.number()
    .integer()
    .min(1000)
    .default(300000),
  AI_CHAT_DAILY_BUDGET_REQUESTS_PER_USER: Joi.number()
    .integer()
    .min(1)
    .default(100),
  AI_CHAT_DAILY_BUDGET_TOKENS_INSTALLATION: Joi.number()
    .integer()
    .min(1000)
    .default(1000000),
  AI_CHAT_DAILY_BUDGET_REQUESTS_INSTALLATION: Joi.number()
    .integer()
    .min(1)
    .default(300),
  AI_CHAT_PERSISTENCE_ENABLED: Joi.boolean().default(true),
  AI_CHAT_CONVERSATION_RETENTION_DAYS: Joi.number()
    .integer()
    .min(1)
    .max(3650)
    .default(30),
  AI_CHAT_AUDIT_RETENTION_DAYS: Joi.number()
    .integer()
    .min(1)
    .max(3650)
    .default(180),
  AI_CHAT_USAGE_RETENTION_DAYS: Joi.number()
    .integer()
    .min(1)
    .max(3650)
    .default(365),
  AI_CHAT_DEBUG_PROMPTS: Joi.boolean().default(false),
}).unknown(true);

const result = envsSchema.validate(process.env);

if (result.error) {
  throw new Error(`Config validation error: ${result.error.message}`);
}

const envsVars = result.value as EnvVars;
const aiChatProvider = envsVars.AI_CHAT_PROVIDER;
const aiChatProviderApiKey =
  {
    anthropic: envsVars.ANTHROPIC_API_KEY,
    openai: envsVars.OPENAI_API_KEY,
    openrouter: envsVars.OPENROUTER_API_KEY,
    gemini: envsVars.GEMINI_API_KEY,
    deepseek: envsVars.DEEPSEEK_API_KEY,
  }[aiChatProvider] || undefined;

export const envs = {
  port: envsVars.PORT,
  databaseUrl: envsVars.DATABASE_URL,
  jwtSecret: envsVars.JWT_SECRET,
  smtpHost: envsVars.SMTP_HOST,
  smtpPort: envsVars.SMTP_PORT,
  smtpSecure: envsVars.SMTP_SECURE,
  smtpUser: envsVars.SMTP_USER,
  smtpPass: envsVars.SMTP_PASS,
  mailFrom: envsVars.MAIL_FROM,
  frontendUrl: envsVars.FRONTEND_URL,
  turnstileSecretKey: envsVars.TURNSTILE_SECRET_KEY || undefined,
  bookingVerificationTtlMinutes: envsVars.BOOKING_VERIFICATION_TTL_MINUTES,
  maxActiveBookingsPerContact: envsVars.MAX_ACTIVE_BOOKINGS_PER_CONTACT,
  bookingVerificationCooldownSeconds:
    envsVars.BOOKING_VERIFICATION_COOLDOWN_SECONDS,
  corsOrigin: envsVars.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  businessTimezone: envsVars.BUSINESS_TIMEZONE,
  cancellationCutoffHours: envsVars.CANCELLATION_CUTOFF_HOURS,
  trustProxy: envsVars.TRUST_PROXY,
  featuresLicensed: parseLicensedFeatures(envsVars.FEATURES_LICENSED),
  aiChatEnabled: envsVars.AI_CHAT_ENABLED,
  aiChatProvider,
  anthropicApiKey: envsVars.ANTHROPIC_API_KEY || undefined,
  openaiApiKey: envsVars.OPENAI_API_KEY || undefined,
  openrouterApiKey: envsVars.OPENROUTER_API_KEY || undefined,
  geminiApiKey: envsVars.GEMINI_API_KEY || undefined,
  deepseekApiKey: envsVars.DEEPSEEK_API_KEY || undefined,
  aiChatApiKey: aiChatProviderApiKey,
  aiChatBaseUrl: envsVars.AI_CHAT_BASE_URL || undefined,
  aiChatModel: envsVars.AI_CHAT_MODEL || DEFAULT_AI_CHAT_MODELS[aiChatProvider],
  aiChatMaxOutputTokens: envsVars.AI_CHAT_MAX_OUTPUT_TOKENS,
  aiChatMaxTotalOutputTokens: envsVars.AI_CHAT_MAX_TOTAL_OUTPUT_TOKENS,
  aiChatMaxIterations: envsVars.AI_CHAT_MAX_ITERATIONS,
  aiChatRequestTimeoutMs: envsVars.AI_CHAT_REQUEST_TIMEOUT_MS,
  aiChatProviderTimeoutMs: envsVars.AI_CHAT_PROVIDER_TIMEOUT_MS,
  aiChatProviderStreamIdleTimeoutMs:
    envsVars.AI_CHAT_PROVIDER_STREAM_IDLE_TIMEOUT_MS,
  aiChatProviderMaxRetries: envsVars.AI_CHAT_PROVIDER_MAX_RETRIES,
  aiChatToolTimeoutMs: envsVars.AI_CHAT_TOOL_TIMEOUT_MS,
  aiChatMaxHistoryMessages: envsVars.AI_CHAT_MAX_HISTORY_MESSAGES,
  aiChatMaxActiveStreamsPerUser: envsVars.AI_CHAT_MAX_ACTIVE_STREAMS_PER_USER,
  aiChatDailyBudgetTokensPerUser: envsVars.AI_CHAT_DAILY_BUDGET_TOKENS_PER_USER,
  aiChatDailyBudgetRequestsPerUser:
    envsVars.AI_CHAT_DAILY_BUDGET_REQUESTS_PER_USER,
  aiChatDailyBudgetTokensInstallation:
    envsVars.AI_CHAT_DAILY_BUDGET_TOKENS_INSTALLATION,
  aiChatDailyBudgetRequestsInstallation:
    envsVars.AI_CHAT_DAILY_BUDGET_REQUESTS_INSTALLATION,
  aiChatPersistenceEnabled: envsVars.AI_CHAT_PERSISTENCE_ENABLED,
  aiChatConversationRetentionDays: envsVars.AI_CHAT_CONVERSATION_RETENTION_DAYS,
  aiChatAuditRetentionDays: envsVars.AI_CHAT_AUDIT_RETENTION_DAYS,
  aiChatUsageRetentionDays: envsVars.AI_CHAT_USAGE_RETENTION_DAYS,
  aiChatDebugPrompts: envsVars.AI_CHAT_DEBUG_PROMPTS,
};
