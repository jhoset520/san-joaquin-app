// SÓLO PARA DESARROLLO / ENSAYO DE LA DEMO.
// Levanta la API con un PostgreSQL embebido en memoria (PGlite), aplica la
// migración y carga cuentas y datos de ejemplo. No usa Supabase.
//
// Uso: npm run dev:local   (y en otra terminal, en la raíz: npm run dev)
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../src/app.js';
import { cargarConfig } from '../src/config.js';

const config = cargarConfig({
  JWT_SECRET: 'solo-desarrollo-local-no-usar-en-produccion-123456',
  NODE_ENV: 'local',
  CORS_ORIGINS: 'http://localhost:5173,http://127.0.0.1:5173',
  PORT: process.env.PORT || '3000',
});

const pg = new PGlite({ parsers: { 1082: (v) => v, 1700: (v) => Number.parseFloat(v) } });
const adaptar = (c) => ({
  query: async (t, p) => {
    const r = await c.query(t, p);
    return { rows: r.rows, rowCount: r.affectedRows || r.rows.length };
  },
});
const db = { ...adaptar(pg), tx: (fn) => pg.transaction((t) => fn(adaptar(t))), end: () => pg.close() };

await pg.exec(await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
await pg.exec(await readFile(new URL('../db/datos_prueba.sql', import.meta.url), 'utf8'));

createApp({ db, config }).listen(config.port, () => {
  console.log(`API local (PGlite en memoria) en http://localhost:${config.port}`);
  console.log('Cuentas de prueba: ver el encabezado de server/db/datos_prueba.sql');
  console.log('Los datos se pierden al detener el proceso.');
});
