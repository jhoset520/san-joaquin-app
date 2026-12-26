// Pruebas de humo funcionales y de seguridad contra un entorno desplegado.
// Guarda los resultados en evidencia-smoke-<fecha>.json.
//
// Uso:
//   BASE_URL=https://san-joaquin-app.vercel.app npm run smoke
//   (opcional) ADMIN_EMAIL=... ADMIN_PASS=...  JJVV_EMAIL=... JJVV_PASS=...
//              ORIGEN_PERMITIDO=https://<front>.vercel.app
import { writeFile } from 'node:fs/promises';

const BASE = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const resultados = [];

async function llamar(ruta, { method = 'GET', token, body, headers = {} } = {}) {
  const inicio = performance.now();
  const res = await fetch(`${BASE}/api${ruta}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const ms = Math.round(performance.now() - inicio);
  let json = null;
  try { json = await res.json(); } catch { /* respuesta sin JSON */ }
  return { status: res.status, json, headers: res.headers, ms };
}

async function caso(id, modulo, descripcion, esperado, fn) {
  let obtenido;
  let ok;
  try {
    ({ obtenido, ok } = await fn());
  } catch (err) {
    obtenido = `Excepción: ${err.message}`;
    ok = false;
  }
  const fila = { id, modulo, descripcion, esperado, obtenido, estado: ok ? 'APROBADO' : 'FALLIDO', fecha: new Date().toISOString() };
  resultados.push(fila);
  console.log(`${ok ? '✔' : '✘'} ${id} [${modulo}] ${descripcion}\n    esperado: ${esperado}\n    obtenido: ${obtenido}`);
}

await caso('SMK-01', 'Infraestructura', 'Health check de API y BD cloud', 'HTTP 200, db=ok', async () => {
  const r = await llamar('/health');
  return { obtenido: `HTTP ${r.status}, db=${r.json?.db} (${r.ms} ms)`, ok: r.status === 200 && r.json?.db === 'ok' };
});

await caso('SEG-01', 'M1 Autenticación', 'Intento de autoregistro', 'HTTP 403 AUTOREGISTRO_DESHABILITADO', async () => {
  const r = await llamar('/auth/registro', { method: 'POST', body: { email: 'x@x.cl', password: 'x' } });
  return { obtenido: `HTTP ${r.status} ${r.json?.codigo}`, ok: r.status === 403 && r.json?.codigo === 'AUTOREGISTRO_DESHABILITADO' };
});

await caso('SEG-02', 'M1 Autenticación', 'Acceso a datos sin token', 'HTTP 401', async () => {
  const r = await llamar('/beneficiarios');
  return { obtenido: `HTTP ${r.status} ${r.json?.codigo}`, ok: r.status === 401 };
});

await caso('SEG-03', 'M1 Autenticación', 'Token JWT falsificado (firma inválida)', 'HTTP 401 TOKEN_INVALIDO', async () => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const falso = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'x', rol: 'SUPER_ADMIN' })}.firmafalsa`;
  const r = await llamar('/dashboard/resumen', { token: falso });
  return { obtenido: `HTTP ${r.status} ${r.json?.codigo}`, ok: r.status === 401 && r.json?.codigo === 'TOKEN_INVALIDO' };
});

await caso('SEG-04', 'M1 Autenticación', 'Login con credenciales inexistentes', 'HTTP 401 mensaje genérico', async () => {
  const r = await llamar('/auth/login', { method: 'POST', body: { email: 'noexiste@sanjoaquin.cl', password: 'Incorrecta123*' } });
  return { obtenido: `HTTP ${r.status} "${r.json?.mensaje}"`, ok: r.status === 401 };
});

await caso('SEG-05', 'Seguridad HTTP', 'Cabeceras de seguridad (helmet)', 'HSTS, nosniff, frame-options presentes', async () => {
  const r = await llamar('/health');
  const h = ['strict-transport-security', 'x-content-type-options', 'x-frame-options'];
  const faltan = h.filter((x) => !r.headers.get(x));
  return { obtenido: faltan.length ? `Faltan: ${faltan.join(', ')}` : 'Todas presentes', ok: faltan.length === 0 };
});

await caso('SEG-06', 'Seguridad HTTP', 'CORS rechaza origen no autorizado', 'Sin Access-Control-Allow-Origin', async () => {
  const r = await llamar('/health', { headers: { Origin: 'https://sitio-malicioso.example' } });
  const acao = r.headers.get('access-control-allow-origin');
  return { obtenido: acao ? `ACAO=${acao}` : 'Sin cabecera ACAO', ok: !acao };
});

if (process.env.ORIGEN_PERMITIDO) {
  await caso('SEG-07', 'Seguridad HTTP', 'CORS permite el frontend oficial', 'ACAO = origen del frontend', async () => {
    const r = await llamar('/health', { headers: { Origin: process.env.ORIGEN_PERMITIDO } });
    const acao = r.headers.get('access-control-allow-origin');
    return { obtenido: `ACAO=${acao}`, ok: acao === process.env.ORIGEN_PERMITIDO };
  });
}

await caso('SEG-08', 'Seguridad HTTP', 'JSON malformado', 'HTTP 400 JSON_INVALIDO sin stack trace', async () => {
  const res = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"email":' });
  const j = await res.json().catch(() => ({}));
  return { obtenido: `HTTP ${res.status} ${j.codigo}`, ok: res.status === 400 && !JSON.stringify(j).includes('at ') };
});

async function login(email, password) {
  const r = await llamar('/auth/login', { method: 'POST', body: { email, password } });
  return r.json?.token ? r.json : null;
}

if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASS) {
  const admin = await login(process.env.ADMIN_EMAIL, process.env.ADMIN_PASS);
  await caso('FUN-01', 'M1 Autenticación', 'Login de administrador', 'HTTP 200 con JWT', async () => ({
    obtenido: admin ? `JWT recibido, rol ${admin.usuario.rol_codigo}` : 'Sin token', ok: Boolean(admin),
  }));
  if (admin) {
    await caso('FUN-02', 'M4 Dashboard', 'Resumen por 7 territorios y 3 tramos', '7 territorios, tramos 0-3/4-7/8-10', async () => {
      const r = await llamar('/dashboard/resumen', { token: admin.token });
      const tramos = r.json?.por_tramo?.map((t) => t.tramo).join(',');
      return {
        obtenido: `HTTP ${r.status}, ${r.json?.por_territorio?.length} territorios, tramos ${tramos} (${r.ms} ms)`,
        ok: r.status === 200 && r.json.por_territorio.length === 7 && ['0-3', '4-7', '8-10'].every((t) => tramos.includes(t)),
      };
    });
    await caso('SEG-09', 'M2 Registro', 'Inyección SQL en búsqueda', 'HTTP 200 sin error, consulta parametrizada', async () => {
      const r = await llamar(`/beneficiarios?q=${encodeURIComponent("' OR 1=1; DROP TABLE beneficiarios; --")}`, { token: admin.token });
      return { obtenido: `HTTP ${r.status}, ${r.json?.total} resultados`, ok: r.status === 200 && r.json.total === 0 };
    });
    await caso('FUN-03', 'M4 Auditoría', 'Integridad de la cadena de hash de la bitácora', 'integra=true', async () => {
      const r = await llamar('/auditoria/verificar', { token: admin.token });
      return { obtenido: `HTTP ${r.status}, integra=${r.json?.integra}, ${r.json?.eventos_verificados} eventos`, ok: r.json?.integra === true };
    });
  }
}

if (process.env.JJVV_EMAIL && process.env.JJVV_PASS) {
  const jjvv = await login(process.env.JJVV_EMAIL, process.env.JJVV_PASS);
  if (jjvv) {
    await caso('SEG-10', 'M1 RBAC', 'Representante JJVV intenta ver dashboard municipal', 'HTTP 403 SIN_PERMISO', async () => {
      const r = await llamar('/dashboard/resumen', { token: jjvv.token });
      return { obtenido: `HTTP ${r.status} ${r.json?.codigo}`, ok: r.status === 403 };
    });
    await caso('SEG-11', 'M1 RBAC', 'Representante JJVV intenta crear usuarios', 'HTTP 403 SIN_PERMISO', async () => {
      const r = await llamar('/usuarios', { method: 'POST', token: jjvv.token, body: { email: 'a@sanjoaquin.cl', nombre: 'Prueba', rol_codigo: 'SUPER_ADMIN' } });
      return { obtenido: `HTTP ${r.status} ${r.json?.codigo}`, ok: r.status === 403 };
    });
  }
}

const aprobados = resultados.filter((r) => r.estado === 'APROBADO').length;
console.log(`\nResultado: ${aprobados}/${resultados.length} aprobados contra ${BASE}`);
const archivo = `evidencia-smoke-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
await writeFile(archivo, JSON.stringify({ base: BASE, resultados }, null, 2));
console.log(`Evidencia guardada en ${archivo}`);
process.exitCode = aprobados === resultados.length ? 0 : 1;
