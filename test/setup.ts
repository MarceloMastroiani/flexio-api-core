import { config } from 'dotenv';

// Carga las variables del .env (no pisa las que ya están definidas).
config();

// Valores por defecto para que la validación de Joi (src/common/configs/envs.ts)
// no falle al importar módulos en los tests, sin depender de un .env real.
const defaults: Record<string, string> = {
  PORT: '3000',
  DATABASE_URL: 'postgresql://test:test@localhost:5432/flexio_test',
  JWT_SECRET: 'test-secret-with-at-least-32-characters',
  SMTP_HOST: 'localhost',
  SMTP_PORT: '1025',
  SMTP_SECURE: 'false',
  SMTP_USER: 'mailpit',
  SMTP_PASS: 'mailpit',
  MAIL_FROM: 'Flexio <no-reply@flexio.local>',
  FRONTEND_URL: 'http://localhost:5173',
  CORS_ORIGIN: 'http://localhost:5173',
  FEATURES_LICENSED: '',
  AI_CHAT_ENABLED: 'false',
  AI_CHAT_PROVIDER: 'anthropic',
  ANTHROPIC_API_KEY: '',
  OPENAI_API_KEY: '',
  OPENROUTER_API_KEY: '',
  GEMINI_API_KEY: '',
  DEEPSEEK_API_KEY: '',
};

for (const [key, value] of Object.entries(defaults)) {
  process.env[key] ??= value;
}
