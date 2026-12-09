# Guía para la defensa técnica — EV4 (16 de diciembre de 2026)

## 1. Propuesta de valor (CE 4.1.3)

Cada cuello de botella del proceso manual se conecta con una función del sistema y con un indicador que se puede mostrar en la demo.

| Cuello de botella del proceso manual | Qué hace el sistema | Indicador visible en la demo |
|---|---|---|
| Un menor inscrito en dos JJVV consume dos juguetes | Detecta el duplicado en toda la comuna, exige una justificación y lo deja OBSERVADO para revisión | Contador de observados y bandeja del Supervisor |
| Cualquier persona podía retirar el regalo | Compara el RUN de la cédula escaneada con el del tutor registrado | Rechazo `RUN_NO_COINCIDE` |
| Sin evidencia para Contraloría | Bitácora inmutable con cadena de hash y reporte CSV | **Verificar integridad** → íntegra |
| Compras de juguetes estimadas sin datos | Proyección por tramo con el histórico de inscritos | Tabla de analítica predictiva |
| La Municipalidad no sabía el avance hasta el final | Monitor en vivo por territorio y tramo, actualizado cada 15 s | Avance por territorio en el dashboard |
| Consolidar planillas de cada JJVV a mano | Un solo padrón en la nube; la nómina se descarga en CSV | Botón **Nómina CSV** |

### Retorno de la inversión (modelo para completar con datos reales)

No hay que presentar cifras inventadas. Pidan a la Municipalidad, o declaren como supuesto, los valores de la columna "Supuesto" y calculen:

| Variable | Supuesto | Fuente |
|---|---|---|
| B: beneficiarios por campaña | _[completar]_ | Nómina del año anterior |
| d: tasa de duplicados detectados | _[completar, %]_ | Bandeja de observados rechazados |
| C: costo promedio de un juguete (CLP) | _[completar]_ | Órdenes de compra de Mercado Público |
| H: horas de funcionarios para consolidar planillas y armar reportes | _[completar]_ | Entrevista a DIDECO |
| V: valor hora de un funcionario (CLP) | _[completar]_ | Escala municipal |
| I: costo anual de infraestructura | USD 0 en planes gratuitos; consultar el precio de los planes pagados | Vercel y Supabase |

- **Ahorro por duplicados evitados** = B × d × C
- **Ahorro en horas de trabajo** = H × V
- **ROI** = (ahorro por duplicados + ahorro en horas − I) ÷ I. Con infraestructura gratuita el costo es cero; en ese caso presenten el ahorro anual en pesos en vez de un porcentaje.

Además hay beneficios difíciles de valorar en dinero que conviene mencionar: menor riesgo de observaciones de Contraloría, entregas más rápidas en terreno y datos para negociar la próxima licitación.

### Mantenimiento (CE 4.1.4)

Resumir en una lámina el contenido de [PLAN_MANTENIMIENTO.md](PLAN_MANTENIMIENTO.md): calendario según la campaña, respaldos, actualización de dependencias, respuesta a incidentes y responsables.

## 2. Lista de verificación antes de la demo

- [ ] 10 minutos antes: abrir `https://san-joaquin-app.vercel.app/api/health` y confirmar `"db":"ok"`.
- [ ] Probar el ingreso con las 4 cuentas de demostración (`admin@`, `supervisor@`, `jjvv1@`, `jjvv2@sanjoaquin.cl`).
- [ ] Celular con datos móviles y el permiso de cámara concedido al sitio de Vercel; tener a mano una cédula real del tutor de prueba.
- [ ] Un menor de prueba ya inscrito en la JJVV 2, para demostrar la duplicidad desde la JJVV 1.
- [ ] Plan B si falla la red: `npm run dev:local --prefix server` y `npm run dev` en un notebook (misma app, BD embebida con los mismos datos).
- [ ] Repositorio de GitHub abierto en `server/src/routes/beneficiarios.js` y `server/db/schema.sql`, por si piden ver código.

## 3. Guion de la demo (12 minutos)

| Min | Quién | Flujo | Qué mostrar |
|---|---|---|---|
| 0–2 | Integrante 1 | Contexto y valor | Los cuellos de botella y la arquitectura de tres capas (React y API en Vercel, PostgreSQL en Supabase) |
| 2–4 | Integrante 2 | Autenticación | Sin autoregistro; clave incorrecta con mensaje genérico; el Supervisor crea un Representante; ingreso con clave temporal y cambio obligatorio |
| 4–7 | Integrante 3 | Registro y terreno | Inscripción con RUT y con IPE; duplicado desde otra JJVV → OBSERVADO; entrega escaneando la cédula desde el celular; RUN equivocado → rechazo |
| 7–10 | Integrante 4 | Gestión municipal | Monitor en vivo (actualiza la entrega recién hecha); bandeja de observados; proyección de compras; bitácora → Verificar integridad → Reporte Contraloría |
| 10–12 | Todos | Calidad y mantenimiento | CI en GitHub Actions con 84 pruebas; plan de mantenimiento; preguntas |

Ajusten los nombres. La pauta exige que **todos** los integrantes defiendan; cada uno debe poder explicar también las partes de los demás.

## 4. Preguntas técnicas probables

**¿Por qué una API intermedia y no Supabase directo desde React?**
Porque todo lo que corre en el navegador es visible y modificable. La versión anterior tenía las credenciales en el bundle y el rol lo elegía el usuario. Con la API, la autorización, las validaciones y la auditoría ocurren en el servidor; la base de datos tiene RLS activo y los roles públicos de Supabase sin permisos.

**¿Cómo funciona el JWT y cómo se revoca una sesión?**
El token se firma con HS256, con emisor y audiencia fijos, y dura 8 horas. En cada petición la API vuelve a leer al usuario: si está desactivado, o si su `token_version` cambió (al cambiar o restablecer la clave), el token se rechaza aunque no haya vencido.

**¿Por qué no hay UNIQUE sobre el RUT del menor?**
Porque la normativa comunal no permite negar el beneficio por un duplicado justificado. El control lo hace la API en una transacción con `pg_advisory_xact_lock` por identificador, para que dos inscripciones simultáneas no pasen el control a la vez.

**¿Cómo se garantiza que la bitácora no fue alterada?**
Los triggers bloquean UPDATE, DELETE y TRUNCATE. Además, cada evento guarda el hash SHA-256 del anterior: si alguien desactiva los triggers y modifica un registro, `/api/auditoria/verificar` recalcula la cadena y devuelve `integra=false` con la lista de eventos alterados.

**¿Qué pasa si dos dirigentes entregan el mismo regalo al mismo tiempo?**
La entrega bloquea la fila con `SELECT … FOR UPDATE`. La segunda transacción espera, ve el estado Entregado y responde 409.

**¿Cómo evitan la inyección SQL y el XSS?**
Todas las consultas usan parámetros (`$1`, `$2`). Las entradas se validan con zod; los nombres sólo aceptan letras. React escapa el contenido al mostrarlo, y el CSV neutraliza las celdas que empiezan con `=`, `+`, `-` o `@`.

**¿Cómo se agrega un rol nuevo, por ejemplo para jardines infantiles?**
Desde Usuarios y roles se crea el rol y se marcan sus permisos. El código autoriza por permiso, no por nombre de rol, así que no hay que programar nada.

**¿Qué normalización tiene el modelo?**
3FN en las tablas transaccionales, con tres desnormalizaciones justificadas: el territorio en beneficiarios (fotografía histórica y compatibilidad), y el correo como texto y el JSONB en la bitácora (debe sobrevivir a cualquier cambio en otras tablas). El detalle está en la sección 4.1 del informe.

**¿Por qué la API corre en Vercel y no en un servidor propio?**
Vercel ejecuta la misma aplicación Express como función serverless en el mismo dominio del frontend (`/api`). No hay un servidor que mantener encendido, el certificado HTTPS es automático y no hace falta configurar CORS entre dominios. En local la misma API corre con `npm run dev --prefix server`.

**¿Qué pasa si se cae Vercel o Supabase el día de la entrega?**
Los datos persisten en Supabase. El plan B de la demo es el modo local. Para producción real, el plan de mantenimiento recomienda planes pagados durante la campaña y respaldos semanales con `pg_dump`.

**¿Cómo probaron el sistema?**
84 pruebas automatizadas (unitarias, de seguridad y de integración sobre PostgreSQL real con PGlite), un smoke test de 15 casos contra la API desplegada y una prueba de carga con autocannon. La CI las ejecuta en cada push.
