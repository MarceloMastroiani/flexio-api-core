/* eslint-disable no-console */
import * as dotenv from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

dotenv.config();

const DAY_MS = 24 * 60 * 60 * 1000;

function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      'DATABASE_URL es requerida para purgar datos del chat con IA',
    );
  }

  const auditRetentionDays = intFromEnv('AI_CHAT_AUDIT_RETENTION_DAYS', 180);
  const usageRetentionDays = intFromEnv('AI_CHAT_USAGE_RETENTION_DAYS', 365);
  const now = new Date();
  const auditCutoff = new Date(now.getTime() - auditRetentionDays * DAY_MS);
  const usageCutoff = new Date(now.getTime() - usageRetentionDays * DAY_MS);
  const usageDayKey = usageCutoff.toISOString().slice(0, 10);

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  try {
    const [conversations, audits, usage] = await prisma.$transaction([
      prisma.chatConversation.deleteMany({
        where: { expiresAt: { lte: now } },
      }),
      prisma.aiToolCallAudit.deleteMany({
        where: { createdAt: { lt: auditCutoff } },
      }),
      prisma.aiUsageDaily.deleteMany({
        where: { dayKey: { lt: usageDayKey } },
      }),
    ]);

    console.log(
      JSON.stringify({
        purgedAt: now.toISOString(),
        conversations: conversations.count,
        audits: audits.count,
        usage: usage.count,
      }),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(
    `No se pudo purgar el add-on de chat con IA: ${
      error instanceof Error ? error.message : 'error desconocido'
    }`,
  );
  process.exitCode = 1;
});
