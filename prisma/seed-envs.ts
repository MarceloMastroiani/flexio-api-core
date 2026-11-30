import * as dotenv from 'dotenv';
import * as Joi from 'joi';

interface SeedEnvVars {
  DATABASE_URL: string;
  SEED_ADMIN_EMAIL: string;
  SEED_ADMIN_PASSWORD: string;
}

const seedEnvsSchema = Joi.object({
  DATABASE_URL: Joi.string().required().messages({
    'any.required': 'DATABASE_URL is required',
    'string.empty': 'DATABASE_URL is required',
  }),
  SEED_ADMIN_EMAIL: Joi.string().trim().email().required().messages({
    'string.email': 'SEED_ADMIN_EMAIL must be a valid email address',
    'any.required': 'SEED_ADMIN_EMAIL is required',
    'string.empty': 'SEED_ADMIN_EMAIL is required',
  }),
  SEED_ADMIN_PASSWORD: Joi.string().min(12).required().messages({
    'string.min': 'SEED_ADMIN_PASSWORD must be at least 12 characters long',
    'any.required': 'SEED_ADMIN_PASSWORD is required',
    'string.empty': 'SEED_ADMIN_PASSWORD is required',
  }),
}).unknown(true);

/**
 * Carga y valida únicamente las variables que necesita el seed del admin.
 * No reutiliza `envs.ts` para no exigir la configuración completa de la app
 * (JWT, Resend, CORS, etc.) al ejecutar un comando de bootstrap.
 */
export function loadSeedEnvs() {
  dotenv.config();

  const result = seedEnvsSchema.validate(process.env, { abortEarly: false });

  if (result.error) {
    throw new Error(`Seed config validation error: ${result.error.message}`);
  }

  const vars = result.value as SeedEnvVars;

  return {
    databaseUrl: vars.DATABASE_URL,
    adminEmail: vars.SEED_ADMIN_EMAIL,
    adminPassword: vars.SEED_ADMIN_PASSWORD,
  };
}
