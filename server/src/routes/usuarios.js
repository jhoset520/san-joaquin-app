import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { HttpError, rolRequiereJjvv, validar, zId } from '../lib/http.js';
import { auditar } from '../lib/auditoria.js';
import { generarClaveTemporal } from '../lib/claves.js';
import { requierePermiso } from '../middleware/auth.js';

const zCodigoRol = z.string().trim().toUpperCase().regex(/^[A-Z_]{3,40}$/, 'Código de rol inválido');

async function permisosDeRol(q, codigo) {
  const { rows } = await q.query(
    `select r.codigo, coalesce(array_agg(rp.permiso_codigo) filter (where rp.permiso_codigo is not null), '{}') as permisos
       from roles r left join rol_permisos rp on rp.rol_codigo = r.codigo
      where r.codigo = $1 group by r.codigo`,
    [codigo],
  );
  return rows[0]?.permisos ?? null;
}

// Permisos de operación en terreno: cualquier gestor de usuarios puede
// delegarlos (el Supervisor crea Representantes JJVV aunque él no inscriba).
const PERMISOS_OPERATIVOS = new Set([
  'beneficiarios:registrar', 'beneficiarios:ver_territorio', 'entregas:registrar',
]);

/**
 * Anti-escalamiento: nadie puede crear o administrar cuentas de un rol
 * con permisos administrativos que el propio actor no posee
 * (p. ej. un Supervisor no puede crear un SUPER_ADMIN).
 */
function verificarSinEscalamiento(actor, permisosObjetivo) {
  const excede = permisosObjetivo.filter((p) => !PERMISOS_OPERATIVOS.has(p) && !actor.permisos.includes(p));
  if (excede.length) {
    throw new HttpError(403, 'ESCALAMIENTO_PRIVILEGIOS',
      'No puede administrar cuentas de un rol con más privilegios que el suyo');
  }
}

export function rutasUsuarios({ db, config }) {
  const r = Router();
  r.use(requierePermiso('usuarios:gestionar'));

  const crearSchema = z.object({
    email: z.string().trim().toLowerCase().max(120).email('Correo inválido')
      .refine((e) => !config.dominioCorreo || e.endsWith(`@${config.dominioCorreo}`),
        `Debe ser un correo institucional @${config.dominioCorreo}`),
    nombre: z.string().trim().min(3, 'Nombre muy corto').max(120),
    rol_codigo: zCodigoRol,
    jjvv_id: zId.nullish(),
  });

  r.get('/', async (_req, res) => {
    const { rows } = await db.query(
      `select u.id, u.email, u.nombre, u.rol_codigo, r.nombre as rol_nombre, u.jjvv_id,
              j.nombre as jjvv_nombre, u.activo, u.debe_cambiar_clave, u.ultimo_acceso,
              u.creado_en, (u.bloqueado_hasta > now()) as bloqueado
         from usuarios u
         join roles r on r.codigo = u.rol_codigo
         left join jjvv j on j.id = u.jjvv_id
        order by u.creado_en desc`,
    );
    res.json(rows);
  });

  r.post('/', async (req, res) => {
    const datos = validar(crearSchema, req.body);
    const permisosRol = await permisosDeRol(db, datos.rol_codigo);
    if (!permisosRol) throw new HttpError(400, 'ROL_INEXISTENTE', 'El rol indicado no existe');
    verificarSinEscalamiento(req.usuario, permisosRol);

    if (rolRequiereJjvv(permisosRol)) {
      if (!datos.jjvv_id) throw new HttpError(400, 'JJVV_REQUERIDA', 'Este rol requiere asignar una Junta de Vecinos');
      const { rowCount } = await db.query('select 1 from jjvv where id = $1 and activa', [datos.jjvv_id]);
      if (!rowCount) throw new HttpError(400, 'JJVV_INEXISTENTE', 'La Junta de Vecinos no existe');
    }

    const claveTemporal = generarClaveTemporal();
    const hash = await bcrypt.hash(claveTemporal, config.bcryptCosto);
    const usuario = await db.tx(async (q) => {
      const { rows } = await q.query(
        `insert into usuarios (email, nombre, rol_codigo, jjvv_id, password_hash, debe_cambiar_clave, creado_por)
         values ($1, $2, $3, $4, $5, true, $6)
         returning id, email, nombre, rol_codigo, jjvv_id, activo, debe_cambiar_clave, creado_en`,
        [datos.email, datos.nombre, datos.rol_codigo, datos.jjvv_id ?? null, hash, req.usuario.id],
      );
      await auditar(q, req, {
        tipo: 'USUARIO_CREADO',
        detalles: { nuevo_usuario: datos.email, rol: datos.rol_codigo, jjvv_id: datos.jjvv_id ?? null },
      });
      return rows[0];
    });
    // La clave temporal se muestra una sola vez; nunca se almacena en claro.
    res.status(201).json({ usuario, clave_temporal: claveTemporal });
  });

  async function cargarObjetivo(req) {
    const id = validar(z.object({ id: z.uuid('Id inválido') }), req.params).id;
    const { rows } = await db.query('select id, email, rol_codigo from usuarios where id = $1', [id]);
    if (!rows[0]) throw new HttpError(404, 'NO_ENCONTRADO', 'Usuario no encontrado');
    verificarSinEscalamiento(req.usuario, await permisosDeRol(db, rows[0].rol_codigo));
    return rows[0];
  }

  r.patch('/:id/estado', async (req, res) => {
    const objetivo = await cargarObjetivo(req);
    const { activo } = validar(z.object({ activo: z.boolean() }), req.body);
    if (objetivo.id === req.usuario.id) {
      throw new HttpError(400, 'OPERACION_INVALIDA', 'No puede desactivar su propia cuenta');
    }
    await db.tx(async (q) => {
      await q.query(
        'update usuarios set activo = $2, token_version = token_version + 1 where id = $1',
        [objetivo.id, activo],
      );
      await auditar(q, req, {
        tipo: activo ? 'USUARIO_ACTIVADO' : 'USUARIO_DESACTIVADO',
        detalles: { usuario_afectado: objetivo.email },
      });
    });
    res.json({ id: objetivo.id, activo });
  });

  r.post('/:id/restablecer-clave', async (req, res) => {
    const objetivo = await cargarObjetivo(req);
    const claveTemporal = generarClaveTemporal();
    const hash = await bcrypt.hash(claveTemporal, config.bcryptCosto);
    await db.tx(async (q) => {
      await q.query(
        `update usuarios set password_hash = $2, debe_cambiar_clave = true, intentos_fallidos = 0,
                bloqueado_hasta = null, token_version = token_version + 1
          where id = $1`,
        [objetivo.id, hash],
      );
      await auditar(q, req, { tipo: 'CLAVE_RESTABLECIDA', detalles: { usuario_afectado: objetivo.email } });
    });
    res.json({ clave_temporal: claveTemporal });
  });

  return r;
}

export function rutasRoles({ db }) {
  const r = Router();

  r.get('/permisos', requierePermiso('usuarios:gestionar'), async (_req, res) => {
    const { rows } = await db.query('select codigo, descripcion from permisos order by codigo');
    res.json(rows);
  });

  r.get('/', requierePermiso('usuarios:gestionar'), async (_req, res) => {
    const { rows } = await db.query(
      `select r.codigo, r.nombre, r.descripcion, r.es_sistema,
              coalesce(array_agg(rp.permiso_codigo order by rp.permiso_codigo)
                       filter (where rp.permiso_codigo is not null), '{}') as permisos
         from roles r left join rol_permisos rp on rp.rol_codigo = r.codigo
        group by r.codigo order by r.es_sistema desc, r.codigo`,
    );
    res.json(rows);
  });

  // Roles extensibles: p. ej. REPRESENTANTE_JARDIN, CLUB_DEPORTIVO
  r.post('/', requierePermiso('roles:gestionar'), async (req, res) => {
    const datos = validar(z.object({
      codigo: zCodigoRol,
      nombre: z.string().trim().min(3).max(80),
      descripcion: z.string().trim().max(300).optional(),
      permisos: z.array(z.string().trim()).min(1, 'Asigne al menos un permiso').max(50),
    }), req.body);
    const permisos = [...new Set(datos.permisos)];

    const { rows: validos } = await db.query('select codigo from permisos where codigo = any($1)', [permisos]);
    if (validos.length !== permisos.length) {
      throw new HttpError(400, 'PERMISO_INEXISTENTE', 'Uno o más permisos no existen');
    }
    verificarSinEscalamiento(req.usuario, permisos);

    await db.tx(async (q) => {
      await q.query(
        'insert into roles (codigo, nombre, descripcion, es_sistema) values ($1, $2, $3, false)',
        [datos.codigo, datos.nombre, datos.descripcion ?? null],
      );
      await q.query(
        'insert into rol_permisos (rol_codigo, permiso_codigo) select $1, unnest($2::text[])',
        [datos.codigo, permisos],
      );
      await auditar(q, req, { tipo: 'ROL_CREADO', detalles: { rol: datos.codigo, permisos } });
    });
    res.status(201).json({ ...datos, permisos, es_sistema: false });
  });

  return r;
}
