# Runbook de puesta en producción

Guía reutilizable para llevar un sistema a producción y dejarlo operativo, seguro y documentado. Sirve como plantilla para cualquier proyecto (API + frontend + base de datos + email + jobs) y como referencia concreta para Flexio.

> **Cómo usarla en otro proyecto:** copiá este archivo, completá la ficha de la sección 2 y reemplazá los valores entre `<...>`. El apéndice de Flexio (sección 15) es específico de este repositorio.

---

## 1. Principios

- **Un cliente, un despliegue aislado** cuando el producto es single-tenant: dominio, base, credenciales, backups y SMTP propios.
- **Secretos fuera del repositorio**: gestor de secretos o `.env` con permisos `600` en el servidor. Nunca commitear `.env`, tokens ni claves.
- **Producción no es desarrollo**: sin `start:dev`, sin volúmenes de código, sin hot reload, sin Mailpit, sin `seed:demo`.
- **Migraciones explícitas**: en producción se usa `migrate deploy`; nunca `migrate reset`, `db push` ni borrar tablas a mano sin backup probado.
- **Cambios reproducibles**: la misma versión de código y de dependencias debe poder reconstruirse desde el commit y el lockfile.
- **Toda decisión queda documentada**: quién desplegó, qué versión, qué migraciones corrieron, dónde están los backups y cómo se revierte.

---

## 2. Ficha del despliegue (completar por cliente)

| Campo | Valor |
|---|---|
| Proyecto / versión | `<proyecto> @ <commit>` |
| Cliente | `<nombre del cliente>` |
| Fecha y responsable | `<fecha>` / `<persona>` |
| Dominio principal | `https://<dominio>` |
| Frontend | `<url>` / `<hosting>` |
| API | `https://<dominio>/api` / `<hosting>` |
| Base de datos | `<proveedor, host, base>` |
| Proveedor SMTP | `<proveedor>` / `<host SMTP>` |
| Remitente (`MAIL_FROM`) | `<Negocio> <turnos@<dominio>>` |
| DNS / TLS | `<proveedor DNS>` / `<Caddy, Nginx, PaaS>` |
| Backups | `<frecuencia, destino, retención>` |
| Monitoreo / alertas | `<herramienta>` |
| Runbook de incidentes | `<ubicación>` |
| Fecha de entrega | `<fecha>` |

---

## 3. Arquitectura objetivo

```text
                         Internet
                            │
                  https://<dominio>
                            │
                   ┌────────▼─────────┐
                   │  Proxy / TLS     │  HTTPS, redirección, SPA fallback
                   │  Caddy / Nginx   │
                   └───┬──────────┬───┘
                       │          │
              estáticos│          │ /api/*
                       ▼          ▼
                  Frontend      API
                  (build)       (puerto interno)
                                    │
                                    ├──────────────► Base de datos (privada)
                                    │
                                    ▼
                         Proveedor SMTP externo
                                    │
                                    ▼
                         Email del usuario final
```

Recomendaciones generales:

- Un solo dominio para frontend y API evita CORS y simplifica enlaces de email.
- La base de datos no debe estar expuesta a Internet.
- El proxy maneja TLS y aplica límites básicos de tamaño de request.
- El frontend SPA necesita fallback a `index.html` para rutas como `/admin/login` o `/confirmar-turno`.
- Los secrets se inyectan en runtime (API) o en build solo si son públicos (ej. site key de captcha).

---

## 4. Decisiones antes de desplegar

### 4.1 Modelo de hosting

| Opción | Cuándo conviene | Consideraciones |
|---|---|---|
| VPS + Docker Compose | Cliente chico/mediano, control total, costo bajo | Hay que administrar SO, updates, backups, TLS y monitoreo |
| PaaS (Render, Railway, Fly.io) | Despliegue rápido, menos operación | Revisar crons, cold starts, conexiones salientes SMTP y costos |
| Frontend estático (Vercel, Netlify, Cloudflare Pages) | SPA sin SSR | Configurar proxy o URL de API y CORS |
| Base gestionada (Neon, Supabase, RDS) | Menos riesgo operativo | Verificar extensiones, backups, pooling y límites |

### 4.2 Preguntas obligatorias

- ¿La app corre un solo proceso? Si hay crons, colas o rate limit en memoria, **no escalar horizontalmente** sin externalizarlos.
- ¿La base soporta las extensiones que usan las migraciones? (Ej.: `btree_gist` en Flexio.)
- ¿El proveedor de hosting permite conexiones salientes a los puertos SMTP 465/587?
- ¿El dominio se usa también para recibir emails o solo para enviar?
- ¿Hay datos de demo/datos personales que no deben pasar a producción?
- ¿Cómo se hace rollback de aplicación y de migraciones?
- ¿Qué pasa si falla el envío de email? ¿El usuario ve un error claro y no queda basura en la base?

---

## 5. Secretos y variables de entorno

Checklist mínimo:

- [ ] `.env` fuera de Git; permisos `600`; dueño correcto.
- [ ] Secretos únicos por cliente, no compartidos entre deploys.
- [ ] Rotación documentada de credenciales SMTP, JWT y DB.
- [ ] Variables de entorno validadas al arrancar (falla rápido si falta una).
- [ ] Logs sin tokens, contraseñas, direcciones completas ni cuerpos de email.
- [ ] Variables de build (`VITE_*`, `NEXT_PUBLIC_*`) solo para valores públicos.

Plantilla genérica:

```dotenv
NODE_ENV=production
PORT=<puerto>
APP_URL=https://<dominio>
API_URL=https://<dominio>/api

DATABASE_URL=<cadena de conexión>
JWT_SECRET=<secreto aleatorio de 32+ caracteres>
CORS_ORIGIN=https://<dominio>
TRUST_PROXY=<cantidad de proxies delante, 1 si hay uno>

SMTP_HOST=<host del proveedor>
SMTP_PORT=<465 o 587>
SMTP_SECURE=<true para 465, false para 587>
SMTP_USER=<usuario>
SMTP_PASS=<password o API key>
MAIL_FROM=<Nombre> <turnos@<dominio>>
```

---

## 6. Email transaccional y SMTP

### 6.1 Proveedores reales

| Proveedor | Caso de uso | Datos SMTP típicos |
|---|---|---|
| Resend | Empezar rápido, buena DX | `smtp.resend.com`, usuario `resend`, contraseña = API key |
| Postmark | Máxima entregabilidad transaccional | `smtp.postmarkapp.com`, usuario/contraseña = token |
| Brevo | Negocios chicos, panel conocido | `smtp-relay.brevo.com`, login + SMTP key |
| Amazon SES | Volumen alto o entorno AWS | `email-smtp.<región>.amazonaws.com`, credenciales SMTP |
| SendGrid / Mailgun / SMTP2GO | Alternativas según región/precio | Host y credenciales propias |

No usar en producción:

- Mailpit (`localhost:1025`) salvo entorno local.
- SMTP propio tipo Postfix sin gestión de reputación.
- Cuenta personal de Gmail para envíos automáticos.
- Remitente de un dominio que no se controla o no está verificado.

### 6.2 Autenticación de dominio

Antes de habilitar envíos reales:

1. Agregar y verificar el dominio en el proveedor.
2. Publicar registros DNS:
   - **SPF**: autoriza al proveedor a enviar.
   - **DKIM**: firma los mensajes.
   - **DMARC**: política de fallo y reporte.
3. Esperar propagación y verificar con el panel del proveedor.
4. Definir `MAIL_FROM` con un dominio verificado.
5. Si el negocio no recibe respuestas, usar un remitente monitoreado o configurar reenvío. Si el sistema no soporta `Reply-To`, las respuestas van a `MAIL_FROM`.

Ejemplo conceptual:

```text
TXT   @                         v=spf1 include:_spf.proveedor.com ~all
TXT   _dmarc                    v=DMARC1; p=none; rua=mailto:admin@<dominio>
CNAME proveedor._domainkey.<dominio>  -> <valor del proveedor>
```

Empezar con `p=none`, revisar reportes y luego endurecer.

### 6.3 Puertos y TLS

- `SMTP_PORT=465` + `SMTP_SECURE=true`: TLS implícito.
- `SMTP_PORT=587` + `SMTP_SECURE=false`: el cliente negocia STARTTLS.
- `SMTP_PORT=1025`: Mailpit local, no producción.
- El certificado del servidor SMTP debe validarse (no desactivar TLS).

### 6.4 Verificación post-deploy

- [ ] Al arrancar, el chequeo SMTP de la app no deja warnings.
- [ ] Envío real a Gmail, Outlook y un dominio propio.
- [ ] Llega a bandeja de entrada, no a spam.
- [ ] Remitente, asunto y enlaces correctos.
- [ ] El enlace apunta a `https://<dominio>/...`, no a `localhost`.
- [ ] El token/enlace funciona una sola vez y vence.
- [ ] Si el envío falla, la API responde error controlado y no deja registros pendientes.

### 6.5 Diagnóstico de fallas comunes

| Síntoma | Causa probable | Acción |
|---|---|---|
| `ECONNREFUSED 127.0.0.1:1025` | API en contenedor con host `localhost` | Usar host del proveedor o servicio Docker correcto |
| `ETIMEDOUT` / `ECONNREFUSED` a puerto 25/465/587 | Puerto bloqueado o host incorrecto | Verificar firewall/egress y puerto del proveedor |
| `535 Authentication failed` | Usuario/API key inválidos | Regenerar credenciales y revisar si el proveedor usa usuario especial |
| `DNS timeout` / `ENOTFOUND` | DNS del contenedor o host mal resuelto | Verificar resolución dentro del contenedor |
| Llega a spam | SPF/DKIM/DMARC mal o remitente sin verificar | Corregir DNS y revisar reputación/dominio |
| Respuesta `503` en flujo de reserva | Envío de verificación falló | Revisar logs de la API y SMTP; no reintentar sin corregir |

### 6.6 Operación de email

- Revisar cuota/créditos del proveedor y configurar alertas.
- Monitorear rebotes y quejas de spam.
- Rotar API keys si se exponen.
- Mantener un remitente y dominio por cliente.
- No enviar datos sensibles innecesarios en el email.

---

## 7. Base de datos, migraciones y backups

### 7.1 Migraciones

- [ ] Backup antes de migrar cambios importantes.
- [ ] Ejecutar `migrate deploy` en cada despliegue que tenga migraciones nuevas.
- [ ] Nunca `migrate reset`, `db push` ni borrar `_prisma_migrations` en producción.
- [ ] Revisar que el usuario de base tenga permisos para extensiones necesarias.
- [ ] Tener plan de rollback: idealmente compatibilidad hacia atrás o restauración del backup.

### 7.2 Backups

- Backup automático diario como mínimo.
- Copia fuera del servidor y cifrada.
- Definir retención (ej.: 7 diarios, 4 semanales, 3 mensuales).
- **Probar restauración** antes de entregar.
- Documentar dónde se restauran los backups.

Ejemplo con PostgreSQL:

```bash
pg_dump --format=custom --no-owner --no-privileges "$DATABASE_URL" \
  -f "backup-$(date +%Y%m%d-%H%M%S).dump"
```

### 7.3 Datos iniciales y limpieza

- Ejecutar seeds solo si son idempotentes y están pensados para producción.
- Nunca correr seeds de demo en producción.
- Después de crear el admin inicial, cambiar contraseña y retirar credenciales temporales del entorno si ya no se necesitan.
- Para entrega limpia preferir base nueva vacía + `migrate deploy` + seed mínimo; si se reutiliza base, usar backup y limpieza transaccional explícita.

---

## 8. Despliegue paso a paso

### 8.1 Antes de desplegar

- [ ] CI en verde: tests, lint y build.
- [ ] Versión/commit identificado.
- [ ] Backups recientes.
- [ ] Variables de entorno revisadas.
- [ ] Ventana de mantenimiento acordada si hay impacto.
- [ ] Plan de rollback claro.

### 8.2 Construir y aplicar

```bash
# Ejemplo genérico; adaptar al proyecto
pnpm install --frozen-lockfile
pnpm exec prisma generate
pnpm run build

# Base de datos
pnpm exec prisma migrate deploy

# Seed inicial solo si corresponde
pnpm exec prisma db seed

# Arranque en segundo plano (Docker/systemd/PaaS según infra)
docker compose -f compose.prod.yml up -d --build
```

### 8.3 Proxy y frontend

Ejemplo de Caddyfile:

```caddyfile
<dominio> {
    encode zstd gzip

    handle /api/* {
        reverse_proxy 127.0.0.1:<puerto-api>
    }

    root * /srv/<proyecto>/frontend/dist
    try_files {path} /index.html
    file_server
}
```

- Verificar que `/api` no sea recortado por el proxy si la API espera ese prefijo.
- Verificar HTTPS y redirección desde HTTP.
- Verificar que rutas profundas del frontend no den 404.

### 8.4 Smoke tests

```bash
# Salud/versión de API según proyecto
curl -fsS "https://<dominio>/api/<endpoint-publico>" > /dev/null

# Frontend y ruta profunda SPA
curl -fsSI "https://<dominio>/" | head -n 1
curl -fsSI "https://<dominio>/<ruta-spa>" | head -n 1

# TLS y certificado
curl -fsSI "https://<dominio>/" | grep -i "strict-transport-security" || true
```

Pruebas funcionales mínimas:

- [ ] Flujo principal de punta a punta (crear, confirmar, listar, cancelar).
- [ ] Login admin y cambio de contraseña si aplica.
- [ ] Email real recibido y enlace funcionando.
- [ ] Error controlado con dato inválido.
- [ ] Logs sin errores inesperados.

---

## 9. Rollback

- **Aplicación:** volver al commit/imagen anterior y redeploy.
- **Variables:** restaurar versión previa desde gestor de secretos/backup.
- **Base:** evitar rollback destructivo; preferir migraciones compatibles o restaurar backup en base nueva.
- **Email:** si el proveedor falla, no borrar datos; corregir configuración y reintentar flujo.

Documentar en el incidente: hora, versión, cambio, impacto, decisión y verificación posterior.

---

## 10. Seguridad de producción

- [ ] SSH por clave, sin login por contraseña.
- [ ] Firewall: solo 22, 80 y 443 (o los estrictamente necesarios).
- [ ] Base de datos sin exposición pública.
- [ ] HTTPS obligatorio; HSTS según política.
- [ ] Backups cifrados y con acceso restringido.
- [ ] Dependencias actualizadas y auditoría de vulnerabilidades.
- [ ] Documentación de API (`/apiDoc`, Swagger) restringida o deshabilitada en producción.
- [ ] CORS limitado al origen real.
- [ ] `TRUST_PROXY` correcto si hay proxy.
- [ ] Rate limiting funcionando con IP real.
- [ ] Captcha/configuración anti-abuso activa si corresponde.
- [ ] Logs centralizados o al menos persistentes con rotación.

---

## 11. Monitoreo y operación diaria

Mínimo recomendable:

- Chequeo externo de disponibilidad del frontend y endpoint público de API.
- Alerta si el proceso se reinicia repetidamente.
- Revisión de logs de errores 5xx, SMTP y base de datos.
- Alerta de espacio en disco y uso de memoria.
- Alerta de vencimiento del certificado TLS (aunque el proxy lo renueve).
- Verificación periódica de backups.
- Registro de despliegues y cambios.

Runbook de incidentes:

1. Confirmar impacto (frontend, API, DB o email).
2. Revisar logs y estado de contenedores/servicios.
3. Si hubo deploy reciente, evaluar rollback.
4. No borrar datos ni migrar a ciegas.
5. Comunicar estado al cliente.
6. Documentar causa raíz y acción correctiva.

---

## 12. Entrega y offboarding

### Entrega

- URLs, credenciales de admin y proceso de cambio de contraseña.
- Proveedor SMTP, dominio verificado y contacto de soporte.
- Ubicación de backups y procedimiento de restauración.
- Contacto de soporte/incidentes y ventana de mantenimiento.
- Checklist firmado de pruebas realizadas.

### Baja / limpieza de un cliente

1. Acordar ventana y alcance.
2. **Detener la API** para evitar crons, recordatorios y escrituras.
3. Hacer backup final y verificar restauración.
4. Exportar/eliminar datos según contrato.
5. Rotar o revocar credenciales: DB, SMTP, JWT, panel admin.
6. Eliminar contenedores, volúmenes, DNS y accesos.
7. Registrar evidencia de la baja.

Para dejar un sistema limpio sin dar de baja:

- Preferir base nueva + `migrate deploy` + seed inicial.
- Si se reutiliza la base, truncar solo tablas de negocio en transacción, sin tocar `_prisma_migrations`, y conservar backup.
- Reiniciar la API para limpiar cachés en memoria.
- Rotar `JWT_SECRET` y verificar que no queden turnos/verificaciones pendientes.

---

## 13. Automatización: elección de lenguaje

Si el proyecto necesita scripts de operación, elegir según el trabajo:

| Necesidad | Lenguaje recomendado | Motivo |
|---|---|---|
| Orquestación de deploy, backups, chequeos de host/red | **Bash** | Ya está en el servidor, pocas dependencias, transparente para operaciones |
| Integración con la app, migraciones, seeds, tests HTTP | **Node/TypeScript (o el lenguaje del proyecto)** | Reutiliza tipos, cliente HTTP y configuración existente |
| CLI portable, chequeos de red/DNS/TLS, alto rendimiento sin runtime | **Go** | Binario único, rápido, buena librería estándar |
| Procesamiento de datos o integración con herramientas existentes | **Python** solo si aporta valor real | Cómodo, pero requiere entorno y dependencias; no es la primera opción para scripts simples |

Recomendación general: **Bash para pegar los comandos de despliegue y Node/TypeScript para lógica propia de la aplicación**. Evitar scripts complejos en Python si una herramienta del stack o un binario de Go resuelve mejor el problema.

---

## 14. Checklist maestro

### Antes de salir a producción

- [ ] Dominio y DNS configurados.
- [ ] HTTPS funcionando y SPA fallback probado.
- [ ] API en modo producción, sin watch ni volúmenes de desarrollo.
- [ ] Variables de entorno completas y secretas.
- [ ] Base de datos privada, migraciones aplicadas y backups probados.
- [ ] Seed inicial ejecutado solo si corresponde.
- [ ] Sin datos de demo.
- [ ] SMTP real configurado; Mailpit apagado.
- [ ] Dominio de email verificado (SPF/DKIM/DMARC).
- [ ] Email de prueba recibido y enlace correcto.
- [ ] CORS, `TRUST_PROXY` y rate limit revisados.
- [ ] Captcha configurado en ambos lados o desactivado en ambos.
- [ ] Una sola instancia si hay crons en memoria.
- [ ] Logs y monitoreo básicos.
- [ ] Runbook y plan de rollback documentados.

---

## 15. Apéndice: Flexio (`flexio-api-core` + `flexio-web`)

### 15.1 Arquitectura específica

- **Un despliegue por cliente** (single-tenant).
- Frontend React/Vite consume `/api` en el mismo dominio.
- API NestJS con prefijo global `/api` y Swagger en `/apiDoc`.
- PostgreSQL con extensión `btree_gist` usada por constraints de solapamiento.
- Crons en proceso:
  - `NotificationsCron`: recordatorios cada hora.
  - `BookingVerificationCron`: limpieza horaria de verificaciones vencidas.
- **Mantener una sola instancia de API** mientras los crons y el rate limit estén en memoria.
- Frontend rutas públicas relevantes: `/`, `/confirmar-turno`, `/mi-turno`; admin en `/admin/login`.

### 15.2 Variables de producción

```dotenv
PORT=8080
DATABASE_URL="postgresql://<usuario>:<pass>@<host>:5432/<db>?schema=public"
JWT_SECRET="<mínimo 32 caracteres aleatorios>"
CORS_ORIGIN="https://turnos.<dominio-cliente>"
FRONTEND_URL="https://turnos.<dominio-cliente>"
BUSINESS_TIMEZONE="America/Argentina/Buenos_Aires"
CANCELLATION_CUTOFF_HOURS=2
TRUST_PROXY=1

SMTP_HOST="smtp.resend.com"
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER="resend"
SMTP_PASS="<API key>"
MAIL_FROM="<Nombre del negocio> <turnos@<dominio-cliente>>"

BOOKING_VERIFICATION_TTL_MINUTES=15
MAX_ACTIVE_BOOKINGS_PER_CONTACT=2
BOOKING_VERIFICATION_COOLDOWN_SECONDS=60

TURNSTILE_SECRET_KEY="<opcional>"
SEED_ADMIN_EMAIL="admin@<dominio-cliente>"
SEED_ADMIN_PASSWORD="<contraseña temporal de 12+ caracteres>"
```

Frontend (en build, si se usa Turnstile):

```dotenv
VITE_TURNSTILE_SITE_KEY="<site key pública de Cloudflare>"
```

Notas:

- `CORS_ORIGIN` y `FRONTEND_URL` deben usar el dominio real con HTTPS.
- Si la API corre en Docker Compose de desarrollo, `compose.yml` fuerza `SMTP_HOST=mailpit`; en producción no usar Mailpit.
- Si Turnstile está activo en la API, el frontend debe compilarse con `VITE_TURNSTILE_SITE_KEY`; si no, dejar ambos vacíos.
- `TRUST_PROXY=1` detrás de Caddy/Nginx. Si no hay proxy, `0`.

### 15.3 Base de datos y seeds

```bash
pnpm install --frozen-lockfile
pnpm exec prisma generate
pnpm run build

# Aplicar migraciones (incluye btree_gist; verificar permisos en DB gestionada)
pnpm exec prisma migrate deploy

# Crear admin inicial (requiere SEED_ADMIN_EMAIL y SEED_ADMIN_PASSWORD)
pnpm exec prisma db seed
```

- `pnpm run seed:demo` está bloqueado en producción y no debe ejecutarse.
- El admin creado queda con `mustChangePassword: true`; ingresar, cambiar contraseña y luego retirar `SEED_ADMIN_PASSWORD` del entorno si no se volverá a sembrar.

### 15.4 Arranque en producción

Usar el `Dockerfile` existente, que compila y ejecuta:

```bash
node dist/src/main.js
```

No usar el `compose.yml` de desarrollo tal cual porque levanta Mailpit, monta el código y corre `start:dev`. Crear un `compose.prod.yml` (o equivalente) con:

- API con imagen construida y comando de arranque de producción.
- Migraciones ejecutadas antes de arrancar (o en el pipeline de deploy).
- PostgreSQL sin puerto público.
- Sin Mailpit.
- Sin volúmenes de código.
- Red interna entre API y DB.

### 15.5 Flujo de email esperado

1. `POST /api/public/appointments` valida email obligatorio, crea una `BookingVerification` y envía el email.
2. Respuesta `202 { message, expiresAt }`.
3. Si falla el envío, se borra la verificación y responde `503`.
4. El email enlaza a `${FRONTEND_URL}/confirmar-turno?token=...`.
5. La página pide confirmar y llama a `POST /api/public/appointments/verify`.
6. Éxito: `200` con turno creado; token de un solo uso. Error de token: `400 "Enlace inválido o vencido"`.

Prueba real recomendada:

```bash
# 1) Pedir reserva con email propio (reemplazar IDs/fecha por datos válidos)
curl -sS -X POST "https://<dominio-cliente>/api/public/appointments" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Prueba Producción",
    "phone": "+5491100000000",
    "email": "tu-email@example.com",
    "employeeId": "<uuid>",
    "startsAt": "<ISO futuro>"
  }'

# 2) Revisar email y abrir el enlace /confirmar-turno?token=...
# 3) Verificar que el turno aparezca en /mi-turno
```

### 15.6 Backup de Flexio

```bash
docker compose -f compose.prod.yml exec -T postgres pg_dump \
  -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-privileges \
  > "flexio-$(date +%Y%m%d-%H%M%S).dump"
```

Verificar restauración en una base temporal antes de confiar en el backup.
