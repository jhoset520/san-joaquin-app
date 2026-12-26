# Sistema de Gestión y Trazabilidad de Beneficios Navideños

Aplicación web para inscribir a niños y niñas beneficiarios de la campaña navideña de una municipalidad, validar la entrega del juguete escaneando la cédula del tutor y auditar todo el proceso con una bitácora inmutable.

> Proyecto académico (INACAP, 2026) basado en el caso de la comuna de San Joaquín. No es un sistema oficial de la Municipalidad y todos los datos del repositorio son ficticios.

**Demo:** https://san-joaquin-app.vercel.app · **Estado de la API:** https://san-joaquin-app.vercel.app/api/health

![Monitor ejecutivo](docs/capturas/16-dashboard-kpi.png)

## Funcionalidades

- **Inscripción** de beneficiarios con RUT (validación Módulo 11) o IPE, tramos etarios 0-3, 4-7 y 8-10.
- **Duplicidad social:** un mismo menor inscrito en otra junta de vecinos no se bloquea; queda **OBSERVADO** con justificación obligatoria y pasa a una bandeja de revisión.
- **Entrega en terreno** desde el celular: lectura del QR (cédula nueva) o PDF417 (cédula antigua) con ZXing y verificación de que el RUN coincide con el tutor. Incluye retiro subsidiario y validación manual con motivo.
- **Monitor ejecutivo** por territorio y tramo (comprados, asignados, entregados, pendientes) con actualización periódica.
- **Proyección de demanda** para la próxima compra a partir del historial de campañas.
- **Bitácora de auditoría** encadenada con SHA-256, verificación de integridad y exportación CSV.
- **Usuarios y roles:** sin autoregistro; las cuentas se crean con clave temporal y cambio obligatorio en el primer ingreso.

| Rol | Alcance |
|---|---|
| Administrador municipal | Todos los permisos |
| Supervisor municipal | Usuarios, revisión de observados, reversión de entregas, dashboard, auditoría, reportes y compras |
| Representante de junta de vecinos | Inscripción y entrega, solo dentro de su territorio |

## Stack

| Capa | Tecnología |
|---|---|
| Frontend | React 19, Vite, ZXing (lector QR/PDF417) |
| API | Node.js 22, Express 5, zod, JWT, bcrypt |
| Base de datos | PostgreSQL en Supabase |
| Despliegue | Vercel (sitio estático + función serverless en el mismo dominio) |
| Pruebas | Vitest, Supertest, PGlite (PostgreSQL embebido), autocannon |
| CI | GitHub Actions: Gitleaks, npm audit, lint, pruebas y build en cada push |

## Arquitectura

```
Navegador / celular
        │  HTTPS · JSON · Authorization: Bearer <JWT>
        ▼
Frontend React (Vercel, sitio estático)
        │  /api/* en el mismo dominio
        ▼
API REST Express (Vercel, función serverless api/index.js)
  helmet · CORS · rate limit · zod · JWT HS256 · RBAC por permisos
        │  TLS
        ▼
PostgreSQL (Supabase)
  tablas relacionales + bitácora JSONB inmutable encadenada con SHA-256
  RLS activo y permisos revocados para la anon key: solo la API accede
```

Más detalle: [endpoints de la API](docs/API.md), [modelo de datos](docs/modelo-datos/modelo_datos.png) y [diagramas de arquitectura](docs/arquitectura/).

## Seguridad

- Contraseñas con bcrypt y política de complejidad; tiempo de respuesta igualado para no revelar qué cuentas existen.
- Bloqueo de cuenta tras 5 intentos fallidos (en la BD) y rate limit por IP en el login.
- JWT con emisor, audiencia y expiración; revocación inmediata con `token_version` al cambiar la clave o desactivar la cuenta.
- RBAC por permisos cargados desde la BD en cada solicitud, con alcance territorial y protección contra escalamiento de privilegios.
- Validación de toda entrada con zod y consultas parametrizadas.
- Cabeceras de seguridad con helmet y CORS restringido a orígenes conocidos.
- Neutralización de inyección de fórmulas en los CSV exportados.
- Bitácora protegida por triggers contra `UPDATE`, `DELETE` y `TRUNCATE`, con verificación de la cadena de hash.
- En cada push, la CI busca secretos en todo el historial con Gitleaks y bloquea dependencias con vulnerabilidades altas o críticas (`npm audit`).

## Ejecutar en local

No requiere Supabase: el modo local levanta la API con PostgreSQL embebido y datos de ejemplo.

```bash
npm install && npm install --prefix server
npm run dev:local --prefix server   # API en http://localhost:3000
npm run dev                         # frontend en http://localhost:5173
```

Las cuentas de ejemplo del modo local están en el encabezado de [server/db/datos_prueba.sql](server/db/datos_prueba.sql).

## Pruebas

```bash
npm test --prefix server              # 84 pruebas: dominio, seguridad de la API e integración sobre PostgreSQL
npm run verificar-bd --prefix server  # ejecuta schema.sql + datos_prueba.sql y comprueba restricciones
BASE_URL=<url> npm run smoke --prefix server               # pruebas de humo contra un entorno desplegado
BASE_URL=<url> TOKEN=<jwt> npm run load-test --prefix server
```

El [plan de pruebas](docs/PLAN_PRUEBAS.md) tiene la matriz de casos y los hallazgos corregidos. Los resultados medidos en producción están en [docs/evidencias/pruebas/produccion](docs/evidencias/pruebas/produccion/).

## Despliegue

1. **Base de datos:** crear `server/.env` desde [server/.env.example](server/.env.example) y aplicar la migración idempotente:
   ```bash
   npm run migrate --prefix server
   npm run crear-admin --prefix server -- admin@dominio.cl "Administrador"
   ```
2. **Vercel:** definir `DATABASE_URL` (Transaction pooler de Supabase, puerto 6543), `JWT_SECRET` (32 caracteres o más) y `CORS_ORIGINS`, y publicar con `npx vercel --prod` o conectando el repositorio.
3. Verificar `/api/health` → `{"estado":"ok","db":"ok"}`.

El workflow `keepalive.yml` consulta `/api/health` a diario para que el proyecto gratuito de Supabase no se pause. El [plan de mantenimiento](docs/PLAN_MANTENIMIENTO.md) describe respaldos, rotación de secretos e incidentes.

## Capturas

| Inscripción | Entrega con escáner | Auditoría |
|---|---|---|
| ![Inscripción](docs/capturas/07-inscripcion-rut.png) | ![Entrega](docs/capturas/11-entrega-escaner.png) | ![Auditoría](docs/capturas/23-auditoria.png) |
