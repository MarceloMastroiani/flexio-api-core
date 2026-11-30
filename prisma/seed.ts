import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import * as bcrypt from 'bcrypt';
import { loadSeedEnvs } from './seed-envs';

async function main() {
  const seedEnvs = loadSeedEnvs();

  const adapter = new PrismaPg({
    connectionString: seedEnvs.databaseUrl,
  });
  const prisma = new PrismaClient({ adapter });

  try {
    const existing = await prisma.user.findUnique({
      where: { email: seedEnvs.adminEmail },
    });

    const hashedPassword = await bcrypt.hash(seedEnvs.adminPassword, 10);

    await prisma.user.upsert({
      where: { email: seedEnvs.adminEmail },
      // Si el usuario ya existe no se pisa la contraseña ni el flag:
      // solo se garantiza que tenga rol ADMIN.
      update: { role: 'ADMIN' },
      create: {
        email: seedEnvs.adminEmail,
        password: hashedPassword,
        role: 'ADMIN',
        mustChangePassword: true,
      },
    });

    if (existing) {
      console.log(
        `Admin user already exists: ${seedEnvs.adminEmail} (password unchanged)`,
      );
    } else {
      console.log(
        `Admin user created: ${seedEnvs.adminEmail} (must change password on first login)`,
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(
    'Seed failed:',
    error instanceof Error ? error.message : error,
  );
  process.exit(1);
});

// Este codigo se ejecuta al iniciar la aplicacion y crea un usuario administrador si no existe, se ejecuta manualmente con
// "docker compose exec api pnpm exec prisma db seed"
// Se puede ejecutar con "pnpm exec prisma db seed" sin necesidad de Docker
// "exec" es una herramienta de Docker que permite ejecutar comandos en un contenedor
// Requiere SEED_ADMIN_EMAIL y SEED_ADMIN_PASSWORD en el entorno (ver .env.template).
