# Banco de preguntas para la defensa — EV4

Preguntas que el docente puede hacer en la defensa técnica, con una respuesta corta para decir en voz alta y el archivo que conviene tener abierto para mostrarlo. La pauta evalúa que **todos** dominen el código, la base de datos y la arquitectura (8 puntos), así que conviene practicarlas todas, no solo las de "su parte".

**Cómo practicar:** tapa la respuesta, contesta en voz alta en menos de 30 segundos y luego compara. Si la respuesta menciona un archivo, ábrelo y ubica la línea.

---

## 1. Arquitectura

**1. ¿Cómo está construido el sistema?**
En tres capas. El frontend es React 19 con Vite. La API REST es Node 22 con Express 5 y corre como función serverless en Vercel. La base de datos es PostgreSQL en Supabase. El navegador nunca se conecta a la base: todo pasa por la API, que autentica, autoriza, valida y audita.

**2. ¿Por qué la API corre en Vercel y no en un servidor propio?**
Porque el frontend ya estaba en Vercel. Así la API queda en el mismo dominio (`/api`), con HTTPS automático y sin un servidor que mantener encendido ni pagar. El archivo `api/index.js` toma la misma aplicación Express que se usa en local y la expone como función; `vercel.json` dirige toda ruta `/api/*` a ella.
→ Mostrar: `api/index.js`, `vercel.json`.

**3. ¿Por qué no conectar el frontend directo a Supabase, que es más simple?**
Así funcionaba la primera versión, y cualquiera podía ver las credenciales con F12 y leer o escribir todas las tablas. Con una API intermedia, las reglas de negocio y la seguridad viven en el servidor, donde el usuario no las puede manipular.

**4. ¿Qué es una función serverless y qué desventaja tiene?**
Es código que la plataforma ejecuta solo cuando llega una petición, sin un servidor encendido todo el tiempo. La desventaja es el "arranque en frío": la primera petición después de un rato sin uso tarda unos segundos más. Por eso la pantalla de login avisa que la primera conexión puede demorar.

**5. ¿Cómo se conecta la API a la base de datos?**
Con un pool de conexiones de la librería `pg`, cifradas con TLS. En Vercel se usa el pooler de transacciones de Supabase (puerto 6543), con un máximo de 3 conexiones por instancia. La cadena de conexión se lee de la variable de entorno `DATABASE_URL` y nunca está en el código.
→ Mostrar: `server/src/db.js`.

**6. ¿Qué pasa si una operación falla a mitad de camino?**
Las operaciones de varios pasos van en una transacción (la función `tx`). Si cualquier consulta falla, se hace ROLLBACK y no queda nada a medias; por ejemplo, nunca queda una entrega registrada sin su evento en la bitácora.

---

## 2. Base de datos

**7. Explique el modelo de datos.**
Tiene nueve tablas en cuatro grupos:
- **Acceso:** roles, permisos, rol_permisos y usuarios.
- **Territorio:** territorios y jjvv.
- **Operación:** beneficiarios y compras_juguetes.
- **Trazabilidad:** bitacora_auditoria.

Un territorio tiene muchas Juntas, una Junta tiene muchos beneficiarios, y roles y permisos se relacionan muchos a muchos por rol_permisos.
→ Mostrar: `docs/modelo-datos/modelo_datos.png`.

**8. ¿En qué forma normal está y por qué?**
En tercera forma normal en las tablas transaccionales. Los atributos son atómicos (1FN). La única llave compuesta, la de rol_permisos, no tiene atributos que dependan de una parte (2FN). Los nombres de territorios, Juntas y roles se guardan una sola vez y se referencian por llave foránea (3FN). La edad no se guarda: se calcula desde la fecha de nacimiento con la función `tramo_edad()`, para que no quede desactualizada.

**9. ¿Hay alguna desnormalización? ¿Por qué?**
Sí, tres, a propósito:
- `beneficiarios.territorio_id` repite el territorio de la Junta, como registro histórico. La API lo copia en la misma transacción, así que no puede quedar inconsistente.
- La bitácora guarda el correo del usuario como texto y los detalles en JSONB, sin llaves foráneas, porque debe sobrevivir aunque se borre o cambie cualquier otro registro.
- `registrado_por` y `entregado_por` guardan el correo de quien operó, con el mismo criterio de trazabilidad.

**10. ¿Por qué no hay una restricción UNIQUE en el RUT del menor?**
Porque la normativa comunal exige permitir el duplicado cuando está justificado; con un UNIQUE, la base rechazaría el segundo registro con el error 23505. El control lo hace la API: si el menor ya está en otra Junta, pide una justificación de al menos 20 caracteres y guarda el registro como OBSERVADO para que el Supervisor lo revise.

**11. ¿Qué restricciones tiene el script?**
- Llaves primarias en las 9 tablas y 8 llaves foráneas.
- UNIQUE en el correo de usuarios.
- CHECK en el tipo de identificación (RUT o IPE), el sexo, los estados de registro y de entrega, y los tramos y cantidades de compras.
- Un CHECK que impide un registro OBSERVADO sin justificación.
- Triggers que encadenan el hash de la bitácora y bloquean su modificación.
- RLS con REVOKE en todas las tablas.
→ Mostrar: `server/db/schema.sql`.

**12. ¿Qué significa NOT VALID en las restricciones de beneficiarios?**
Que PostgreSQL aplica la restricción a toda fila nueva o modificada, pero no revisa las filas que ya existían. Así la migración no falla por datos heredados de la versión anterior y la integridad queda protegida desde ahora.

**13. ¿Qué significa que el script sea idempotente?**
Que se puede ejecutar varias veces sin duplicar datos ni dar error: usa `create table if not exists`, `add column if not exists` y bloques que revisan si algo existe antes de crearlo. Eso permitió migrar la base de la evaluación anterior sin borrarla, conservando sus registros.

**14. ¿Qué es RLS y para qué lo usan?**
Row Level Security es una función de PostgreSQL que controla qué filas puede ver cada rol. Aquí se activa en todas las tablas sin políticas que den acceso, y se revocan los permisos a los roles públicos de Supabase (anon y authenticated). Así, aunque alguien tenga la clave pública de Supabase, no puede leer ni escribir nada; solo la API accede.

---

## 3. Seguridad y autenticación

**15. ¿Cómo funciona el inicio de sesión?**
La API busca al usuario por correo y compara la clave con su hash bcrypt. Si coincide, entrega un token JWT firmado con HS256, con emisor y audiencia fijos, que dura 8 horas. El frontend lo guarda en `sessionStorage` y lo envía en cada petición.
→ Mostrar: `server/src/routes/auth.js`.

**16. ¿Qué pasa si alguien prueba muchas claves?**
Hay dos defensas:
- Un límite de 30 intentos cada 15 minutos por dirección IP.
- Un bloqueo de la cuenta por 5 minutos tras 5 claves incorrectas. El bloqueo se guarda en la base, así que no se evita borrando el navegador.

Además, el mensaje de error es siempre "Correo o contraseña incorrectos", para no revelar si el correo existe.

**17. Si el correo no existe, la respuesta sería más rápida y eso delataría que no existe. ¿Cómo lo evitan?**
Cuando el correo no existe, la API compara igual la clave contra un hash señuelo (`HASH_SENUELO`), así ambos casos tardan lo mismo.

**18. ¿Cómo se cierra la sesión de un usuario desactivado si su token sigue vigente?**
En cada petición, el middleware vuelve a leer al usuario desde la base. Si está desactivado, o si su `token_version` cambió porque cambió o restableció la clave, el token se rechaza aunque no haya expirado.
→ Mostrar: `server/src/middleware/auth.js`.

**19. ¿Cómo funcionan los roles? ¿Qué pasa si mañana se necesita un rol nuevo?**
Los permisos se verifican por permiso (por ejemplo `entregas:registrar`), no por nombre de rol. Un rol es un conjunto de permisos en la tabla rol_permisos. El Administrador puede crear un rol nuevo desde la pantalla y marcar sus permisos; funciona sin cambiar el código.

**20. ¿Por qué no hay autoregistro?**
Porque las cuentas dan acceso a datos personales de menores. Las crea la Municipalidad, con una clave temporal que se muestra una sola vez y que el usuario debe cambiar en su primer ingreso. La ruta `/registro` existe solo para responder 403.

**21. ¿Cuál es la política de claves?**
Mínimo 10 caracteres, con mayúscula, minúscula, número y símbolo, y sin contener el nombre de usuario. El máximo es 72 porque bcrypt solo considera los primeros 72 bytes. Las claves se guardan con bcrypt de costo 11, nunca en texto plano.

**22. ¿Cómo evitan la inyección SQL?**
Todas las consultas usan parámetros (`$1`, `$2`…), así el dato nunca se mezcla con el código SQL. El smoke test lo comprueba enviando una inyección en el buscador: responde 200 con cero resultados, sin error.

**23. ¿Y la inyección de scripts (XSS)?**
La API valida cada entrada con zod, y los nombres solo aceptan letras. React escapa el texto al mostrarlo. Además, helmet agrega cabeceras de seguridad como HSTS, nosniff y frame-options.

**24. ¿Qué hace CORS en su sistema?**
Le indica al navegador qué sitios pueden llamar a la API. Solo se permite `https://san-joaquin-app.vercel.app`; una petición desde otro sitio no recibe la cabecera de permiso y el navegador la bloquea. Esto lo verifican los casos SEG-06 y SEG-07 del smoke test.

**25. ¿Un dirigente puede ver beneficiarios de otra Junta?**
No. La API filtra por la Junta del usuario. Si pide un beneficiario de otra Junta, responde 404 y no 403, para no confirmar siquiera que existe.
→ Mostrar: `server/src/routes/beneficiarios.js`.

---

## 4. Reglas de negocio

**26. ¿Cómo se valida un RUT?**
Con el algoritmo Módulo 11: cada dígito se multiplica por la serie 2, 3, 4, 5, 6, 7 (que se repite) de derecha a izquierda, se suma, se calcula 11 menos el resto de dividir por 11, y ese es el dígito verificador (11 es 0 y 10 es K). Para menores extranjeros se acepta el IPE.
→ Mostrar: `server/src/lib/rut.js`.

**27. ¿Qué pasa si dos dirigentes inscriben al mismo niño al mismo tiempo?**
La API toma un bloqueo transaccional por el identificador del menor (`pg_advisory_xact_lock`). La segunda inscripción espera a que termine la primera y entonces ve el registro existente, así que ambas no pueden pasar el control de duplicados a la vez.

**28. ¿Cómo se evita entregar dos veces el mismo regalo?**
La entrega bloquea la fila del beneficiario con `FOR UPDATE` dentro de una transacción y revisa que siga pendiente. Si dos personas intentan entregar al mismo tiempo, la segunda ve que ya está entregado y se rechaza.

**29. ¿Cómo se valida la entrega con la cédula?**
- **Con QR:** la API extrae el RUN desde el código de la cédula.
- **Manual:** recibe el RUN digitado.

En ambos casos valida el dígito verificador y lo compara con el RUN del tutor registrado; si no coincide, responde 422 y no registra la entrega. Para tutores sin RUN nacional existe el retiro subsidiario por la Junta, que exige una observación.

**30. ¿Cómo funciona la bitácora inmutable?**
Cada evento guarda un hash SHA-256 calculado con sus datos y con el hash del evento anterior, formando una cadena. Un trigger calcula el hash y fija la hora del servidor; otros triggers bloquean UPDATE, DELETE y TRUNCATE. Si alguien altera un evento directamente en la base, "Verificar integridad" recalcula la cadena y lo detecta.

**31. ¿Cómo calcula la proyección de compras?**
Usa los inscritos por tramo de edad de las campañas anteriores, les aplica un crecimiento acotado y un margen de seguridad, y entrega la cantidad sugerida por tramo para la próxima licitación en Mercado Público.

---

## 5. Pruebas

**32. ¿Qué pruebas hicieron y con qué herramientas?**
- **84 pruebas automatizadas** con Vitest y Supertest, incluidas pruebas de integración sobre PostgreSQL real embebido (PGlite).
- **Un smoke test de 15 casos** contra producción.
- **Una prueba de carga** con autocannon.

Las automatizadas corren en GitHub Actions en cada cambio.

**33. Muestre una prueba: ¿qué entrada usa y qué espera?**
Ejemplo P-05: se inscribe desde la Junta 1 el RUT 24.950.280-4, que ya está en otra Junta. Se espera 409 con las coincidencias; luego, con una justificación de más de 20 caracteres, se espera 201 con estado OBSERVADO. Se obtuvo exactamente eso.

**34. ¿Cómo salió la prueba de carga?**
Con 20 usuarios simultáneos durante 20 segundos por escenario, 1.520 solicitudes con 0 % de error. El health check cumplió la meta de 800 ms (p90 de 552 ms). El monitor y el listado no la cumplieron (p90 de 2,6 y 1,5 segundos).

**35. ¿Por qué no cumplieron la meta y qué harían?**
Por el arranque en frío de las funciones, el plan gratuito de Supabase, y porque cada petición autenticada vuelve a consultar al usuario para poder revocar sesiones. Además, la prueba simula usuarios pidiendo sin pausa, más carga que la real. Las mejoras son ubicar la función en la misma región que la base de datos y guardar en caché el resumen del monitor por unos segundos.

**36. ¿Qué defectos encontraron las pruebas?**
- La regla anti escalamiento impedía que el Supervisor creara Representantes.
- Las inscripciones hechas por la API quedaban sin fecha de registro y no aparecían en el monitor.

Ambos se corrigieron antes de la entrega.

---

## 6. Despliegue y mantenimiento

**37. ¿Dónde están las claves y secretos?**
En variables de entorno de Vercel (`DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGINS`) y, en local, en `server/.env`, que está en `.gitignore` y nunca se sube al repositorio.

**38. ¿Qué pasa si nadie usa el sistema por una semana?**
El plan gratuito de Supabase pausa la base. Para evitarlo hay una tarea de GitHub Actions que consulta `/api/health` todos los días.
→ Mostrar: `.github/workflows/keepalive.yml`.

**39. ¿Cómo se haría un cambio sin romper producción?**
Se hace el cambio en local, se corren las 84 pruebas (también corren solas en GitHub Actions al subirlo) y, si pasan, se despliega con `npx vercel --prod`. Después se repite el smoke test contra producción.

**40. ¿Qué datos personales maneja y cómo los protege?**
RUT, nombres y fechas de nacimiento de menores, y RUT de sus tutores, que son datos personales protegidos por la Ley 19.628 y la Ley 21.719. Se protegen con:
- acceso solo con cuenta institucional;
- permisos por rol y alcance por Junta;
- base cerrada al público;
- conexión cifrada;
- bitácora de quién accede y modifica.

El plan de mantenimiento define cuánto tiempo se conservan.

---

## 7. Preguntas para descolocar

**41. Si borro un registro directamente en Supabase, ¿la bitácora lo nota?**
Si se borra un beneficiario, la bitácora sigue intacta, porque no depende de él. Si se intenta borrar o editar un evento de la bitácora, los triggers lo impiden. Y si alguien con acceso total desactiva los triggers y altera un evento, "Verificar integridad" lo detecta, porque la cadena de hash deja de cuadrar.

**42. ¿Qué pasa si alguien roba un token?**
Puede usarlo hasta que expire (8 horas) o hasta que se revoque. Para revocarlo basta desactivar la cuenta o restablecer la clave: `token_version` cambia y el token deja de servir de inmediato. El token se guarda en `sessionStorage`, que se borra al cerrar la pestaña.

**43. ¿Por qué JWT y no sesiones en el servidor?**
Porque la API corre como función serverless, que no guarda memoria entre peticiones. Un JWT lleva la identidad firmada y cualquier instancia lo puede verificar. Para no perder la posibilidad de revocar, igual se consulta al usuario en la base en cada petición.

**44. ¿Qué parte del código haría usted distinto?**
Una respuesta honesta y concreta: agregar caché al resumen del monitor para bajar la latencia bajo carga, o integrar la API de Mercado Público en vez de exportar la demanda en CSV.

**45. ¿Qué hizo cada integrante?**
Tener clara la respuesta propia: qué módulo, qué archivos y qué commits. El historial de GitHub lo muestra.
