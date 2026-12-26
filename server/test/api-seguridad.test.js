import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { cargarConfig } from '../src/config.js';

const config = cargarConfig({
  JWT_SECRET: 'x'.repeat(48),
  CORS_ORIGINS: 'https://front.ejemplo.cl',
  NODE_ENV: 'test',
  BCRYPT_COSTO: '4',
});

const PERMISOS = {
  SUPER_ADMIN: ['auditoria:ver', 'beneficiarios:registrar', 'beneficiarios:revisar', 'beneficiarios:ver_todos',
    'compras:gestionar', 'dashboard:ver', 'entregas:registrar', 'entregas:revertir', 'reportes:exportar',
    'roles:gestionar', 'usuarios:gestionar'],
  REPRESENTANTE_JJVV: ['beneficiarios:registrar', 'beneficiarios:ver_territorio', 'entregas:registrar'],
};

/**
 * BD simulada: responde a las consultas por patrón y registra todo lo
 * ejecutado (para verificar que se audita).
 */
function crearDbFalsa() {
  const usuarios = new Map();
  const ejecutadas = [];
  const db = {
    usuarios,
    ejecutadas,
    async query(sql, params = []) {
      ejecutadas.push({ sql, params });
      if (/^select 1$/.test(sql.trim())) return { rows: [{}], rowCount: 1 };
      if (sql.includes('from usuarios where email = $1')) {
        const u = [...usuarios.values()].find((x) => x.email === params[0]);
        return { rows: u ? [u] : [] };
      }
      if (sql.includes('select password_hash from usuarios where id = $1')) {
        const u = usuarios.get(params[0]);
        return { rows: u ? [u] : [] };
      }
      if (sql.includes('group by u.id, r.nombre')) { // SQL_PERFIL
        const u = usuarios.get(params[0]);
        return { rows: u ? [{ ...u, rol_nombre: u.rol_codigo, permisos: PERMISOS[u.rol_codigo] }] : [] };
      }
      if (sql.startsWith('update usuarios')) {
        const u = usuarios.get(params[0]);
        if (u && sql.includes('intentos_fallidos = $2')) {
          u.intentos_fallidos = params[1];
          u.bloqueado_hasta = params[2] ? new Date(Date.now() + 60_000) : null;
        }
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    async tx(fn) { return fn(db); },
  };
  return db;
}

let db;
let app;

async function agregarUsuario(id, rol, extra = {}) {
  db.usuarios.set(id, {
    id, email: `${id}@sanjoaquin.cl`, nombre: id, rol_codigo: rol, activo: true,
    debe_cambiar_clave: false, token_version: 0, intentos_fallidos: 0, bloqueado_hasta: null,
    jjvv_id: rol === 'REPRESENTANTE_JJVV' ? 1 : null,
    password_hash: await bcrypt.hash('Correcta#2026x', 4),
    ...extra,
  });
}

function token(id, ver = 0) {
  return jwt.sign({ sub: id, ver }, config.jwtSecret, { algorithm: 'HS256', issuer: 'sj-api', audience: 'sj-web', expiresIn: '1h' });
}

beforeEach(async () => {
  db = crearDbFalsa();
  app = createApp({ db, config, logger: { error() {} } });
  await agregarUsuario('admin', 'SUPER_ADMIN');
  await agregarUsuario('jjvv', 'REPRESENTANTE_JJVV');
  await agregarUsuario('nuevo', 'REPRESENTANTE_JJVV', { debe_cambiar_clave: true });
});

describe('Módulo 1 — Autenticación', () => {
  it('SEG: no existe autoregistro', async () => {
    const r = await request(app).post('/api/auth/registro').send({ email: 'a@b.cl', password: 'x' });
    expect(r.status).toBe(403);
    expect(r.body.codigo).toBe('AUTOREGISTRO_DESHABILITADO');
  });

  it('FUN: login correcto entrega JWT y perfil sin hash de clave', async () => {
    const r = await request(app).post('/api/auth/login').send({ email: 'admin@sanjoaquin.cl', password: 'Correcta#2026x' });
    expect(r.status).toBe(200);
    expect(r.body.token).toBeTruthy();
    expect(r.body.usuario.permisos).toContain('usuarios:gestionar');
    expect(JSON.stringify(r.body)).not.toContain('password_hash');
    expect(db.ejecutadas.some((q) => q.sql.includes('bitacora_auditoria') && q.params.includes('LOGIN_EXITOSO'))).toBe(true);
  });

  it('SEG: credenciales incorrectas y cuenta inexistente reciben el mismo mensaje genérico', async () => {
    const a = await request(app).post('/api/auth/login').send({ email: 'admin@sanjoaquin.cl', password: 'Mala#2026xx' });
    const b = await request(app).post('/api/auth/login').send({ email: 'nadie@sanjoaquin.cl', password: 'Mala#2026xx' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.mensaje).toBe(b.body.mensaje);
  });

  it('SEG: bloqueo de cuenta tras 5 intentos fallidos (fuerza bruta)', async () => {
    for (let i = 0; i < 4; i++) {
      const r = await request(app).post('/api/auth/login').send({ email: 'jjvv@sanjoaquin.cl', password: 'Mala#2026xx' });
      expect(r.status).toBe(401);
    }
    const quinto = await request(app).post('/api/auth/login').send({ email: 'jjvv@sanjoaquin.cl', password: 'Mala#2026xx' });
    expect(quinto.status).toBe(423);
    const conClaveCorrecta = await request(app).post('/api/auth/login').send({ email: 'jjvv@sanjoaquin.cl', password: 'Correcta#2026x' });
    expect(conClaveCorrecta.status).toBe(423);
  });

  it('SEG: usuario con clave temporal es interceptado en toda ruta de negocio', async () => {
    const t = token('nuevo');
    const r = await request(app).get('/api/beneficiarios').set('Authorization', `Bearer ${t}`);
    expect(r.status).toBe(403);
    expect(r.body.codigo).toBe('CAMBIO_CLAVE_OBLIGATORIO');
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${t}`);
    expect(me.status).toBe(200);
    expect(me.body.debe_cambiar_clave).toBe(true);
  });

  it('SEG: la nueva clave debe cumplir la política', async () => {
    const r = await request(app).post('/api/auth/cambiar-clave')
      .set('Authorization', `Bearer ${token('nuevo')}`)
      .send({ clave_actual: 'Correcta#2026x', clave_nueva: '12345' });
    expect(r.status).toBe(400);
    expect(r.body.codigo).toBe('CLAVE_DEBIL');
  });
});

describe('JWT y RBAC', () => {
  it('SEG: sin token → 401', async () => {
    const r = await request(app).get('/api/dashboard/resumen');
    expect(r.status).toBe(401);
  });

  it('SEG: token firmado con otro secreto → 401', async () => {
    const falso = jwt.sign({ sub: 'admin', ver: 0 }, 'otro-secreto-'.repeat(4), { issuer: 'sj-api', audience: 'sj-web' });
    const r = await request(app).get('/api/dashboard/resumen').set('Authorization', `Bearer ${falso}`);
    expect(r.status).toBe(401);
  });

  it('SEG: token con algoritmo "none" → 401', async () => {
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const sinFirma = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: 'admin', ver: 0, iss: 'sj-api', aud: 'sj-web' })}.`;
    const r = await request(app).get('/api/usuarios').set('Authorization', `Bearer ${sinFirma}`);
    expect(r.status).toBe(401);
  });

  it('SEG: token revocado tras cambio de clave (token_version) → 401', async () => {
    db.usuarios.get('admin').token_version = 1;
    const r = await request(app).get('/api/usuarios').set('Authorization', `Bearer ${token('admin', 0)}`);
    expect(r.status).toBe(401);
    expect(r.body.codigo).toBe('SESION_REVOCADA');
  });

  it('SEG: cuenta desactivada → 401 aunque el token siga vigente', async () => {
    db.usuarios.get('admin').activo = false;
    const r = await request(app).get('/api/usuarios').set('Authorization', `Bearer ${token('admin')}`);
    expect(r.status).toBe(401);
  });

  it.each([
    ['get', '/api/dashboard/resumen'],
    ['get', '/api/usuarios'],
    ['post', '/api/usuarios'],
    ['get', '/api/auditoria'],
    ['get', '/api/reportes/contraloria.csv'],
    ['post', '/api/roles'],
    ['post', '/api/compras'],
    ['post', '/api/beneficiarios/1/revision'],
    ['post', '/api/beneficiarios/1/revertir-entrega'],
  ])('SEG: Representante JJVV no accede a %s %s → 403', async (metodo, ruta) => {
    const r = await request(app)[metodo](ruta).set('Authorization', `Bearer ${token('jjvv')}`).send({});
    expect(r.status).toBe(403);
    expect(r.body.codigo).toBe('SIN_PERMISO');
  });
});

describe('Validación de entrada', () => {
  it('rechaza RUT de menor inválido', async () => {
    const r = await request(app).post('/api/beneficiarios').set('Authorization', `Bearer ${token('jjvv')}`).send({
      tipo_identificacion: 'RUT', identificador: '12345678-9', nombres_menor: 'Ana', apellidos_menor: 'Rojas',
      fecha_nacimiento: '2020-01-01', sexo: 'Femenino',
    });
    expect(r.status).toBe(400);
    expect(r.body.codigo).toBe('RUT_INVALIDO');
  });

  it('rechaza menor fuera del rango 0-10 años', async () => {
    const r = await request(app).post('/api/beneficiarios').set('Authorization', `Bearer ${token('jjvv')}`).send({
      tipo_identificacion: 'IPE', identificador: 'IPE-10928374', nombres_menor: 'Ana', apellidos_menor: 'Rojas',
      fecha_nacimiento: '2010-01-01', sexo: 'Femenino',
    });
    expect(r.status).toBe(400);
    expect(r.body.codigo).toBe('FUERA_DE_RANGO');
  });

  it('rechaza caracteres no permitidos (XSS) en nombres', async () => {
    const r = await request(app).post('/api/beneficiarios').set('Authorization', `Bearer ${token('jjvv')}`).send({
      tipo_identificacion: 'IPE', identificador: 'IPE-10928374', nombres_menor: '<script>alert(1)</script>',
      apellidos_menor: 'Rojas', fecha_nacimiento: '2020-01-01', sexo: 'Femenino',
    });
    expect(r.status).toBe(400);
    expect(r.body.codigo).toBe('VALIDACION');
  });

  it('entrega subsidiaria exige observación fundamentada', async () => {
    const r = await request(app).post('/api/beneficiarios/1/entrega').set('Authorization', `Bearer ${token('jjvv')}`)
      .send({ metodo: 'SUBSIDIARIO', observacion: 'corta' });
    expect(r.status).toBe(400);
  });

  it('JSON malformado → 400 sin filtrar detalles internos', async () => {
    const r = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email":');
    expect(r.status).toBe(400);
    expect(r.body.codigo).toBe('JSON_INVALIDO');
  });
});

describe('Seguridad HTTP', () => {
  it('cabeceras de helmet y sin x-powered-by', async () => {
    const r = await request(app).get('/api/health');
    expect(r.status).toBe(200);
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['strict-transport-security']).toBeTruthy();
    expect(r.headers['x-powered-by']).toBeUndefined();
  });

  it('CORS sólo para el frontend autorizado', async () => {
    const ok = await request(app).get('/api/health').set('Origin', 'https://front.ejemplo.cl');
    const malo = await request(app).get('/api/health').set('Origin', 'https://malicioso.example');
    expect(ok.headers['access-control-allow-origin']).toBe('https://front.ejemplo.cl');
    expect(malo.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('health informa BD caída con 503', async () => {
    db.query = async () => { throw new Error('sin conexión'); };
    const r = await request(app).get('/api/health');
    expect(r.status).toBe(503);
    expect(r.body.db).toBe('error');
  });
});
