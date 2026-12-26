# Matriz de endpoints API REST (Capítulo 2)

Base: `https://san-joaquin-app.vercel.app/api` (función serverless en el mismo dominio del frontend) · Formato JSON · Autenticación: `Authorization: Bearer <JWT>`.

## Seguridad transversal

| Mecanismo | Implementación |
|---|---|
| Autenticación | JWT HS256 de 8 h (`iss=sj-api`, `aud=sj-web`). Solo se acepta HS256, así que un token con `alg: none` se rechaza |
| Revocación | `token_version` por usuario. Cambiar o restablecer la clave, o desactivar la cuenta, invalida los tokens anteriores |
| Contraseñas | bcrypt (costo 11). Política: 10+ caracteres con mayúscula, minúscula, número y símbolo |
| Fuerza bruta | 5 intentos fallidos bloquean la cuenta por 5 min (en BD). Además, un límite de 30 logins por IP cada 15 min |
| Clave temporal | Mientras `debe_cambiar_clave = true`, toda ruta de negocio responde `403 CAMBIO_CLAVE_OBLIGATORIO` |
| RBAC | Permisos por rol en BD (`rol_permisos`), cargados en cada solicitud. Los roles nuevos no requieren cambios de código |
| Anti escalamiento | Nadie puede crear o administrar cuentas de un rol con permisos administrativos que el actor no tenga |
| Alcance territorial | Un Representante JJVV solo ve y opera su JJVV. Los recursos ajenos responden 404 |
| Validación | zod en cada entrada, Módulo 11 para RUT y listas blancas de caracteres en nombres |
| SQL | Consultas 100 % parametrizadas. Las operaciones críticas van en transacciones con `FOR UPDATE` |
| HTTP | helmet (HSTS, nosniff, frame-ancestors), CORS con lista blanca, cuerpo limitado a 50 kB y `Cache-Control: no-store` |
| Errores | Respuesta `{codigo, mensaje}`. Nunca se envía el stack ni el SQL al cliente |

## Endpoints

| Método | Ruta | Permiso | Solicitud (body / query) | Respuesta | Códigos |
|---|---|---|---|---|---|
| GET | `/health` | público | — | `{estado, db, version, hora_servidor}` | 200, 503 |
| POST | `/auth/registro` | público | — | `{codigo: AUTOREGISTRO_DESHABILITADO}` | 403 |
| POST | `/auth/login` | público | `{email, password}` | `{token, usuario{…, permisos, debe_cambiar_clave}}` | 200, 400, 401, 423, 429 |
| GET | `/auth/me` | autenticado | — | perfil y permisos | 200, 401 |
| POST | `/auth/cambiar-clave` | autenticado (incluye clave temporal) | `{clave_actual, clave_nueva}` | `{token, usuario}` (token nuevo) | 200, 400, 401 |
| POST | `/auth/logout` | autenticado | — | — | 204 |
| GET | `/usuarios` | usuarios:gestionar | — | lista de cuentas (sin hash) | 200, 403 |
| POST | `/usuarios` | usuarios:gestionar | `{email, nombre, rol_codigo, jjvv_id?}` | `{usuario, clave_temporal}` | 201, 400, 403, 409 |
| PATCH | `/usuarios/:id/estado` | usuarios:gestionar | `{activo}` | `{id, activo}` | 200, 400, 403, 404 |
| POST | `/usuarios/:id/restablecer-clave` | usuarios:gestionar | — | `{clave_temporal}` | 200, 403, 404 |
| GET | `/roles` | usuarios:gestionar | — | roles con sus permisos | 200, 403 |
| GET | `/roles/permisos` | usuarios:gestionar | — | catálogo de permisos | 200, 403 |
| POST | `/roles` | roles:gestionar | `{codigo, nombre, descripcion?, permisos[]}` | rol creado | 201, 400, 403, 409 |
| GET | `/territorios` | autenticado | — | 7 territorios | 200 |
| GET | `/jjvv` | autenticado | `?territorio_id` | juntas de vecinos | 200 |
| GET | `/beneficiarios` | ver_territorio / ver_todos | `?q&estado_registro&estado_entrega&territorio_id&pendientes_revision&limit&offset` | `{total, datos[]}` | 200, 400, 403 |
| GET | `/beneficiarios/resumen` | ver_territorio / ver_todos | — | `{inscritos, entregados, pendientes, observados}` | 200 |
| POST | `/beneficiarios` | beneficiarios:registrar | `{tipo_identificacion: RUT\|IPE, identificador, nombres_menor, apellidos_menor, fecha_nacimiento, sexo, rut_tutor?, nombre_tutor?, tutor_sin_run?, jjvv_id?, justificacion_duplicado?}` | beneficiario (`estado_registro` REGULAR u OBSERVADO) | 201, 400, 409 `DUPLICADO` (incluye `coincidencias`), 409 `DUPLICADO_MISMA_NOMINA` |
| POST | `/beneficiarios/:id/entrega` | entregas:registrar | `{metodo: QR, codigo_leido}` · `{metodo: MANUAL, rut_verificado, observacion}` · `{metodo: SUBSIDIARIO, observacion}` | beneficiario entregado | 200, 400, 404, 409 `NO_PENDIENTE`, 422 `RUN_NO_COINCIDE` / `RUN_ILEGIBLE` |
| POST | `/beneficiarios/:id/revertir-entrega` | entregas:revertir | `{motivo}` | beneficiario pendiente | 200, 403, 404, 409 |
| POST | `/beneficiarios/:id/revision` | beneficiarios:revisar | `{resultado: VALIDADO\|RECHAZADO, comentario}` | beneficiario revisado | 200, 403, 404, 409 |
| GET | `/dashboard/resumen` | dashboard:ver | `?anio&territorio_id` | `{kpis, por_tramo[], por_territorio[], actualizado_en}` | 200, 403 |
| GET | `/dashboard/proyeccion` | dashboard:ver | `?territorio_id` | `{metodo, historico[], proyeccion[]}` | 200, 403 |
| GET | `/compras` | compras:gestionar | `?anio` | compras registradas | 200, 403 |
| POST | `/compras` | compras:gestionar | `{anio, tramo_edad, cantidad, orden_compra?, proveedor?}` | compra creada | 201, 400, 403 |
| GET | `/auditoria` | auditoria:ver | `?desde&hasta&tipo&usuario&limit&offset` | `{total, datos[]}` | 200, 403 |
| GET | `/auditoria/tipos` | auditoria:ver | — | tipos de acción | 200 |
| GET | `/auditoria/verificar` | auditoria:ver | — | `{integra, eventos_verificados, eventos_alterados[]}` | 200 |
| GET | `/reportes/contraloria.csv` | reportes:exportar | mismos filtros de `/auditoria` | CSV (`;`, UTF-8 con BOM) | 200, 403 |
| GET | `/reportes/nomina.csv` | reportes:exportar | `?anio&territorio_id` | CSV | 200, 403 |

## Matriz de roles base

| Permiso | SUPER_ADMIN | SUPERVISOR_MUNI | REPRESENTANTE_JJVV |
|---|:-:|:-:|:-:|
| usuarios:gestionar | ✔ | ✔ | |
| roles:gestionar | ✔ | | |
| beneficiarios:registrar | ✔ | | ✔ |
| beneficiarios:ver_territorio | | | ✔ |
| beneficiarios:ver_todos | ✔ | ✔ | |
| beneficiarios:revisar | ✔ | ✔ | |
| entregas:registrar | ✔ | | ✔ |
| entregas:revertir | ✔ | ✔ | |
| dashboard:ver | ✔ | ✔ | |
| auditoria:ver | ✔ | ✔ | |
| reportes:exportar | ✔ | ✔ | |
| compras:gestionar | ✔ | ✔ | |

## Eventos de auditoría registrados

`LOGIN_EXITOSO`, `LOGIN_FALLIDO`, `BLOQUEO_CUENTA_FUERZA_BRUTA`, `LOGIN_RECHAZADO_CUENTA_BLOQUEADA`, `LOGOUT`, `CAMBIO_CLAVE`, `CAMBIO_CLAVE_FALLIDO`, `USUARIO_CREADO`, `USUARIO_ACTIVADO`, `USUARIO_DESACTIVADO`, `CLAVE_RESTABLECIDA`, `ROL_CREADO`, `REGISTRO_BENEFICIARIO`, `DUPLICADO_DETECTADO`, `REGISTRO_DUPLICADO_JUSTIFICADO`, `ENTREGA_VALIDADA_QR`, `ENTREGA_VALIDACION_MANUAL`, `RETIRO_SUBSIDIARIO_JJVV`, `REVERSION_ENTREGA`, `OBSERVADO_VALIDADO`, `OBSERVADO_RECHAZADO`, `COMPRA_REGISTRADA`, `EXPORTACION_REPORTE`, `VERIFICACION_BITACORA`.

Cada evento guarda la fecha y hora fijadas por el servidor de BD, el usuario, el rol, la IP, el user agent y un detalle JSONB. Además guarda `hash_previo` y `hash` (SHA-256). Los triggers impiden `UPDATE`, `DELETE` y `TRUNCATE`.
