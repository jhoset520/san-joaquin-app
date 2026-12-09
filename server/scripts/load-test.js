// Prueba de carga/rendimiento (CE 3.1.5) con autocannon.
//
// Uso:
//   BASE_URL=https://san-joaquin-app.vercel.app TOKEN=<jwt de supervisor> npm run load-test
// Variables opcionales: CONEXIONES (def. 20), DURACION (seg, def. 20)
//
// Valores esperados de diseño (para el contraste del Capítulo 5):
//   p95 < 800 ms, tasa de error < 1 %.
import autocannon from 'autocannon';
import { writeFile } from 'node:fs/promises';

const BASE = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const conexiones = Number(process.env.CONEXIONES || 20);
const duracion = Number(process.env.DURACION || 20);
const headers = process.env.TOKEN ? { Authorization: `Bearer ${process.env.TOKEN}` } : {};

const escenarios = [
  { nombre: 'Health check', ruta: '/api/health' },
  ...(process.env.TOKEN ? [
    { nombre: 'Dashboard resumen (7 territorios)', ruta: '/api/dashboard/resumen' },
    { nombre: 'Listado beneficiarios', ruta: '/api/beneficiarios?limit=50' },
  ] : []),
];

const informe = [];
for (const e of escenarios) {
  console.log(`\n▶ ${e.nombre}: ${conexiones} conexiones durante ${duracion}s`);
  const r = await autocannon({ url: BASE + e.ruta, connections: conexiones, duration: duracion, headers });
  const total = r.requests.total;
  const errores = r.errors + r.timeouts + r.non2xx;
  const fila = {
    escenario: e.nombre,
    solicitudes: total,
    rps_promedio: r.requests.average,
    latencia_p50_ms: r.latency.p50,
    latencia_p90_ms: r.latency.p90,
    latencia_p99_ms: r.latency.p99,
    latencia_max_ms: r.latency.max,
    tasa_error: total ? Number((errores / total).toFixed(4)) : 0,
    cumple_p90_800ms: r.latency.p90 < 800,
    cumple_error_1pct: total ? errores / total < 0.01 : false,
    fecha: new Date().toISOString(),
  };
  informe.push(fila);
  console.table(fila);
}

const archivo = `evidencia-carga-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
await writeFile(archivo, JSON.stringify({ base: BASE, conexiones, duracion, informe }, null, 2));
console.log(`Evidencia guardada en ${archivo}`);
