// Carga db/datos_prueba.sql (DML) sobre DATABASE_URL. Ejecutar después de `npm run migrate`.
import { readFile } from 'node:fs/promises';
import { crearDb } from '../src/db.js';

const sql = await readFile(new URL('../db/datos_prueba.sql', import.meta.url), 'utf8');
const db = crearDb(process.env.DATABASE_URL);
try {
  await db.query(sql);
  const { rows } = await db.query('select (select count(*) from usuarios) as usuarios, (select count(*) from beneficiarios) as beneficiarios');
  console.log('Datos de prueba cargados:', rows[0]);
} catch (err) {
  console.error('Error cargando datos de prueba:', err.message);
  process.exitCode = 1;
} finally {
  await db.end();
}
