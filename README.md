# Flexio API Core

API para la gestión de una peluquería. Backend en **NestJS** con **Prisma** + **PostgreSQL**.

> **Stack:** NestJS 12 · TypeScript 6 · Prisma 7 · PostgreSQL · JWT (Passport) · Swagger · Vitest 5 · Helmet 9 · Throttler 6 · Luxon 3 · Nodemailer 10 (SMTP / Mailpit)

---

## Requisitos

- Node.js ≥ 20.19 (recomendado 22 LTS o superior)
- pnpm 12 (`packageManager` ya fijado en `package.json`)
- Docker + Docker Compose (para la base de datos de desarrollo)

---

## Puesta en marcha

### 1. Variables de entorno

Copiá `.env.template` a `.env` y completá los valores:

| Variable                                              | Descripción                                                                                                                                              |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                                                | Puerto de escucha (por defecto `8080`)                                                                                                                   |
| `CORS_ORIGIN`                                         | Origen permitido por CORS (URL del frontend, ej. `http://localhost:5173`)                                                                                |
| `DATABASE_URL`                                        | Connection string de PostgreSQL                                                                                                                          |
| `JWT_SECRET`                                          | Secreto para firmar/verificar los JWT (mínimo 32 caracteres)                                                                                             |
| `BUSINESS_TIMEZONE`                                   | Zona horaria del negocio (default `America/Argentina/Buenos_Aires`)                                                                                      |
| `CANCELLATION_CUTOFF_HOURS`                           | Anticipación mínima para cancelar un turno (default `2`)                                                                                                 |
| `TRUST_PROXY`                                         | Cantidad de proxies confiables delante de la API (`0` por defecto; si es mayor a 0 se configura `trust proxy` en Express)                                |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`            | Credenciales del admin inicial para `prisma db seed`. No tienen defaults y la clave debe tener al menos 12 caracteres                                    |
| `SMTP_HOST`                                           | Host SMTP para Nodemailer (Mailpit local: `localhost`; API en Docker: `mailpit`)                                                                         |
| `SMTP_PORT`                                           | Puerto SMTP (default `587`; Mailpit local: `1025`)                                                                                                       |
| `SMTP_SECURE`                                         | `true` para TLS implícito (puerto 465); default `false`                                                                                                  |
| `SMTP_USER` / `SMTP_PASS`                             | Credenciales SMTP (Mailpit acepta cualquier valor, ej. `mailpit` / `mailpit`)                                                                            |
| `MAIL_FROM`                                           | Remitente de los emails, ej. `Flexio <no-reply@flexio.local>`                                                                                            |
| `FRONTEND_URL`                                        | URL base del frontend para armar el enlace de verificación (`/confirmar-turno?token=...`)                                                                |
| `BOOKING_VERIFICATION_TTL_MINUTES`                    | Vigencia del enlace de verificación en minutos (default `15`)                                                                                            |
| `MAX_ACTIVE_BOOKINGS_PER_CONTACT`                     | Máximo de turnos activos + verificaciones pendientes por email/teléfono (default `2`)                                                                    |
| `BOOKING_VERIFICATION_COOLDOWN_SECONDS`               | Espera mínima entre solicitudes de verificación del mismo contacto (default `60`)                                                                        |
| `TURNSTILE_SECRET_KEY`                                | Opcional. Si está definido, `captchaToken` es obligatorio y se valida contra Cloudflare Turnstile (`remoteip` = IP del cliente); falla cerrado con `400` |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | Credenciales de la DB de prueba de Docker                                                                                                                |

> La validación de entorno con Joi exige `JWT_SECRET` de **32+** caracteres; un secreto más corto hace fallar la API al arrancar. `TRUST_PROXY` debe ser `0` si no hay proxy delante y la cantidad de saltos confiables (por ejemplo `1` detrás de Nginx/Render/Railway) si lo hay.
>
> **Mailpit en desarrollo:** levantá `docker compose up -d mailpit` y abrí `http://localhost:8025` para ver los emails. Valores SMTP locales: `SMTP_HOST=localhost`, `SMTP_PORT=1025`, `SMTP_SECURE=false`, `SMTP_USER=mailpit`, `SMTP_PASS=mailpit`. Si la API corre dentro de Docker Compose, `compose.yml` ya fuerza `SMTP_HOST=mailpit` para que el contenedor `api` llegue al contenedor `mailpit`.

### 2. Levantar con Docker (recomendado)

```bash
docker compose up -d --build
```

El contenedor `api` ejecuta, en orden: `prisma generate` → `prisma migrate deploy` → build → `start:dev`.

### 3. Levantar sin Docker

```bash
pnpm install
pnpm exec prisma generate
pnpm exec prisma migrate deploy
pnpm run start:dev
```

La API queda en `http://localhost:8080`, con prefijo global `/api` y Swagger en `/apiDoc`.

### Seed de datos

El seed crea el administrador inicial a partir de variables de entorno (no hay credenciales hardcodeadas):

```env
SEED_ADMIN_EMAIL=admin@tudominio.com
SEED_ADMIN_PASSWORD=unaClaveDe12Caracteres
```

```bash
pnpm exec prisma db seed
```

- Si faltan las variables, el seed aborta con un mensaje claro.
- El email debe tener formato válido y la contraseña al menos 12 caracteres.
- Es idempotente: si el usuario ya existe, **no** se modifica su contraseña.
- El admin creado queda con `mustChangePassword: true`, por lo que deberá cambiar la clave en su primer login.

---

## Scripts

| Script                   | Descripción                                                                             |
| ------------------------ | --------------------------------------------------------------------------------------- |
| `pnpm run build`         | Compila con `nest build` (tsc)                                                          |
| `pnpm run start:dev`     | Arranca en modo watch                                                                   |
| `pnpm run start:prod`    | Ejecuta `dist/src/main`                                                                 |
| `pnpm test`              | Corre los tests con **Vitest**                                                          |
| `pnpm test:watch`        | Vitest en modo watch                                                                    |
| `pnpm test:cov`          | Vitest con cobertura (aplica umbrales de `vitest.config.mts`)                           |
| `pnpm run lint`          | ESLint con `--fix` + Prettier                                                           |
| `pnpm run lint:ci`       | ESLint **sin** `--fix` (usado por CI)                                                   |
| `pnpm run format`        | Prettier sobre `src/**/*.ts` y `test/**/*.ts`                                           |
| `pnpm run seed:demo`     | Datos demo determinísticos para reportes                                                |
| `pnpm run purge:ai-chat` | Purga conversaciones vencidas y auditoría/uso del add-on de chat con IA según retención |

---

## Modelo de negocio (turnos)

- **El cliente reserva solo fecha/hora/profesional.** No elige el servicio.
- Cada empleado tiene una **duración por defecto de turno** (`slotMinutes`, en minutos; default 30). La grilla de disponibilidad (`GET /appointments/available`) usa ese valor.
- Al crear un turno, `endsAt = startsAt + duración`. Si no se envía `durationMinutes`, se usa el `slotMinutes` del empleado.
- La duración de un turno admin debe ser **múltiplo de `slotMinutes`**, entre 1 slot y 1 + `MAX_EXTRA_SLOTS` (5 slots en total; `MAX_EXTRA_SLOTS = 4`). El portal público **no acepta `durationMinutes`**: siempre reserva un slot.
- Validaciones de reserva (admin y público): `startsAt` no puede estar en el pasado (`400`), el intervalo completo debe caer dentro de **un mismo rango** de horario laboral del empleado en `BUSINESS_TIMEZONE` (`400`) y no puede solaparse con otro turno activo del empleado (`409`).
- El **servicio se asigna después** por `PATCH /appointments/:id` (`serviceId`), solo con fines informativos/métricas y snapshot `priceAtTime`. Se permite asignar/cambiar servicio en turnos `PENDING`, `CONFIRMED` y `COMPLETED`, no en `CANCELLED`. El servicio debe existir (`404`) y estar activo (`400`).
- **Extensión de turnos:** `GET /appointments/:id/extendable` devuelve `{ maxExtraSlots, nextSlots: [{ start, end }] }` con los bloques contiguos libres y dentro del horario laboral. `PATCH /appointments/:id/extend` con `{ slots: 1..4 }` suma slots y actualiza `endsAt`/`extendedSlots` dentro de una transacción; solo `PENDING`/`CONFIRMED` (`409` si no), `STAFF` solo sus propios turnos (`403`), fuera de horario `400`, ocupado `409 "Next slot is already occupied"`. `PATCH /appointments/:id` con `durationMinutes` aplica las mismas reglas y también puede acortar.
- **Estados:** `PENDING → CONFIRMED | COMPLETED | CANCELLED`; `CONFIRMED → COMPLETED | CANCELLED`; `COMPLETED` y `CANCELLED` son finales (cambio inválido → `409`). Un turno con pago no se puede borrar (`409`). Un servicio usado en algún turno no se puede borrar (`409 "Service is used in appointments, deactivate it instead"`): se desactiva con `active: false`.
- **Cobro:** al crear un pago, `amount` es opcional; si falta se usa `appointment.priceAtTime`. Si el turno no tiene precio/servicio → `400 "amount is required when the appointment has no service"`. Si se envía, debe ser positivo y ≤ `99999999`. Turno inexistente `404`, turno `CANCELLED` `400`, pago duplicado `409`.
- **Cierre de caja:** `GET /cash/payments/cash-close?date=YYYY-MM-DD` resume el día local del negocio con `{ date, total, paymentsCount, byMethod: { CASH, TRANSFER, CARD, MERCADOPAGO }, topService: { name, count } | null, paymentsWithoutService, payments }`; importes redondeados a 2 decimales y métodos siempre presentes aunque den `0`.

### Notificaciones por email

- El envío usa **Nodemailer** sobre SMTP (`MailService`), con un único transporter inicializado desde `SMTP_*`; al arrancar se llama `transporter.verify()` y, si falla, solo se registra un warning (la API sigue levantando).
- Al crear un turno (admin o una reserva pública ya verificada) se envía una confirmación al cliente si tiene email, **sin bloquear** la respuesta ni romper la reserva si el envío falla (error registrado con `Logger.error`).
- Las reservas públicas envían primero un email de **verificación** con el enlace `/confirmar-turno?token=...` (armado con `FRONTEND_URL`), botón HTML compatible con clientes de correo, link plano de respaldo, aviso de vencimiento y nota de “ignorá este mail si no lo pediste”. Si el envío falla, se borra la reserva pendiente y el endpoint responde `503`.
- Todos los emails se envían con `html` y `text`. En HTML se escapan los datos de usuario (`escapeHtml`); las plantillas formatean fecha/hora con Luxon en `BUSINESS_TIMEZONE` y locale `es-AR`, y muestran el servicio solo si el turno lo tiene asignado.
- `NotificationsCron` corre **cada hora** (`@Cron(CronExpression.EVERY_HOUR)`) y envía recordatorios de los turnos de **mañana en `BUSINESS_TIMEZONE`** en estado `PENDING` o `CONFIRMED` (no `CANCELLED`/`COMPLETED`) sin `reminderSentAt`; marca `reminderSentAt` solo si el envío tuvo éxito.
- `BookingVerificationCron` corre **cada hora** y elimina las `BookingVerification` vencidas (`expiresAt <= now`).

---

## Endpoints

Todas las rutas llevan el prefijo `/api`.

### Auth (`/api/auth`)

| Método | Ruta                 | Descripción                                                                                                       | Acceso        |
| ------ | -------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------- |
| POST   | `/auth/login`        | Login (email + password) → `{ access_token }` (5 req/min)                                                         | público       |
| GET    | `/auth/profile`      | Perfil del usuario logueado (`mustChangePassword`, `employeeId`)                                                  | ADMIN / STAFF |
| PATCH  | `/auth/me/password`  | Cambia la contraseña propia: `{ currentPassword, newPassword }` → token nuevo                                     | ADMIN / STAFF |
| POST   | `/auth`              | Crea un usuario administrador                                                                                     | ADMIN         |
| GET    | `/auth`              | Lista usuarios (sin datos sensibles)                                                                              | ADMIN         |
| GET    | `/auth/:id`          | Obtiene un usuario (sin datos sensibles)                                                                          | ADMIN         |
| PATCH  | `/auth/:id/password` | Restablece la contraseña de un usuario. Si no se envía `password`, genera una temporal y la devuelve una sola vez | ADMIN         |

> Las contraseñas se guardan hasheadas con bcrypt. El ADMIN no puede verlas: solo restablecerlas.
> Si un usuario tiene `mustChangePassword: true` (contraseña temporal), la API rechaza el resto de los endpoints protegidos hasta que use `PATCH /auth/me/password`.
> El rol y el email del JWT se toman del usuario en la base, no del payload del token (un usuario eliminado o con rol cambiado pierde acceso al instante).

### Público (`/api/public`) — sin login

| Método | Ruta                              | Descripción                                                                                                                                                                                                                                                                                                                                                         | Acceso  |
| ------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| GET    | `/public/employees`               | Lista de profesionales (`id`, `name`) para reservar                                                                                                                                                                                                                                                                                                                 | público |
| GET    | `/public/appointments?phone=`     | Próximos turnos del cliente por teléfono. Solo expone `{ items: [{ id, startsAt, endsAt, status, employeeName, cancellable }] }`; respuesta uniforme exista o no el teléfono (5 req/min). Los turnos sin verificar no aparecen                                                                                                                                      | público |
| POST   | `/public/appointments`            | Solicita verificar una reserva: `{ name, phone, email, employeeId, startsAt, notes?, captchaToken?, website? }` → `202 { message, expiresAt }`. Solo crea una `BookingVerification` pendiente y envía un email; **no crea Customer ni Appointment todavía**. `email` es obligatorio (se normaliza trim + lowercase), `name` máx. 100, `notes` máx. 500 (10 req/min) | público |
| POST   | `/public/appointments/verify`     | Verifica el email y crea el turno real: `{ token }` (43 chars base64url) → `{ id, startsAt, endsAt, employeeName, status }`. Token de un solo uso (10 req/min)                                                                                                                                                                                                      | público |
| POST   | `/public/appointments/:id/cancel` | Cancela con `{ phone }`; respeta `CANCELLATION_CUTOFF_HOURS`. `404` genérico si el turno no existe o el teléfono no coincide (5 req/min)                                                                                                                                                                                                                            | público |

- `POST /public/appointments` usa el `slotMinutes` del empleado como duración y valida pasado/horario laboral/solapamiento. Alcanza con turnos `PENDING`/`CONFIRMED` o verificaciones pendientes vigentes; si el slot está ocupado responde `409`.
- `website` es un **honeypot**: si viene con contenido, responde el mismo `202 { message, expiresAt }` sin validar captcha ni crear nada.
- Si `TURNSTILE_SECRET_KEY` está configurado, `captchaToken` es obligatorio y se valida contra Cloudflare; si no, se ignora.
- Emails descartables (mailinator, yopmail, 10minutemail, etc.) → `400`. Límite de `MAX_ACTIVE_BOOKINGS_PER_CONTACT` turnos/verificaciones activas por contacto y cooldown entre solicitudes → `429`. Fallo al enviar el email → se borra la verificación pendiente y responde `503`.
- `GET /appointments/available` considera ocupadas las verificaciones pendientes no vencidas; al vencer (`expiresAt`) el slot vuelve a estar libre (y el cron horario limpia las filas vencidas).
- Los tokens se guardan solo como hash SHA-256; nunca se loguean tokens ni emails completos. Un token inválido, vencido o reutilizado responde siempre `400 "Enlace inválido o vencido"`.

#### Contrato con el frontend

1. El frontend envía la solicitud de reserva a `POST /api/public/appointments` con `email` obligatorio. La respuesta es siempre la misma exista o no el cliente:

```http
POST /api/public/appointments
Content-Type: application/json

{
  "name": "Ana Pérez",
  "phone": "1123456789",
  "email": "ana@example.com",
  "employeeId": "00000000-0000-4000-8000-000000000001",
  "startsAt": "2026-12-02T12:00:00.000Z",
  "notes": "Opcional",
  "captchaToken": "opcional si Turnstile está activo"
}
```

```http
202 Accepted
{
  "message": "Revisá tu email para confirmar tu turno.",
  "expiresAt": "2026-12-02T12:15:00.000Z"
}
```

2. El email contiene el enlace `${FRONTEND_URL}/confirmar-turno?token=<token>`. La ruta del frontend lee `token` de la query y, cuando la persona pulsa **Confirmar turno**, hace:

```http
POST /api/public/appointments/verify
Content-Type: application/json

{ "token": "<token de 43 caracteres>" }
```

```http
200 OK
{
  "id": "uuid-del-turno",
  "startsAt": "2026-12-02T12:00:00.000Z",
  "endsAt": "2026-12-02T12:30:00.000Z",
  "employeeName": "Nito",
  "status": "PENDING"
}
```

3. Códigos de error a manejar en la UI:
   - `400 "Enlace inválido o vencido"`: token mal formado, inexistente, vencido o ya usado. Pedir una nueva reserva.
   - `400`: email descartable o captcha rechazado (si Turnstile está activo).
   - `409`: el slot ya no está disponible al solicitar o al verificar. En verify el token queda consumido igualmente (anti-replay); pedir una nueva reserva.
   - `429`: límite de reservas activas o cooldown entre solicitudes; reintentar más tarde.
   - `503`: no se pudo enviar el email de verificación; no quedó ninguna reserva pendiente.
   - `202`: solicitud recibida (también para el honeypot); no implica que exista un cliente o turno todavía.

> **Recomendación de seguridad (no implementada):** el teléfono sigue funcionando como credencial de gestión del turno (listar/cancelar) y es fácil de adivinar/compartir. La verificación por email protege la creación de turnos; migrar la gestión a un código por turno enviado por email/SMS queda como decisión de producto pendiente. Mientras tanto se mantienen throttle estricto, respuesta uniforme y exposición mínima de campos.

### Turnos (`/api/appointments`)

| Método | Ruta                                      | Descripción                                                                                                                                                                                   | Acceso        |
| ------ | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| GET    | `/appointments/available?employeeId&date` | Slots libres según el `slotMinutes` del empleado; excluye turnos activos y verificaciones públicas pendientes vigentes                                                                        | público       |
| POST   | `/appointments`                           | Crea turno `{ customerId, employeeId, startsAt, durationMinutes?, notes? }`; valida pasado, horario laboral, duración por slots y solapamiento con turnos activos y verificaciones pendientes | ADMIN         |
| GET    | `/appointments`                           | Lista paginada de turnos con filtros; `STAFF` solo ve los propios                                                                                                                             | ADMIN / STAFF |
| GET    | `/appointments/today`                     | Turnos de hoy en `BUSINESS_TIMEZONE`; `STAFF` solo ve los propios                                                                                                                             | ADMIN / STAFF |
| GET    | `/appointments/:id/extendable`            | Próximos slots libres para extender: `{ maxExtraSlots, nextSlots }`; `STAFF` solo sus turnos                                                                                                  | ADMIN / STAFF |
| PATCH  | `/appointments/:id/extend`                | Extiende `{ slots: 1..4 }`; valida estado, horario, propiedad del `STAFF` y conflicto (`409 "Next slot is already occupied"`)                                                                 | ADMIN / STAFF |
| PATCH  | `/appointments/:id`                       | Actualiza `status` (transiciones válidas), `serviceId` y/o `durationMinutes` (múltiplo de `slotMinutes`, 1..5 slots, horario y conflicto)                                                     | ADMIN / STAFF |
| DELETE | `/appointments/:id`                       | Elimina un turno sin pago (con pago → `409`)                                                                                                                                                  | ADMIN         |

### Servicios (`/api/services`)

| Método | Ruta            | Descripción                                                                                                | Acceso  |
| ------ | --------------- | ---------------------------------------------------------------------------------------------------------- | ------- |
| GET    | `/services`     | Lista servicios activos (catálogo)                                                                         | público |
| GET    | `/services/all` | Lista todos los servicios, incluidos inactivos                                                             | ADMIN   |
| POST   | `/services`     | Crea servicio `{ name, price, active?, duration? }`                                                        | ADMIN   |
| PATCH  | `/services/:id` | Actualiza servicio; `active: false` lo desactiva                                                           | ADMIN   |
| DELETE | `/services/:id` | Elimina servicio; si está usado en turnos → `409 "Service is used in appointments, deactivate it instead"` | ADMIN   |

> `duration` es informativa y no afecta el cálculo de slots (la duración real sale de `Employee.slotMinutes` o `durationMinutes` del turno). Los turnos históricos conservan su servicio aunque luego se desactive.

### Clientes (`/api/customers`)

| Método | Ruta             | Descripción                                                    | Acceso |
| ------ | ---------------- | -------------------------------------------------------------- | ------ |
| POST   | `/customers`     | Crea cliente `{ name, phone?, email? }` (al menos un contacto) | ADMIN  |
| GET    | `/customers`     | Lista clientes (vacía → `[]`)                                  | ADMIN  |
| GET    | `/customers/:id` | Obtiene un cliente                                             | ADMIN  |
| PATCH  | `/customers/:id` | Actualiza cliente                                              | ADMIN  |
| DELETE | `/customers/:id` | Elimina cliente                                                | ADMIN  |

### Empleados (`/api/employees`)

| Método | Ruta                 | Descripción                                                                                                                                                                               | Acceso        |
| ------ | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| POST   | `/employees`         | Alta en un paso: crea el usuario STAFF + empleado. `{ name, email, password?, slotMinutes?, availability }`. Si no se envía `password`, se genera una temporal y se devuelve una sola vez | ADMIN         |
| POST   | `/employees/:userId` | Vincula un usuario STAFF ya existente a un empleado: `{ name, email?, slotMinutes?, availability }`                                                                                       | ADMIN         |
| GET    | `/employees`         | ADMIN: todos los empleados. STAFF: solo su propio empleado (`id`, `name`)                                                                                                                 | ADMIN / STAFF |
| PATCH  | `/employees/:id`     | Actualiza nombre/email/slotMinutes/disponibilidad                                                                                                                                         | ADMIN         |
| DELETE | `/employees/:id`     | Elimina empleado                                                                                                                                                                          | ADMIN         |

> **Acceso del STAFF:** ve únicamente su propia agenda. `GET /appointments`, `GET /appointments/today`, `GET /appointments/:id/extendable`, `PATCH /appointments/:id/extend` y `PATCH /appointments/:id` aplican el scoping por el empleado vinculado al usuario; no puede ver ni modificar turnos de otros profesionales (`403`).

### Caja (`/api/cash`) — todo ADMIN

| Método | Ruta                                        | Descripción                                                                                                                              | Acceso |
| ------ | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| POST   | `/cash/:appointmentId`                      | Registra un pago `{ amount?, method, notes? }`; `amount` opcional usa `priceAtTime`; `method`: `CASH \| TRANSFER \| CARD \| MERCADOPAGO` | ADMIN  |
| GET    | `/cash/payments/day?date=YYYY-MM-DD`        | Pagos del día local del negocio (vacío → `[]`)                                                                                           | ADMIN  |
| GET    | `/cash/payments/cash-close?date=YYYY-MM-DD` | Cierre de caja del día (ver forma en Modelo de negocio)                                                                                  | ADMIN  |
| GET    | `/cash`                                     | Todos los pagos (vacío → `[]`)                                                                                                           | ADMIN  |
| GET    | `/cash/appointment/:appointmentId`          | Pagos de un turno (vacío → `[]`)                                                                                                         | ADMIN  |
| GET    | `/cash/:id`                                 | Un pago (`404` si no existe)                                                                                                             | ADMIN  |
| PATCH  | `/cash/:id`                                 | Actualiza monto/método/notas                                                                                                             | ADMIN  |
| DELETE | `/cash/:id`                                 | Elimina pago                                                                                                                             | ADMIN  |

### Reportes (`/api/reports`)

Todos requieren JWT con rol **`ADMIN`** (`@Roles('ADMIN')`) y tienen límite de **30 req/min**. Respuesta unificada `{ meta, data }`; `meta` incluye `from`, `to`, `timezone`, `generatedAt`, y opcionalmente `granularity` y `comparison`.

**Parámetros de rango** (salvo `customers/inactive`):

- `from`, `to`: fecha local `YYYY-MM-DD`, **ambas inclusivas**. Defaults: últimos 30 días hasta hoy.
- Validaciones: fecha real (rechaza `2026-02-31`), `from <= to`, rango máximo **366 días**, `to >= 2020-01-01`. Inválido → `400`.

| Método | Ruta                            | Parámetros                   | Descripción                                         | Acceso |
| ------ | ------------------------------- | ---------------------------- | --------------------------------------------------- | ------ |
| GET    | `/reports/revenue`              | `from,to,granularity,format` | Ingresos por `paidAt`                               | ADMIN  |
| GET    | `/reports/appointments`         | `from,to,granularity,format` | Turnos por `startsAt`                               | ADMIN  |
| GET    | `/reports/appointments/heatmap` | `from,to`                    | Turnos no cancelados por día de semana y hora local | ADMIN  |
| GET    | `/reports/services/top`         | `from,to,limit,orderBy`      | Top servicios (turnos `COMPLETED`)                  | ADMIN  |
| GET    | `/reports/employees`            | `from,to`                    | Métricas y ocupación por empleado                   | ADMIN  |
| GET    | `/reports/customers`            | `from,to,limit`              | Activos/nuevos/recurrentes + top por gasto/visitas  | ADMIN  |
| GET    | `/reports/customers/inactive`   | `days,page,pageSize`         | Clientes inactivos (paginado)                       | ADMIN  |
| GET    | `/reports/summary`              | `from,to,compare`            | Dashboard que compone el resto                      | ADMIN  |

`granularity`: `day` (default) · `week` (semanas desde el lunes) · `month`. `format`: `json` (default) · `csv`.

**Definiciones exactas**

- **Ingresos**: `Payment.paidAt` (fecha de cobro) dentro del rango; moneda del negocio (ARS), `number` con 2 decimales (sumado en SQL con `ROUND(COALESCE(SUM(...),0),2)::float8`).
- **Turnos**: `Appointment.startsAt` dentro del rango.
- **Cliente activo**: al menos un turno `COMPLETED` en el rango.
- **Cliente nuevo**: su primer `COMPLETED` de toda la historia cae dentro del rango.
- **Cliente recurrente**: activo y con al menos un `COMPLETED` anterior al rango.
- **Ocupación**: minutos reservados (turnos `PENDING`/`CONFIRMED`/`COMPLETED`, `endsAt - startsAt` recortado al rango) / minutos disponibles (disponibilidad semanal del empleado × días del rango). `null` si no tiene horario.
- **`extendedCount`**: turnos con `extendedSlots > 0`.
- **`coveragePct`** (servicios): turnos `COMPLETED` con servicio asignado / total `COMPLETED`.
- **`sharePct`** (servicios): participación del servicio sobre los turnos `COMPLETED` con servicio.

**Zona horaria y rangos**
Las fechas se interpretan en `BUSINESS_TIMEZONE` (default `America/Argentina/Buenos_Aires`) y se convierten a un intervalo UTC semiabierto `[fromUtc, toUtcExclusive)`. Las columnas son `timestamp(3)` en UTC; para agrupar por día/semana/mes local se usa `("col" AT TIME ZONE 'UTC') AT TIME ZONE :tz` + `date_trunc`. La misma zona se usa en `GET /appointments/today`, `GET /cash/payments/day`, `GET /cash/payments/cash-close` y en el cálculo de "mañana" del cron de recordatorios.

**CSV** (`revenue` y `appointments` con `format=csv`)
`Content-Type: text/csv; charset=utf-8`, `Content-Disposition: attachment`, BOM UTF-8, fin de línea `\r\n`, escape de comas/comillas/saltos y protección anti _CSV injection_ (prefijo `'` en textos que empiezan con `= + - @`). Columnas: revenue `date,total,count`; appointments `date,total,completed,cancelled`.

**Caché**
En memoria vía `@nestjs/cache-manager`, aislada detrás de `ReportsCacheService`. Solo se cachean rangos **totalmente pasados** (TTL 300 s); los rangos que incluyen hoy **no** se cachean. La key incluye reporte + parámetros normalizados (orden fijo) + `timezone`. Para pasar a Redis se cambia solo el store registrado en `ReportsModule`.

**Variante de esquema (servicios)**
El repo usa la variante **(b)**: un único `Appointment.serviceId` + `Appointment.priceAtTime`. Toda la relación turno–servicio está aislada en `repositories/services-report.repository.ts`; migrar a la variante (a) (`AppointmentService` many-to-many con `priceAtTime`) solo requiere cambiar ese archivo, manteniendo el contrato.

**Datos demo**

```bash
pnpm run seed:demo   # determinístico; se niega si ya hay >50 turnos (usar --force)
```

**Cómo agregar un reporte nuevo**

1. `repositories/<x>.repository.ts`: queries (`Prisma` o `$queryRaw` parametrizado; `COUNT(*)::int`; dinero `::float8`).
2. `services/<x>.service.ts`: `resolveRange()` + `runReport()` (cache/logging) + armar `{ meta, data }`.
3. DTO de query extendiendo `ReportRangeDto`, con `@ApiPropertyOptional`.
4. Ruta en `reports.controller.ts` con `@ApiOkResponse({ type: XResponseDto })`.
5. Clase de respuesta con `@ApiProperty` en `types/report-response.type.ts`.
6. Tests en `src/reports/**/*.spec.ts` y `pnpm test`.

---

## Seguridad, validación y límites

- **Helmet** activado en `main.ts` (cabeceras HTTP seguras).
- **Swagger** en `/apiDoc` con `addBearerAuth()` y `@ApiBearerAuth()` en todos los controladores protegidos para probar endpoints con JWT.
- **Validación global** (`ValidationPipe`): `whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`. Los DTO públicos limitan longitudes (`name` ≤ 100, `notes` ≤ 500, `website` ≤ 200, `captchaToken` ≤ 2048), normalizan `email` y validan el token de verificación con formato `^[A-Za-z0-9_-]{43}$`.
- **UUID en params**: todos los `:id`, `:userId` y `:appointmentId` usan `ParseUUIDPipe`; un id mal formado devuelve `400`.
- **Errores**: filtro global `PrismaExceptionFilter` traduce `P2002 → 409`, `P2025 → 404`, `P2003 → 409`; cualquier otro error no controlado responde `500 {"statusCode":500,"message":"Internal server error"}` sin exponer detalles internos. Las violaciones de las constraints de exclusión (`23P01` / `no_overlapping_appointments` / `no_overlapping_booking_verifications`) se detectan en cualquier parte del error (incluido `meta`/`cause`) y devuelven `409`.
- **Reservas públicas**: token de verificación aleatorio de 32 bytes (base64url, 43 chars) guardado solo como hash SHA-256; consumo atómico de un solo uso; respuesta uniforme sin filtrar si el email/teléfono existe; honeypot; lista de dominios descartables; límites por contacto y cooldown; limpieza horaria de vencidas; Turnstile opcional con falla cerrada. No se loguean tokens ni emails completos.
- **Rate limiting** (`@nestjs/throttler`, detrás de `TRUST_PROXY` si corresponde):

| Ámbito                                 | Límite                               |
| -------------------------------------- | ------------------------------------ |
| Global                                 | 100 req/min                          |
| `POST /auth/login`                     | 5 req/min                            |
| `GET /public/appointments`             | 5 req/min                            |
| `POST /public/appointments/:id/cancel` | 5 req/min                            |
| `POST /public/appointments`            | 10 req/min                           |
| `POST /public/appointments/verify`     | 10 req/min                           |
| `/reports/*`                           | 30 req/min                           |
| `POST /customers`                      | sin throttle específico (solo ADMIN) |

## Integración continua

`.github/workflows/ci.yml` corre en `push` a `main` y en `pull_request`:

1. Node 22 y `corepack enable` / `corepack prepare pnpm@12.0.0 --activate`.
2. Cache del store de pnpm (`pnpm store path` + `actions/cache`).
3. `pnpm install --frozen-lockfile`.
4. `pnpm exec prisma generate`.
5. `pnpm run lint:ci` (ESLint **sin** `--fix`).
6. `pnpm run build`.
7. `pnpm run test:cov`.

---

## Testing

Tests con **Vitest** (unitarios + controllers con mocks, sin dependencia de base de datos):

```bash
pnpm test        # corre toda la suite
pnpm test:cov    # con cobertura (v8) y umbrales mínimos
```

- `src/**/*.spec.ts` → tests unitarios de servicios, helpers, guards, filtros y controllers.
- `test/setup.ts` → carga `.env` y provee valores por defecto para que la validación de `envs.ts` no falle.
- `vitest.config.mts` → usa `unplugin-swc` para soportar decoradores + `emitDecoratorMetadata` (requisito de NestJS), configura los alias `@/` y `generated/`, y exige umbrales mínimos de cobertura: statements `65`, branches `66`, functions `44`, lines `65`.

---

## Verificación de performance

Índices agregados para los reportes (migración `20261119120000_reports_indexes`):

- `Payment(paidAt)`
- `Appointment(startsAt)`
- `Appointment(status, startsAt)`
- `Appointment(employeeId, startsAt)`
- `Appointment(customerId)`
- `Appointment(serviceId)`

Para verificar que el planner los usa (con volúmenes reales; en tablas chicas puede preferir _seq scan_, por eso se fuerza con `enable_seqscan = off`):

```sql
SET enable_seqscan = off;

-- Revenue por rango de pago → usa Payment_paidAt_idx
EXPLAIN SELECT ROUND(COALESCE(SUM("amount"),0),2)::float8
FROM "Payment"
WHERE "paidAt" >= '2026-01-01' AND "paidAt" < '2027-01-01';

-- Turnos por estado + fecha → usa Appointment_status_startsAt_idx (Index Only Scan)
EXPLAIN SELECT count(*)::int
FROM "Appointment"
WHERE "status" = 'COMPLETED'
  AND "startsAt" >= '2026-01-01' AND "startsAt" < '2027-01-01';

-- Turnos por empleado + fecha → usa Appointment_employeeId_startsAt_idx
EXPLAIN SELECT count(*)::int
FROM "Appointment"
WHERE "employeeId" = '<uuid>'
  AND "startsAt" >= '2026-01-01' AND "startsAt" < '2027-01-01';
```

Verificado localmente con Docker sobre el dataset demo (~3000 turnos / ~2200 pagos): el planner usa `Payment_paidAt_idx` (Index Scan), `Appointment_status_startsAt_idx` y `Appointment_employeeId_startsAt_idx` (Index Only Scan) sin forzar `enable_seqscan`. La constraint `no_overlapping_appointments` y la extensión `btree_gist` quedan intactas.

---

## Frontend

El frontend vive en `../flexio-web` (React + Vite + TypeScript + Tailwind). Corre en `http://localhost:5173` y consume esta API.

---

## Notas y pendientes conocidos

- El módulo de reportes está implementado (ver sección **Reportes**); `GET /reports/appointments?month=` y otros del TODO original quedan fuera de alcance.
- **Recomendación de producto pendiente:** migrar la gestión pública de turnos por teléfono a un código de gestión por turno (ver sección Público). La creación de reservas públicas ya requiere verificación por email; la gestión/cancelación sigue usando el teléfono. No implementado.
- **Reservas públicas pendientes:** viven en `BookingVerification` (no son `Appointment` ni crean `Customer`). Vencen a los `BOOKING_VERIFICATION_TTL_MINUTES` y se limpian con el cron horario; la constraint `no_overlapping_booking_verifications` impide solapamientos entre verificaciones del mismo empleado.
- **Acción manual en despliegues:** el `JWT_SECRET` debe tener al menos 32 caracteres o la API no arranca; revisar `TRUST_PROXY` si hay un proxy inverso adelante y cambiar la clave del admin si aún usa una credencial temporal/débil.
- Lint y TypeScript estricto están limpios (`pnpm lint` y `tsc` sin errores). El proyecto usa `module`/`moduleResolution: NodeNext` y `strict` con `exactOptionalPropertyTypes`.
- Los imports de Prisma usan rutas relativas a `generated/prisma` (no hay alias `@/`).

---

## Features/add-ons y Chat con IA (ADMIN, solo lectura)

El backend organiza las funcionalidades comerciales opcionales como **add-ons** sobre un kernel genérico en `src/common/features/`. El Chat con IA es el primer add-on (`src/ai-chat/`) y se puede apagar o desinstalar sin afectar el core.

### Doble compuerta

Un add-on se habilita solo si se cumplen **las dos condiciones**:

1. **Licencia/entitlement:** su key figura en `FEATURES_LICENSED` (CSV, vacío por defecto). Para el chat: `FEATURES_LICENSED=ai_chat`.
2. **Flag operativo:** la variable de entorno está encendida. Para el chat: `AI_CHAT_ENABLED=true` (default `false`; kill switch inmediato). Además, con el flag encendido es obligatoria la API key del proveedor seleccionado (`AI_CHAT_PROVIDER`: `anthropic`, `openai`, `openrouter`, `gemini` o `deepseek`; default `anthropic`).

Comportamiento:

- Sin licencia, los endpoints del add-on responden `404` con `{ code: "FEATURE_NOT_LICENSED" }` y la feature no aparece en `GET /api/features`.
- Con licencia y flag apagado, el módulo no se registra (las rutas no existen, `404`) o, si estuviera cargado, el guard responde `503 FEATURE_DISABLED`.
- `GET /api/features` (requiere JWT) devuelve solo las features disponibles para el usuario autenticado; el frontend debe basar la visibilidad del chat en esta respuesta.

### Endpoints del chat (requieren JWT ADMIN)

- `POST /api/ai-chat/messages` → stream SSE (`start`, `text_delta`, `tool_started`, `tool_result_summary`, `blocks`, `done`, `error`). Body: `{ message, conversationId?, history? }`.
- `GET /api/ai-chat/conversations?limit=20&cursor=...` → conversaciones propias (si `AI_CHAT_PERSISTENCE_ENABLED=true`).
- `GET /api/ai-chat/conversations/:id/messages` → historial propio.
- `DELETE /api/ai-chat/conversations/:id` → borra una conversación propia.

Ejemplo de uso:

```bash
curl -N -X POST http://localhost:8080/api/ai-chat/messages \
  -H "Authorization: Bearer <JWT_ADMIN>" \
  -H "Content-Type: application/json" \
  -H "Accept: text/event-stream" \
  -d '{"message":"¿Cuánto facturamos este mes comparado con el anterior?"}'
```

El asistente es **de solo lectura**, no genera SQL ni modifica datos. Usa la interfaz `LlmProvider` con un factory seleccionado por `AI_CHAT_PROVIDER`. Anthropic usa el SDK oficial `@anthropic-ai/sdk`; OpenAI, OpenRouter, Gemini y DeepSeek usan sus endpoints compatibles con OpenAI mediante el SDK oficial `openai`.

| `AI_CHAT_PROVIDER`    | API key              | Modelo por defecto (`AI_CHAT_MODEL`) | Base URL por defecto                                       |
| --------------------- | -------------------- | ------------------------------------ | ---------------------------------------------------------- |
| `anthropic` (default) | `ANTHROPIC_API_KEY`  | `claude-haiku-5-5`                   | SDK Anthropic                                              |
| `openai`              | `OPENAI_API_KEY`     | `gpt-4o-mini`                        | `https://api.openai.com/v1`                                |
| `openrouter`          | `OPENROUTER_API_KEY` | `openai/gpt-4o-mini`                 | `https://openrouter.ai/api/v1`                             |
| `gemini`              | `GEMINI_API_KEY`     | `gemini-2.5-flash`                   | `https://generativelanguage.googleapis.com/v1beta/openai/` |
| `deepseek`            | `DEEPSEEK_API_KEY`   | `deepseek-chat`                      | `https://api.deepseek.com/v1`                              |

El modelo es configurable con `AI_CHAT_MODEL` (vacío = default del proveedor) y `AI_CHAT_BASE_URL` permite overridear el endpoint para proxies/gateways. Todas las tools y el contrato SSE son independientes del proveedor; el presupuesto de tokens se controla igual para cualquiera. Las tools reutilizan los servicios de reportes, turnos, caja y clientes existentes, aplican fechas locales `YYYY-MM-DD`, rangos máximos (366 días; 62 en listados de turnos), topes de filas/bytes, PII minimizada/enmascarada y auditoría sin resultados ni notas.

### Límites, presupuesto y retención

- Límites configurables en `.env.template` con prefijo `AI_CHAT_*`: iteraciones, tokens de salida por llamada y por request, timeouts de request/proveedor/stream/tool, reintentos del SDK, historial máximo, concurrencia por usuario, presupuesto diario por usuario e instalación (429 con `Retry-After` hasta medianoche de negocio) y persistencia.
- Tablas del add-on aisladas con prefijo `ai_chat_*` (`ChatConversation`, `ChatMessage`, `AiUsageDaily`, `AiToolCallAudit`), migración propia `prisma/migrations/20261227120000_add_ai_chat`.
- Retención por defecto: conversaciones `30` días, auditoría `180` días, agregados de uso `365` días. Purga manual/cron con `pnpm run purge:ai-chat`. La revisión de cumplimiento con Ley 25.326 y el mecanismo de licenciamiento para venta self-hosted deben validarse con asesoría legal/comercial; esta documentación no es asesoría legal.

### Tests

Los tests usan un `FakeLlmProvider` determinístico y **nunca** llaman a un proveedor real de IA en CI; `AI_CHAT_ENABLED=false` y `FEATURES_LICENSED` vacío son los defaults de test. Ver `docs/ai-chat-plan.md` para el diseño completo, catálogo de tools, threat model, fases y checklist de desinstalación.
