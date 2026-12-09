// Verifica el script de BD entregable: DDL (schema.sql) + DML (datos_prueba.sql)
// sobre PostgreSQL real, ejecutado dos veces (idempotencia).
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../src/app.js';
import { cargarConfig } from '../src/config.js';
import { validarRut } from '../src/lib/rut.js';

let pg;
let app;
const leer = (f) => readFile(new URL(`../db/${f}`, import.meta.url), 'utf8');

beforeAll(async () => {
  pg = new PGlite({ parsers: { 1082: (v) => v } });
  for (let i = 0; i < 2; i++) {
    await pg.exec(await leer('schema.sql'));
    await pg.exec(await leer('datos_prueba.sql'));
  }
  const adaptar = (c) => ({ query: async (t, p) => { const r = await c.query(t, p); return { rows: r.rows, rowCount: r.affectedRows || r.rows.length }; } });
  const db = { ...adaptar(pg), tx: (fn) => pg.transaction((t) => fn(adaptar(t))) };
  app = createApp({ db, config: cargarConfig({ JWT_SECRET: 'z'.repeat(48) }), logger: { error() {} } });
}, 60_000);
afterAll(() => pg?.close());

describe('Script de base de datos (DDL + DML)', () => {
  it('crea las 9 tablas con llaves primarias', async () => {
    const { rows } = await pg.query(`select count(*)::int as n from information_schema.table_constraints
      where table_schema = 'public' and constraint_type = 'PRIMARY KEY'`);
    expect(rows[0].n).toBe(9);
  });

  it('crea las llaves foráneas de integridad referencial', async () => {
    const { rows } = await pg.query(`select count(*)::int as n from information_schema.table_constraints
      where table_schema = 'public' and constraint_type = 'FOREIGN KEY'`);
    expect(rows[0].n).toBeGreaterThanOrEqual(8);
  });

  it('carga datos de prueba sin duplicar al ejecutarse dos veces', async () => {
    const { rows } = await pg.query(`select (select count(*) from usuarios)::int as u, (select count(*) from beneficiarios)::int as b,
      (select count(*) from compras_juguetes)::int as c, (select count(*) from territorios)::int as t`);
    expect(rows[0]).toEqual({ u: 5, b: 120, c: 3, t: 7 });

    // Base heredada de la versión anterior: exigía RUN y nombre del tutor.
    // Al volver a ejecutar la migración debe aceptar un tutor sin RUN nacional.
    await pg.exec('alter table beneficiarios alter column rut_tutor set not null; alter table beneficiarios alter column nombre_tutor set not null;');
    await pg.exec(await leer('schema.sql'));
    const sinRun = await pg.query(`insert into beneficiarios (rut_menor, nombres_menor, apellidos_menor, fecha_nacimiento, sexo, tutor_sin_run)
      values ('25345678-7', 'A', 'B', '2018-01-02', 'Masculino', true) returning id`);
    await pg.query('delete from beneficiarios where id = $1', [sinRun.rows[0].id]);
  });

  it('todos los RUT de prueba son válidos (Módulo 11)', async () => {
    const { rows } = await pg.query('select rut_menor, rut_tutor from beneficiarios');
    expect(rows.every((r) => validarRut(r.rut_menor) && validarRut(r.rut_tutor))).toBe(true);
  });

  it('las cuentas de prueba permiten iniciar sesión', async () => {
    const r = await request(app).post('/api/auth/login').send({ email: 'supervisor@sanjoaquin.cl', password: 'Demo#2026sj' });
    expect(r.status).toBe(200);
    const t = await request(app).post('/api/auth/login').send({ email: 'nuevo@sanjoaquin.cl', password: 'Temporal#2026' });
    expect(t.body.usuario.debe_cambiar_clave).toBe(true);
  });

  it('las restricciones CHECK rechazan datos inválidos', async () => {
    await expect(pg.query(`insert into beneficiarios (rut_menor, nombres_menor, apellidos_menor, fecha_nacimiento, sexo, estado_registro)
      values ('1-9', 'A', 'B', '2020-01-01', 'Masculino', 'OBSERVADO')`)).rejects.toThrow(/chk_benef_observado_justificado/);
    await expect(pg.query(`insert into compras_juguetes (anio, tramo_edad, cantidad, registrado_por) values (2026, '9-12', 1, 'x')`))
      .rejects.toThrow(/check/i);
    await expect(pg.query(`insert into beneficiarios (rut_menor, nombres_menor, apellidos_menor, fecha_nacimiento, sexo)
      values ('1-9', 'A', 'B', '2020-01-01', 'X')`)).rejects.toThrow(/chk_benef_sexo/);
  });
});
