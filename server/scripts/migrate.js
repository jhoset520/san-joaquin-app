// Aplica db/schema.sql sobre DATABASE_URL (idempotente).
// Uso: npm run migrate
import { readFile } from 'node:fs/promises';
import { crearDb } from '../src/db.js';

const sql = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
const db = crearDb(process.env.DATABASE_URL);
try {
  await db.query(sql);
  const { rows } = await db.query(
    `select (select count(*) from roles) as roles, (select count(*) from territorios) as territorios,
            (select count(*) from beneficiarios) as beneficiarios, (select count(*) from usuarios) as usuarios`,
  );
  console.log('Migración aplicada correctamente:', rows[0]);
} catch (err) {
  console.error('Error aplicando la migración:', err.message);
  process.exitCode = 1;
} finally {
  await db.end();
}
