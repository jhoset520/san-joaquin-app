# Plan de mantenimiento (CE 4.1.4)

Este plan define cómo se mantiene operativo y seguro el sistema después de la entrega: quién hace qué, cuándo y con qué procedimiento.

## 1. Tipos de mantenimiento

| Tipo | Qué cubre | Ejemplos en este sistema |
|---|---|---|
| Correctivo | Fallas reportadas en producción | Un RUT válido rechazado, error al exportar el CSV |
| Preventivo | Evitar fallas antes de que ocurran | Actualizar dependencias, respaldar la BD, revisar la integridad de la bitácora |
| Adaptativo | Cambios del entorno o de la normativa | Ley 21.719 de datos personales, cambio de proveedor de la nube, nueva cédula de identidad |
| Perfectivo | Mejoras pedidas por la Municipalidad | Nuevos roles (jardines, clubes), integración con Mercado Público, notificaciones |

## 2. Calendario según el ciclo de la campaña

El beneficio es estacional, así que la carga de trabajo se concentra antes y durante diciembre.

| Etapa | Cuándo | Tareas |
|---|---|---|
| Fuera de campaña | Enero a agosto | Respaldo mensual; actualizar dependencias; desactivar cuentas de dirigentes que dejaron el cargo; aplicar la política de retención de datos (sección 6). |
| Preparación | Septiembre a octubre | Crear o reactivar las cuentas de cada JJVV; registrar las órdenes de compra; revisar la proyección de demanda; ejecutar `npm test`, el smoke test y la prueba de carga contra producción. |
| Inscripción y entrega | Noviembre a diciembre | Monitoreo diario de `/api/health`; respaldo semanal; atención de cuentas bloqueadas y de la bandeja de observados el mismo día. |
| Cierre | Enero | Exportar el reporte de Contraloría y la nómina; verificar la integridad de la bitácora; respaldo final de la campaña. |

## 3. Tareas preventivas recurrentes

| Tarea | Frecuencia | Procedimiento |
|---|---|---|
| Verificar el servicio | Diaria en campaña | Abrir `https://<api>/api/health` → `{"estado":"ok","db":"ok"}`. El workflow `keepalive.yml` lo consulta cada 10 minutos en horario hábil. |
| Verificar la bitácora | Semanal en campaña | Pestaña Auditoría → **Verificar integridad**. Si responde `integra=false`, seguir la sección 5. |
| Respaldo de la BD | Semanal en campaña, mensual el resto del año | `pg_dump "$DATABASE_URL" -Fc -f respaldo_AAAA-MM-DD.dump`. Guardar el archivo cifrado fuera de Supabase. El plan gratuito de Supabase no ofrece respaldos descargables. |
| Probar la restauración | Una vez al año, antes de la campaña | `pg_restore` del último respaldo en un proyecto Supabase de prueba y ejecutar `npm run smoke` contra él. |
| Dependencias | Mensual | `npm audit` y `npm outdated` en la raíz y en `server/`. Actualizar, ejecutar `npm test` y desplegar sólo si la CI queda en verde. |
| Cuentas | Mensual | Usuarios y roles: desactivar las cuentas sin uso y revisar quién tiene el rol de Administrador. |
| Rotar secretos | Anual, o de inmediato si hay sospecha de filtración | Cambiar `JWT_SECRET` en Render (cierra todas las sesiones) y la contraseña de la BD en Supabase (actualizar `DATABASE_URL`). |

## 4. Procedimiento para un cambio

1. Crear una rama desde `main` y describir el cambio en un issue.
2. Si cambia la BD, editar `server/db/schema.sql` de forma **idempotente** (`if not exists`, restricciones `not valid`) y agregar una prueba en `server/test/`.
3. Abrir un pull request. La CI ejecuta lint, 84+ pruebas y build. No se integra si falla.
4. Integrar a `main`: Vercel y Render despliegan solos. Ejecutar `npm run migrate` si cambió el esquema.
5. Ejecutar el smoke test contra producción y registrar el resultado.

## 5. Respuesta a incidentes

| Síntoma | Causa probable | Acción |
|---|---|---|
| La primera carga del día tarda ~1 minuto | Render (plan gratuito) suspendió el servicio | Esperar; la pantalla de ingreso lo informa. Para la campaña, evaluar el plan pagado de Render. |
| `/api/health` responde `db: error` | El proyecto Supabase se pausó por inactividad o cambió la contraseña | Reactivar el proyecto en Supabase y revisar `DATABASE_URL` en Render. |
| Error de CORS en el navegador | `CORS_ORIGINS` no coincide con la URL de Vercel | Corregir la variable en Render (URL exacta, sin `/` final). |
| Un dirigente no puede ingresar | Cuenta bloqueada por 5 intentos o clave olvidada | Esperar 5 minutos, o que el Supervisor use **Restablecer clave** (entrega una nueva clave temporal). |
| `integra=false` en la bitácora | Alguien alteró la tabla directamente en la BD | No modificar nada; anotar el ID que informa el sistema; restaurar el último respaldo en un proyecto aparte para comparar; informar a la Dirección y a Contraloría. |
| El escáner no abre la cámara | Permiso de cámara denegado o sitio sin HTTPS | Habilitar el permiso en el navegador o usar **Validación manual**. |

## 6. Datos personales y retención

El sistema guarda datos de menores (RUT o IPE, nombre, fecha de nacimiento) y de sus tutores. La Ley 19.628 rige hoy y la Ley 21.719 la reemplaza con exigencias mayores. Se propone:

- Conservar los registros de cada campaña durante el plazo de rendición ante Contraloría que defina la Municipalidad. Luego, anonimizar el RUT y el nombre y mantener sólo las cifras agregadas para la proyección de demanda.
- La bitácora no se borra (es la evidencia de auditoría), pero no guarda más datos personales que el identificador del menor.
- Sólo el personal con el permiso `reportes:exportar` descarga nóminas. Cada descarga queda registrada.

## 7. Responsables

| Rol | Responsabilidad | Persona |
|---|---|---|
| Administrador del sistema (DIDECO) | Cuentas, roles, respaldos y verificación de la bitácora | _[completar]_ |
| Soporte técnico | Dependencias, despliegues e incidentes | _[completar]_ |
| Supervisor de campaña | Bandeja de observados, reversiones y reportes | _[completar]_ |

## 8. Costos de operación

| Componente | Plan actual | Costo | Cuándo escalar |
|---|---|---|---|
| Vercel (frontend) | Hobby | USD 0 | Uso institucional formal: plan Pro |
| Render (API) | Free | USD 0 | Para la campaña, el plan pagado evita la suspensión por inactividad |
| Supabase (BD) | Free | USD 0 | El plan Pro agrega respaldos diarios y evita la pausa por inactividad |

Los precios de los planes pagados cambian con el tiempo; hay que consultarlos en el sitio de cada proveedor antes de presupuestar.
