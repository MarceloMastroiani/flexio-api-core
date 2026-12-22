import * as dotenv from 'dotenv';
import * as Joi from 'joi';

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
}

const DEFAULT_TIMEZONE = 'America/Argentina/Buenos_Aires';
const DEFAULT_CANCELLATION_CUTOFF_HOURS = 2;
const DEFAULT_SMTP_PORT = 587;
const DEFAULT_SMTP_SECURE = false;
const DEFAULT_BOOKING_VERIFICATION_TTL_MINUTES = 15;
const DEFAULT_MAX_ACTIVE_BOOKINGS_PER_CONTACT = 2;
const DEFAULT_BOOKING_VERIFICATION_COOLDOWN_SECONDS = 60;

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
}).unknown(true);

const result = envsSchema.validate(process.env);

if (result.error) {
  throw new Error(`Config validation error: ${result.error.message}`);
}

const envsVars = result.value as EnvVars;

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
};
