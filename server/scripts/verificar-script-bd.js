// Ejecuta script de BD (schema.sql + datos_prueba.sql) en PostgreSQL embebido (PGlite)
// y verifica conteos, claves foráneas y restricciones. Uso: npm run verificar-bd
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('../db/', import.meta.url));
const db = new PGlite();
const t0 = Date.now();
await db.exec(readFileSync(dir + 'schema.sql', 'utf8'));
console.log(`▶ schema.sql        (DDL) ✔ ejecutado en ${Date.now() - t0} ms`);
const t1 = Date.now();
await db.exec(readFileSync(dir + 'datos_prueba.sql', 'utf8'));
console.log(`▶ datos_prueba.sql  (DML) ✔ ejecutado en ${Date.now() - t1} ms\n`);
console.log('Tablas y registros cargados:');
for (const t of ['roles','permisos','rol_permisos','territorios','jjvv','usuarios','beneficiarios','compras_juguetes','bitacora_auditoria']) {
  const { rows } = await db.query(`select count(*)::int n from ${t}`);
  console.log(`  ${t.padEnd(20)} ${String(rows[0].n).padStart(4)}`);
}
const { rows: fk } = await db.query(`select conrelid::regclass::text tabla, conname, confrelid::regclass::text ref
  from pg_constraint where contype='f' and connamespace='public'::regnamespace order by 1,2`);
console.log('\nClaves foráneas (integridad referencial):');
for (const f of fk) console.log(`  ${f.tabla.padEnd(18)} ${f.conname.padEnd(38)} → ${f.ref}`);
const { rows: ck } = await db.query(`select count(*)::int n from pg_constraint where contype='c' and connamespace='public'::regnamespace`);
console.log(`\nRestricciones CHECK: ${ck[0].n}`);
const pruebas = [
  ['Sexo fuera del dominio', `insert into beneficiarios (tipo_identificacion, rut_menor, nombres_menor, apellidos_menor, fecha_nacimiento, sexo, territorio_id, jjvv_id) values ('RUT','11111111-1','A','B','2020-01-01','X',1,1)`],
  ['JJVV inexistente (FK)', `insert into beneficiarios (tipo_identificacion, rut_menor, nombres_menor, apellidos_menor, fecha_nacimiento, sexo, territorio_id, jjvv_id) values ('RUT','11111111-1','A','B','2020-01-01','Masculino',1,999)`],
  ['Insertar evento en bitácora', `insert into bitacora_auditoria (tipo_accion, usuario_id, detalles_operacion) values ('PRUEBA_SCRIPT', 'admin@sanjoaquin.cl', '{}')`],
  ['Modificar bitácora (trigger)', `update bitacora_auditoria set tipo_accion = 'ALTERADO'`],
  ['Borrar bitácora (trigger)', `delete from bitacora_auditoria`],
  ['Compra con cantidad negativa', `insert into compras_juguetes (orden_compra, tramo_edad, cantidad, anio, registrado_por) values ('OC-X','0-3',-5,2026,'admin')`],
];
console.log('\nPruebas de restricciones:');
for (const [n, sql] of pruebas) {
  try { await db.exec(sql); console.log(n.startsWith('Insertar') ? `  ✔ ${n}: aceptado (hash SHA-256 calculado por trigger)` : `  ✘ ${n}: ACEPTADO (no esperado)`); }
  catch (e) { if (n.startsWith("Insertar")) throw e; console.log(`  ✔ ${n}: rechazado → ${e.message.split('\n')[0].slice(0, 90)}`); }
}
