# Sistema Municipal de Gestión y Trazabilidad de Beneficios — San Joaquín

Proyecto Integrado TIHI43 · Evaluación 4: entrega final y defensa técnica.

## Arquitectura

```
Navegador / móvil (JJVV en terreno)
        │  HTTPS
        ▼
Frontend SPA React + Vite ──────────────► Vercel
        │  HTTPS · JSON · Authorization: Bearer <JWT>
        ▼
API REST Node.js + Express ─────────────► Render
  helmet · CORS · rate limit · zod · JWT HS256 · RBAC por permisos
        │  TLS (pg)
        ▼
Supabase PostgreSQL ─────────────────────► nube
  · SQL relacional: usuarios, roles, permisos, territorios, jjvv,
    beneficiarios, compras_juguetes
  · Bitácora JSONB (documento no estructurado) inmutable y
    encadenada con SHA-256: bitacora_auditoria
  · RLS activo y sin permisos para la anon key: sólo la API accede
```

| Carpeta | Contenido |
|---|---|
| `src/` | Frontend (vistas por rol, escáner de cédula con ZXing) |
| `server/src/` | API REST (rutas, middleware JWT/RBAC, lógica de negocio) |
| `server/db/schema.sql` | Migración idempotente de la base de datos |
| `server/test/` | Pruebas unitarias, de seguridad y de integración con PostgreSQL real |
| `server/db/datos_prueba.sql` | Datos de prueba (DML): 5 cuentas de demostración, 3 compras, 120 beneficiarios |
| `server/scripts/` | Migración, carga de datos de prueba, primer administrador, smoke test, prueba de carga, verificación del script de BD, modo local |
| `docs/` | Endpoints, plan de pruebas, plan de mantenimiento y guía de defensa |
| `docs/modelo-datos/` | Diagrama del modelo de datos (PNG y PDF) |
| `docs/informe/` | Informe final en Word |
| `docs/manual/capturas/`, `docs/evidencias/` | Capturas del manual de usuario, del código y de las pruebas |
| `scripts/empaquetar-entrega.ps1` | Arma `EntregaFinal_GrupoX_TIHI43.zip` según la pauta |

## Ejecutar en local (sin Supabase)

```bash
npm install && npm install --prefix server
npm run dev:local --prefix server       # API + PostgreSQL embebido con datos de ejemplo (puerto 3000)
npm run dev                              # frontend en http://localhost:5173
```

El modo local carga `server/db/schema.sql` y `server/db/datos_prueba.sql`; las cuentas de ensayo están en el encabezado de ese archivo. Incluye una cuenta con clave temporal (`nuevo@sanjoaquin.cl`) para ensayar el cambio obligatorio.

## Pruebas

```bash
npm test --prefix server                 # 84 pruebas: unitarias, seguridad, flujos E2E y script de BD sobre PostgreSQL
npm run verificar-bd --prefix server     # ejecuta schema.sql + datos_prueba.sql y prueba restricciones e integridad
BASE_URL=https://<api>.onrender.com npm run smoke --prefix server
BASE_URL=https://<api>.onrender.com TOKEN=<jwt> npm run load-test --prefix server
```

Los scripts `smoke` y `load-test` guardan un JSON de evidencia con fecha y hora (`evidencia-*.json`).
Las instrucciones están en [docs/PLAN_PRUEBAS.md](docs/PLAN_PRUEBAS.md).

## Despliegue

### 1. Base de datos (Supabase)
1. En Supabase, abrir **Project Settings → Database → Connection string → URI**, en modo **Session pooler** (puerto 5432, compatible con IPv4).
2. Crear `server/.env` a partir de `server/.env.example` con `DATABASE_URL` y un `JWT_SECRET` largo.
3. Aplicar la migración (no borra datos existentes):
   ```bash
   npm run migrate --prefix server
   ```
   También se puede pegar `server/db/schema.sql` en el **SQL Editor** de Supabase.
4. Cargar los datos de prueba para la demo (cuentas en el encabezado de `server/db/datos_prueba.sql`):
   ```bash
   npm run seed --prefix server
   ```
   Para la evidencia del informe (sección 4.2), ejecutar `script_bd.sql` (generado por el script de empaquetado) en el **SQL Editor** y capturar la pantalla con el resultado.
   **Después de la defensa**, desactivar o restablecer las cuentas de demostración, porque sus claves son públicas.
5. Para producción real, en lugar de los datos de prueba, crear el primer administrador. La clave temporal se muestra una sola vez:
   ```bash
   npm run crear-admin --prefix server -- admin@sanjoaquin.cl "Administrador DIDECO"
   ```

> ⚠ La migración **cierra el acceso directo con la anon key**. Desde ese momento, la versión anterior del frontend deja de funcionar. Hay que desplegar el backend y el frontend nuevos a la vez.

### 2. Backend (Render)
1. Subir el repositorio a GitHub.
2. En Render, ir a **New → Blueprint**, elegir el repositorio y confirmar. Render usa `render.yaml`.
3. Completar las variables `DATABASE_URL` y `CORS_ORIGINS`. `CORS_ORIGINS` es la URL exacta de Vercel, sin `/` final.
4. Verificar `https://<servicio>.onrender.com/api/health` → `{"estado":"ok","db":"ok"}`.

> El plan gratuito de Render se suspende tras 15 min sin uso y tarda ~50 s en despertar. **Abrir `/api/health` unos minutos antes de la demo.**

### 3. Frontend (Vercel)
1. En **Settings → Environment Variables**, crear `VITE_API_URL=https://<servicio>.onrender.com`.
2. Volver a desplegar con `vercel --prod` o con un push. El escáner de cédula requiere HTTPS, y Vercel ya lo provee.

### 4. Integración continua y keepalive
`.github/workflows/ci.yml` ejecuta lint, pruebas y build en cada push. Vercel y Render despliegan automáticamente desde `main`.

`.github/workflows/keepalive.yml` consulta `/api/health` cada 10 minutos en horario hábil para que Render no se suspenda (y Supabase no se pause) antes de la demo. Requiere crear el secreto **`API_URL`** en GitHub (**Settings → Secrets and variables → Actions**) con la URL de Render, sin `/` final.

## Entrega final (EV4)

1. Completar los marcadores amarillos del informe `docs/informe/Informe_Final_GrupoX_TIHI43.docx`: logo de INACAP, integrantes con RUT, la captura del SQL Editor de Supabase (sección 4.2) y los enlaces del Anexo A. Al abrirlo, Word pregunta si desea actualizar los campos: responder **Sí** para generar los índices con sus páginas.
2. Exportar el informe a PDF desde Word (**Archivo → Exportar → PDF**) y guardarlo en `docs/informe/`.
3. Completar `entrega/enlace_github.txt` con las URL reales.
4. Generar el ZIP (cambiar `X` por el número de grupo):
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/empaquetar-entrega.ps1 -Grupo X
   ```
   Queda en `entrega/EntregaFinal_GrupoX_TIHI43.zip`. El script avisa si quedan marcadores sin completar.

Para la presentación: [docs/GUIA_DEFENSA.md](docs/GUIA_DEFENSA.md) (propuesta de valor, guion y preguntas probables) y [docs/PLAN_MANTENIMIENTO.md](docs/PLAN_MANTENIMIENTO.md).

## Guion resumido de la demo (detalle en `docs/GUIA_DEFENSA.md`)

| Flujo | Qué mostrar |
|---|---|
| 1 · Autenticación | En el login no hay registro: "¿No tiene cuenta?" explica que no existe autoregistro, y `POST /api/auth/registro` responde 403. El Supervisor crea un Representante JJVV, aparece la clave temporal y se ingresa con ella → **pantalla de cambio obligatorio**. |
| 2 · Registro | Inscribir con RUT, inscribir con IPE y luego repetir el RUT desde **otra** JJVV → modal de duplicidad → justificación → **OBSERVADO**. |
| 3 · Terreno | En el celular: **Entregar** → escanear el QR de la cédula del tutor. Si el RUN no coincide, el sistema lo rechaza. Para un tutor sin RUN: **Retiro subsidiario** con observación. |
| 4 · Dashboard | Con el Supervisor: monitor en vivo (7 territorios × tramos 0-3/4-7/8-10, comprados/asignados/entregados/pendientes), bandeja de observados, auditoría → **Verificar integridad** → **Reporte Contraloría (CSV)**. |
