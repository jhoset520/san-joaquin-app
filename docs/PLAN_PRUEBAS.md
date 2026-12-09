# Plan de pruebas QA (CE 3.1.5 y CE 3.1.6)

## Niveles y protocolo de aplicación

| Nivel | Herramienta | Dónde corre | Comando |
|---|---|---|---|
| Unitarias (dominio) | Vitest | local / CI | `npm test --prefix server` (`dominio.test.js`) |
| Seguridad de la API | Vitest + Supertest | local / CI | `npm test --prefix server` (`api-seguridad.test.js`) |
| Integración E2E sobre PostgreSQL real | Vitest + PGlite | local / CI | `npm test --prefix server` (`integracion.test.js`) |
| Humo funcional y de seguridad | `scripts/smoke-test.js` | **contra producción** | `BASE_URL=… ADMIN_EMAIL=… ADMIN_PASS=… JJVV_EMAIL=… JJVV_PASS=… ORIGEN_PERMITIDO=… npm run smoke --prefix server` |
| Carga / rendimiento | autocannon | **contra producción** | `BASE_URL=… TOKEN=… npm run load-test --prefix server` |
| Manual en dispositivo | Celular con cámara | producción | ver casos MAN-xx |

**Protocolo:** (1) congelar el código; (2) ejecutar `npm test` y verificar que la CI esté en verde; (3) desplegar; (4) ejecutar el smoke test y la prueba de carga contra la URL pública y guardar los `evidencia-*.json`; (5) ejecutar los casos manuales, con capturas que muestren fecha y hora; (6) registrar los hallazgos y las correcciones (Capítulo 5).

## Valores esperados de diseño (para el contraste del CE 3.1.6)

| Indicador | Valor esperado |
|---|---|
| Latencia p90 del dashboard con 20 conexiones concurrentes | < 800 ms |
| Tasa de error bajo carga | < 1 % |
| Casos de seguridad aprobados | 100 % |
| Cobertura de los requerimientos de los módulos 1 a 5 | 100 % de los casos funcionales aprobados |

> Medición local de referencia (PGlite, 10 conexiones, 5 s): dashboard p90 = 58 ms y listado p90 = 73 ms, sin errores. **Para el informe hay que medir contra la URL pública de Vercel con Supabase**, porque la latencia de red y el plan gratuito cambian los valores.

## Matriz de casos (completar "Obtenido", "Estado" y "Evidencia" al ejecutar)

| ID | Módulo | Tipo | Entrada | Resultado esperado | Automatizado en |
|---|---|---|---|---|---|
| SEG-01 | M1 | Seguridad | `POST /auth/registro` | 403 AUTOREGISTRO_DESHABILITADO | smoke, api-seguridad |
| FUN-01 | M1 | Funcional | Admin crea un Representante JJVV | 201 + clave temporal mostrada una vez | integración |
| FUN-02 | M1 | Funcional | Login con clave temporal | Se muestra la pantalla de cambio obligatorio y la API responde 403 CAMBIO_CLAVE_OBLIGATORIO en otras rutas | integración, api-seguridad |
| SEG-02 | M1 | Seguridad | Nueva clave `12345` | 400 CLAVE_DEBIL | api-seguridad |
| SEG-03 | M1 | Seguridad | Token anterior al cambio de clave | 401 SESION_REVOCADA | integración |
| SEG-04 | M1 | Seguridad | 5 claves incorrectas | 423 CUENTA_BLOQUEADA, también con la clave correcta | api-seguridad |
| SEG-05 | M1 | Seguridad | Clave incorrecta vs. cuenta inexistente | El mismo mensaje genérico (no revela qué cuentas existen) | api-seguridad, smoke |
| SEG-06 | M1 | Seguridad | JWT con otra firma / `alg: none` | 401 | api-seguridad, smoke |
| SEG-07 | M1 | Seguridad | Representante JJVV entra a dashboard, usuarios, auditoría o reportes | 403 SIN_PERMISO | api-seguridad, smoke |
| SEG-08 | M1 | Seguridad | Supervisor crea un SUPER_ADMIN | 403 ESCALAMIENTO_PRIVILEGIOS | integración |
| FUN-03 | M1 | Funcional | Crear rol REPRESENTANTE_JARDIN y asignarlo | 201 y la cuenta opera con ese rol | integración |
| FUN-04 | M2 | Funcional | Inscribir con RUT 25.123.456-6 | 201 REGULAR | integración |
| FUN-05 | M2 | Funcional | Inscribir con IPE-10928374 | 201 tipo IPE | integración |
| FUN-06 | M2 | Validación | RUT 12345678-9 (DV erróneo) | 400 RUT_INVALIDO | api-seguridad |
| FUN-07 | M2 | Validación | Menor de 16 años | 400 FUERA_DE_RANGO (0-10) | api-seguridad |
| FUN-08 | M2 | Funcional | Mismo RUT en otra JJVV sin justificación | 409 DUPLICADO con coincidencias | integración |
| FUN-09 | M2 | Funcional | Mismo RUT con justificación de 20+ caracteres | 201 OBSERVADO + evento en la bitácora | integración |
| FUN-10 | M2 | Funcional | Mismo RUT en la misma JJVV | 409 DUPLICADO_MISMA_NOMINA | integración |
| SEG-09 | M2 | Seguridad | Nombre `<script>…` | 400 VALIDACION | api-seguridad |
| SEG-10 | M2 | Seguridad | Búsqueda `' OR 1=1; DROP TABLE…` | 200 sin resultados y la tabla intacta | smoke |
| SEG-11 | M2 | Seguridad | JJVV 2 opera un beneficiario de la JJVV 1 | 404 | integración |
| FUN-11 | M3 | Funcional | QR de cédula con el RUN del tutor | 200 Entregado, método QR | integración |
| FUN-12 | M3 | Funcional | QR con un RUN distinto al del tutor | 422 RUN_NO_COINCIDE | integración |
| FUN-13 | M3 | Funcional | Segunda entrega del mismo beneficio | 409 NO_PENDIENTE | integración |
| FUN-14 | M3 | Funcional | Retiro subsidiario con observación | 200, `retiro_subsidiario = true`, custodio en la bitácora | integración |
| FUN-15 | M3 | Validación | Retiro subsidiario sin observación | 400 | api-seguridad |
| MAN-01 | M3 | Manual | Escanear una cédula nueva (QR) con el celular en producción | Se lee el RUN y se compara con el tutor | manual |
| MAN-02 | M3 | Manual | Escanear el reverso de una cédula antigua (PDF417) | Se lee el RUN | manual |
| MAN-03 | M3 | Manual | Denegar el permiso de cámara | Mensaje claro y opción de validación manual | manual |
| FUN-16 | M4 | Funcional | Dashboard | 7 territorios, tramos 0-3/4-7/8-10, comprados/asignados/entregados/pendientes | integración, smoke |
| FUN-17 | M4 | Funcional | Rechazar un observado | Estado de entrega Anulado y se excluye de los KPI | integración |
| FUN-18 | M4 | Funcional | Exportar el reporte de Contraloría | CSV con usuario, fecha y hora, acción y hash | integración |
| SEG-12 | M4 | Seguridad | `UPDATE` / `DELETE` directo sobre la bitácora | Error "inmutable" | integración |
| SEG-13 | M4 | Seguridad | Alterar un evento desactivando el trigger | `/auditoria/verificar` → `integra=false` e identifica el ID | integración |
| SEG-14 | M4 | Seguridad | Celda CSV `=HYPERLINK(...)` | Se neutraliza con `'` | dominio |
| FUN-19 | M4 | Funcional | Proyección de demanda | Estimado por tramo con crecimiento acotado y margen | dominio, integración |
| SEG-15 | M5 | Seguridad | Consultar la tabla con la anon key de Supabase (REST) | Sin acceso (RLS + revoke) | manual (`curl` a `/rest/v1/beneficiarios` con la anon key) |
| SEG-16 | M5 | Seguridad | Cabeceras HTTP y CORS de un origen ajeno | HSTS y nosniff presentes, sin ACAO | smoke |
| CAR-01 | M5 | Rendimiento | 20 conexiones × 20 s sobre el dashboard | p90 < 800 ms, error < 1 % | load-test |

## Hallazgos encontrados y corregidos durante la implementación (insumo del Capítulo 5)

| Hallazgo | Diseño (Unidad 2) | Comportamiento detectado | Corrección |
|---|---|---|---|
| Credenciales en el bundle JS | Login institucional | Las contraseñas eran visibles con F12 y el rol lo elegía el usuario | Backend con bcrypt + JWT y rol asignado desde la BD |
| Acceso directo a la BD | Diagrama 3: el frontend inserta con supabase-js | La anon key permitía leer y escribir todo | API REST intermedia + RLS + revoke |
| `UNIQUE(rut_menor)` | Diagrama 3: el error 23505 bloquea el duplicado | Contradecía la regla de duplicidad social (OBSERVADO) | Se eliminó el UNIQUE y el control quedó en la API con un lock por identificador |
| `fecha_registro` la fijaba el navegador | — | La columna no tenía DEFAULT, así que las inscripciones hechas por la API quedaban sin fecha y fuera del dashboard | DEFAULT now() y hora del servidor |
| Escáner cargado desde un CDN editado a mano en `dist` | — | Al recompilar se perdía el escáner | `@zxing/browser` como dependencia, cargado bajo demanda |
| Validación QR simulada | — | El botón "validar manualmente" falsificaba una lectura | Validación manual con RUN (Módulo 11), motivo obligatorio y evento propio en la bitácora |
| Tramo 8-12 | Requerimiento: 8-10 | Tramos y edad máxima incorrectos | Tramos 0-3/4-7/8-10 y edad máxima 10 |
| Bloqueo de login en localStorage | — | Se evadía borrando el almacenamiento | Bloqueo en la BD + rate limit por IP |
| Supervisor sin poder crear representantes | Requerimiento M1 | La regla anti escalamiento lo impedía (detectado por la prueba de integración) | Los permisos operativos de terreno quedaron delegables |
| Tabla de terreno en móvil | Requerimiento: UI responsiva | El botón "Entregar" quedaba fuera de la pantalla | Diseño de tarjetas bajo 640 px |
