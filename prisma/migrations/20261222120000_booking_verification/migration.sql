-- CreateTable
CREATE TABLE "BookingVerification" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "notes" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "employeeId" TEXT NOT NULL,

    CONSTRAINT "BookingVerification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BookingVerification_tokenHash_key" ON "BookingVerification"("tokenHash");

-- CreateIndex
CREATE INDEX "BookingVerification_email_idx" ON "BookingVerification"("email");

-- CreateIndex
CREATE INDEX "BookingVerification_phone_idx" ON "BookingVerification"("phone");

-- CreateIndex
CREATE INDEX "BookingVerification_employeeId_startsAt_idx" ON "BookingVerification"("employeeId", "startsAt");

-- CreateIndex
CREATE INDEX "BookingVerification_expiresAt_idx" ON "BookingVerification"("expiresAt");

-- AddForeignKey
ALTER TABLE "BookingVerification" ADD CONSTRAINT "BookingVerification_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Extensión necesaria para exclusion constraints con igualdad (ya creada por migraciones previas)
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Un mismo empleado no puede tener dos verificaciones pendientes solapadas.
-- Las filas vencidas se eliminan dentro de la transacción de inserción y por el cron horario.
ALTER TABLE "BookingVerification"
ADD CONSTRAINT "no_overlapping_booking_verifications"
EXCLUDE USING gist (
  "employeeId" WITH =,
  tsrange("startsAt", "endsAt") WITH &&
);
