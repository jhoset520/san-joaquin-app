// Prueba de integración contra un PostgreSQL real embebido (PGlite):
// aplica la migración sobre un esquema "legado" y recorre los flujos de la
// demostración de la EV3 de punta a punta a través de la API REST.
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../src/app.js';
import { cargarConfig } from '../src/config.js';

const config = cargarConfig({ JWT_SECRET: 'y'.repeat(48), NODE_ENV: 'test', BCRYPT_COSTO: '4' });

let pg;
let db;
let app;

function adaptar(cliente) {
  return {
    query: async (text, params) => {
      const r = await cliente.query(text, params);
      return { rows: r.rows, rowCount: r.affectedRows || r.rows.length };
    },
  };
}

// Esquema tal como lo dejó la versión anterior (frontend directo a Supabase)
const LEGADO = `
  create table beneficiarios (
    id bigserial primary key, tipo_identificacion text, rut_menor text unique, nombres_menor text,
    apellidos_menor text, fecha_nacimiento date, sexo text, territorio_id int, jjvv_id int,
    rut_tutor text, nombre_tutor text, estado_entrega text, estado_registro text,
    justificacion_duplicado text, fecha_registro timestamptz, tutor_escaneado_qr boolean,
    retiro_subsidiario boolean, observacion_retiro text);
  create table bitacora_auditoria (
    id bigserial primary key, usuario_id text, rol_usuario text, tipo_accion text,
    beneficiario_id bigint, identificador_menor text, detalles_operacion jsonb,
    fecha_evento timestamptz default now());
  insert into beneficiarios (tipo_identificacion, rut_menor, nombres_menor, apellidos_menor, fecha_nacimiento,
    sexo, territorio_id, jjvv_id, estado_entrega, fecha_registro)
  values ('RUT', '24965885-5', 'Legado', 'Previo', current_date - interval '5 years', 'Masculino', null, 3, null, now());
  insert into bitacora_auditoria (usuario_id, tipo_accion, detalles_operacion) values ('dirigente@sanjoaquin.cl', 'ENTREGA_VALIDADA_QR', '{}');
`;

const CLAVE_DEF = 'Navidad#2026sj';

async function loginYCambio(email, claveTemporal) {
  const l = await request(app).post('/api/auth/login').send({ email, password: claveTemporal });
  expect(l.status).toBe(200);
  expect(l.body.usuario.debe_cambiar_clave).toBe(true);
  const bloqueado = await request(app).get('/api/territorios').set('Authorization', `Bearer ${l.body.token}`);
  expect(bloqueado.body.codigo).toBe('CAMBIO_CLAVE_OBLIGATORIO');
  const c = await request(app).post('/api/auth/cambiar-clave').set('Authorization', `Bearer ${l.body.token}`)
    .send({ clave_actual: claveTemporal, clave_nueva: CLAVE_DEF });
  expect(c.status).toBe(200);
  // El token anterior queda revocado
  const viejo = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${l.body.token}`);
  expect(viejo.status).toBe(401);
  return c.body.token;
}

const tok = {};
const ids = {};
const auth = (t) => ({ Authorization: `Bearer ${t}` });

beforeAll(async () => {
  pg = new PGlite({ parsers: { 1082: (v) => v, 1700: (v) => Number.parseFloat(v) } });
  await pg.exec(LEGADO);
  const schema = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
  await pg.exec(schema);
  await pg.exec(schema); // idempotente
  db = {
    ...adaptar(pg),
    tx: (fn) => pg.transaction((t) => fn(adaptar(t))),
  };
  app = createApp({ db, config, logger: { error: (...a) => console.error(...a) } });
  const hash = await bcrypt.hash('Temporal#2026x', 4);
  await pg.query(
    `insert into usuarios (email, nombre, rol_codigo, password_hash) values ('admin@sanjoaquin.cl', 'Admin DIDECO', 'SUPER_ADMIN', $1)`,
    [hash],
  );
}, 60_000);

afterAll(async () => pg?.close());

describe('Migración sobre esquema legado', () => {
  it('conserva datos, completa territorio y elimina el UNIQUE de rut_menor', async () => {
    const { rows } = await pg.query(`select territorio_id, estado_entrega, estado_registro from beneficiarios where rut_menor = '24965885-5'`);
    expect(rows[0]).toEqual({ territorio_id: 3, estado_entrega: 'Pendiente', estado_registro: 'REGULAR' });
    const u = await pg.query(`select count(*)::int as n from pg_index where indrelid = 'beneficiarios'::regclass and indisunique and not indisprimary`);
    expect(u.rows[0].n).toBe(0);
    const t = await pg.query('select count(*)::int as n from territorios');
    expect(t.rows[0].n).toBe(7);
  });
});

describe('Flujo 1 — Autenticación y seguridad', () => {
  it('autoregistro imposible', async () => {
    const r = await request(app).post('/api/auth/registro').send({});
    expect(r.status).toBe(403);
  });

  it('admin ingresa con clave temporal y es interceptado para cambiarla', async () => {
    tok.admin = await loginYCambio('admin@sanjoaquin.cl', 'Temporal#2026x');
  });

  it('admin crea supervisor y representantes JJVV con credenciales temporales', async () => {
    const sup = await request(app).post('/api/usuarios').set(auth(tok.admin))
      .send({ email: 'supervisor@sanjoaquin.cl', nombre: 'Supervisora Municipal', rol_codigo: 'SUPERVISOR_MUNI' });
    expect(sup.status).toBe(201);
    tok.supervisor = await loginYCambio('supervisor@sanjoaquin.cl', sup.body.clave_temporal);

    const sinJjvv = await request(app).post('/api/usuarios').set(auth(tok.admin))
      .send({ email: 'x@sanjoaquin.cl', nombre: 'Sin JJVV', rol_codigo: 'REPRESENTANTE_JJVV' });
    expect(sinJjvv.body.codigo).toBe('JJVV_REQUERIDA');

    const dominio = await request(app).post('/api/usuarios').set(auth(tok.admin))
      .send({ email: 'x@gmail.com', nombre: 'Externo', rol_codigo: 'SUPERVISOR_MUNI' });
    expect(dominio.status).toBe(400);

    for (const [clave, jjvv] of [['jjvv1', 1], ['jjvv2', 2]]) {
      const r = await request(app).post('/api/usuarios').set(auth(tok.supervisor))
        .send({ email: `${clave}@sanjoaquin.cl`, nombre: `Dirigente ${clave}`, rol_codigo: 'REPRESENTANTE_JJVV', jjvv_id: jjvv });
      expect(r.status).toBe(201);
      tok[clave] = await loginYCambio(`${clave}@sanjoaquin.cl`, r.body.clave_temporal);
    }
  });

  it('supervisor no puede crear un SUPER_ADMIN (anti escalamiento)', async () => {
    const r = await request(app).post('/api/usuarios').set(auth(tok.supervisor))
      .send({ email: 'hack@sanjoaquin.cl', nombre: 'Escalamiento', rol_codigo: 'SUPER_ADMIN' });
    expect(r.status).toBe(403);
    expect(r.body.codigo).toBe('ESCALAMIENTO_PRIVILEGIOS');
  });

  it('roles extensibles: se crea REPRESENTANTE_JARDIN y se asigna a una cuenta', async () => {
    const rol = await request(app).post('/api/roles').set(auth(tok.admin)).send({
      codigo: 'REPRESENTANTE_JARDIN', nombre: 'Representante Jardín Infantil',
      permisos: ['beneficiarios:registrar', 'beneficiarios:ver_territorio', 'entregas:registrar'],
    });
    expect(rol.status).toBe(201);
    const u = await request(app).post('/api/usuarios').set(auth(tok.admin))
      .send({ email: 'jardin@sanjoaquin.cl', nombre: 'Jardín Los Peques', rol_codigo: 'REPRESENTANTE_JARDIN', jjvv_id: 4 });
    expect(u.status).toBe(201);
  });
});

describe('Flujo 2 — Registro e identificación flexible', () => {
  const base = { nombres_menor: 'Mateo Ignacio', apellidos_menor: 'Rojas Silva', sexo: 'Masculino' };

  it('inscribe un niño con RUT y otro con IPE', async () => {
    const rut = await request(app).post('/api/beneficiarios').set(auth(tok.jjvv1)).send({
      ...base, tipo_identificacion: 'RUT', identificador: '25.123.456-6', fecha_nacimiento: '2019-05-10',
      rut_tutor: '12.345.678-5', nombre_tutor: 'Carla Silva',
    });
    expect(rut.status).toBe(201);
    expect(rut.body).toMatchObject({ rut_menor: '25123456-6', estado_registro: 'REGULAR', jjvv_id: 1, territorio_id: 1 });
    ids.rut = rut.body.id;

    const ipe = await request(app).post('/api/beneficiarios').set(auth(tok.jjvv1)).send({
      ...base, nombres_menor: 'Sofía', sexo: 'Femenino', tipo_identificacion: 'IPE', identificador: 'ipe-10928374',
      fecha_nacimiento: '2023-01-15', tutor_sin_run: true, nombre_tutor: 'María Pérez',
    });
    expect(ipe.status).toBe(201);
    expect(ipe.body.rut_menor).toBe('IPE-10928374');
    ids.ipe = ipe.body.id;
  });

  it('duplicado en la misma nómina se bloquea', async () => {
    const r = await request(app).post('/api/beneficiarios').set(auth(tok.jjvv1)).send({
      ...base, tipo_identificacion: 'RUT', identificador: '25123456-6', fecha_nacimiento: '2019-05-10',
    });
    expect(r.status).toBe(409);
    expect(r.body.codigo).toBe('DUPLICADO_MISMA_NOMINA');
  });

  it('duplicado en otro territorio exige justificación y queda OBSERVADO', async () => {
    const intento = { ...base, tipo_identificacion: 'RUT', identificador: '25123456-6', fecha_nacimiento: '2019-05-10' };
    const sinJust = await request(app).post('/api/beneficiarios').set(auth(tok.jjvv2)).send(intento);
    expect(sinJust.status).toBe(409);
    expect(sinJust.body.codigo).toBe('DUPLICADO');
    expect(sinJust.body.coincidencias[0].territorio).toBe('Territorio 1');

    const conJust = await request(app).post('/api/beneficiarios').set(auth(tok.jjvv2))
      .send({ ...intento, justificacion_duplicado: 'Menor en acogida temporal con abuela en territorio 2' });
    expect(conJust.status).toBe(201);
    expect(conJust.body.estado_registro).toBe('OBSERVADO');
    ids.observado = conJust.body.id;
  });

  it('el duplicado de un registro legado (antes bloqueado por UNIQUE) ahora se permite como OBSERVADO', async () => {
    const r = await request(app).post('/api/beneficiarios').set(auth(tok.jjvv1)).send({
      ...base, tipo_identificacion: 'RUT', identificador: '24965885-5', fecha_nacimiento: '2021-03-03',
      justificacion_duplicado: 'Familia se trasladó desde el territorio 3 durante el año',
    });
    expect(r.status).toBe(201);
    expect(r.body.estado_registro).toBe('OBSERVADO');
  });

  it('cada representante sólo ve su propia JJVV', async () => {
    const r = await request(app).get('/api/beneficiarios').set(auth(tok.jjvv2));
    expect(r.body.datos.every((b) => b.jjvv_id === 2)).toBe(true);
    const ajeno = await request(app).post(`/api/beneficiarios/${ids.rut}/entrega`).set(auth(tok.jjvv2))
      .send({ metodo: 'SUBSIDIARIO', observacion: 'Intento de entregar un beneficio de otra JJVV' });
    expect(ajeno.status).toBe(404);
  });
});

describe('Flujo 3 — Entrega territorial', () => {
  it('rechaza cédula de una persona distinta al tutor', async () => {
    const r = await request(app).post(`/api/beneficiarios/${ids.rut}/entrega`).set(auth(tok.jjvv1))
      .send({ metodo: 'QR', codigo_leido: 'https://portal.sidiv.registrocivil.cl/docstatus?RUN=11111111-1&type=CEDULA' });
    expect(r.status).toBe(422);
    expect(r.body.codigo).toBe('RUN_NO_COINCIDE');
  });

  it('entrega validada escaneando el QR de la cédula del tutor', async () => {
    const r = await request(app).post(`/api/beneficiarios/${ids.rut}/entrega`).set(auth(tok.jjvv1))
      .send({ metodo: 'QR', codigo_leido: 'https://portal.sidiv.registrocivil.cl/docstatus?RUN=12345678-5&type=CEDULA&serial=A1' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ estado_entrega: 'Entregado', metodo_entrega: 'QR', rut_retira: '12345678-5', tutor_escaneado_qr: true });
  });

  it('no permite entregar dos veces', async () => {
    const r = await request(app).post(`/api/beneficiarios/${ids.rut}/entrega`).set(auth(tok.jjvv1))
      .send({ metodo: 'SUBSIDIARIO', observacion: 'Segundo intento de entrega del mismo juguete' });
    expect(r.status).toBe(409);
  });

  it('retiro subsidiario por la JJVV para tutor sin RUN nacional', async () => {
    const r = await request(app).post(`/api/beneficiarios/${ids.ipe}/entrega`).set(auth(tok.jjvv1))
      .send({ metodo: 'SUBSIDIARIO', observacion: 'Tutora extranjera sin RUN; la dirigenta retira como custodia y entrega en domicilio' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ retiro_subsidiario: true, metodo_entrega: 'SUBSIDIARIO' });
  });

  it('el representante no puede revertir; el supervisor sí, con motivo auditado', async () => {
    const jj = await request(app).post(`/api/beneficiarios/${ids.ipe}/revertir-entrega`).set(auth(tok.jjvv1)).send({ motivo: 'Error de digitación en terreno' });
    expect(jj.status).toBe(403);
    const sup = await request(app).post(`/api/beneficiarios/${ids.ipe}/revertir-entrega`).set(auth(tok.supervisor)).send({ motivo: 'Error de digitación en terreno' });
    expect(sup.status).toBe(200);
    expect(sup.body.estado_entrega).toBe('Pendiente');
  });
});

describe('Flujo 4 — Dashboard municipal y auditoría', () => {
  it('compras y monitor por 7 territorios y tramos 0-3 / 4-7 / 8-10', async () => {
    const anio = new Date().getFullYear();
    const c = await request(app).post('/api/compras').set(auth(tok.supervisor))
      .send({ anio, tramo_edad: '4-7', cantidad: 120, orden_compra: '2404-55-LE26', proveedor: 'Juguetería X' });
    expect(c.status).toBe(201);

    const r = await request(app).get('/api/dashboard/resumen').set(auth(tok.supervisor));
    expect(r.status).toBe(200);
    expect(r.body.por_territorio).toHaveLength(7);
    expect(r.body.por_tramo.map((t) => t.tramo)).toEqual(['0-3', '4-7', '8-10']);
    expect(r.body.kpis).toMatchObject({ comprados: 120, asignados: 5, entregados: 1, observados: 2, observados_sin_revisar: 2 });
    expect(r.body.kpis.disponibles).toBe(115);
    expect(r.body.por_territorio.find((t) => t.id === 1)).toMatchObject({ asignados: 3, entregados: 1 });
  });

  it('el representante JJVV no ve el dashboard municipal', async () => {
    const r = await request(app).get('/api/dashboard/resumen').set(auth(tok.jjvv1));
    expect(r.status).toBe(403);
  });

  it('bandeja de observados y resolución del supervisor', async () => {
    const bandeja = await request(app).get('/api/beneficiarios?pendientes_revision=true').set(auth(tok.supervisor));
    expect(bandeja.body.total).toBe(2);
    const r = await request(app).post(`/api/beneficiarios/${ids.observado}/revision`).set(auth(tok.supervisor))
      .send({ resultado: 'RECHAZADO', comentario: 'Se mantiene sólo la inscripción del territorio 1' });
    expect(r.status).toBe(200);
    expect(r.body.estado_entrega).toBe('Anulado');
  });

  it('proyección de demanda para Mercado Público', async () => {
    const r = await request(app).get('/api/dashboard/proyeccion').set(auth(tok.supervisor));
    expect(r.status).toBe(200);
    expect(r.body.proyeccion).toHaveLength(3);
  });

  it('bitácora: registra cada acción con usuario y hora, es inmutable y su cadena de hash es íntegra', async () => {
    const lista = await request(app).get('/api/auditoria?limit=500').set(auth(tok.supervisor));
    const tipos = new Set(lista.body.datos.map((e) => e.tipo_accion));
    for (const t of ['LOGIN_EXITOSO', 'CAMBIO_CLAVE', 'USUARIO_CREADO', 'ROL_CREADO', 'REGISTRO_BENEFICIARIO',
      'DUPLICADO_DETECTADO', 'REGISTRO_DUPLICADO_JUSTIFICADO', 'ENTREGA_VALIDADA_QR', 'RETIRO_SUBSIDIARIO_JJVV',
      'REVERSION_ENTREGA', 'COMPRA_REGISTRADA', 'OBSERVADO_RECHAZADO']) {
      expect(tipos, t).toContain(t);
    }
    expect(lista.body.datos.every((e) => e.fecha_evento && e.usuario_id)).toBe(true);

    await expect(pg.query(`update bitacora_auditoria set tipo_accion = 'X'`)).rejects.toThrow(/inmutable/);
    await expect(pg.query('delete from bitacora_auditoria')).rejects.toThrow(/inmutable/);

    const v = await request(app).get('/api/auditoria/verificar').set(auth(tok.supervisor));
    expect(v.body.integra).toBe(true);
    expect(v.body.eventos_verificados).toBeGreaterThan(20);
  });

  it('detecta manipulación de la bitácora aunque se desactive el trigger', async () => {
    await pg.exec(`
      alter table bitacora_auditoria disable trigger trg_bitacora_inmutable;
      update bitacora_auditoria set usuario_id = 'otro@sanjoaquin.cl' where id = (select max(id) - 3 from bitacora_auditoria);
      alter table bitacora_auditoria enable trigger trg_bitacora_inmutable;`);
    const v = await request(app).get('/api/auditoria/verificar').set(auth(tok.supervisor));
    expect(v.body.integra).toBe(false);
    expect(v.body.eventos_alterados).toHaveLength(1);
  });

  it('exporta reportes CSV para Contraloría y nómina', async () => {
    const c = await request(app).get('/api/reportes/contraloria.csv').set(auth(tok.supervisor));
    expect(c.status).toBe(200);
    expect(c.headers['content-type']).toContain('text/csv');
    expect(c.text).toContain('Hash SHA-256');
    expect(c.text).toContain('RETIRO_SUBSIDIARIO_JJVV');
    const n = await request(app).get('/api/reportes/nomina.csv').set(auth(tok.supervisor));
    expect(n.text).toContain('IPE-10928374');
    const jj = await request(app).get('/api/reportes/nomina.csv').set(auth(tok.jjvv1));
    expect(jj.status).toBe(403);
  });
});
