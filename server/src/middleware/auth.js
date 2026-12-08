import jwt from 'jsonwebtoken';
import { HttpError } from '../lib/http.js';

export const SQL_PERFIL = `
  select u.id, u.email, u.nombre, u.rol_codigo, r.nombre as rol_nombre,
         u.jjvv_id, j.nombre as jjvv_nombre, j.territorio_id,
         u.activo, u.debe_cambiar_clave, u.token_version,
         coalesce(array_agg(rp.permiso_codigo order by rp.permiso_codigo)
                  filter (where rp.permiso_codigo is not null), '{}') as permisos
    from usuarios u
    join roles r on r.codigo = u.rol_codigo
    left join jjvv j on j.id = u.jjvv_id
    left join rol_permisos rp on rp.rol_codigo = u.rol_codigo
   where u.id = $1
   group by u.id, r.nombre, j.nombre, j.territorio_id`;

export function perfilPublico(u) {
  return {
    id: u.id,
    email: u.email,
    nombre: u.nombre,
    rol_codigo: u.rol_codigo,
    rol_nombre: u.rol_nombre,
    jjvv_id: u.jjvv_id,
    jjvv_nombre: u.jjvv_nombre,
    territorio_id: u.territorio_id,
    debe_cambiar_clave: u.debe_cambiar_clave,
    permisos: u.permisos,
  };
}

export function firmarToken(config, usuario) {
  return jwt.sign(
    { sub: usuario.id, ver: usuario.token_version, rol: usuario.rol_codigo },
    config.jwtSecret,
    { algorithm: 'HS256', expiresIn: config.jwtExpira, issuer: 'sj-api', audience: 'sj-web' },
  );
}

/**
 * Verifica el JWT y recarga desde la BD el usuario y sus permisos en cada
 * solicitud: una cuenta desactivada, un cambio de rol o de clave surten
 * efecto inmediato (token_version invalida tokens anteriores).
 */
export function autenticar({ db, config }) {
  return async (req, _res, next) => {
    const [tipo, token] = (req.get('authorization') || '').split(' ');
    if (tipo !== 'Bearer' || !token) {
      throw new HttpError(401, 'NO_AUTENTICADO', 'Debe iniciar sesión');
    }
    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecret, {
        algorithms: ['HS256'], issuer: 'sj-api', audience: 'sj-web',
      });
    } catch {
      throw new HttpError(401, 'TOKEN_INVALIDO', 'Sesión inválida o expirada');
    }
    const { rows } = await db.query(SQL_PERFIL, [payload.sub]);
    const u = rows[0];
    if (!u || !u.activo || u.token_version !== payload.ver) {
      throw new HttpError(401, 'SESION_REVOCADA', 'La sesión ya no es válida, ingrese nuevamente');
    }
    req.usuario = u;
    next();
  };
}

/**
 * Intercepción obligatoria: con credenciales temporales sólo se permite
 * cambiar la clave (lo hace cumplir el servidor, no sólo la interfaz).
 */
export function exigirClaveVigente(req, _res, next) {
  if (req.usuario?.debe_cambiar_clave) {
    throw new HttpError(403, 'CAMBIO_CLAVE_OBLIGATORIO',
      'Debe cambiar su contraseña temporal antes de continuar');
  }
  next();
}

export function requierePermiso(...permisos) {
  return (req, _res, next) => {
    const faltan = permisos.filter((p) => !req.usuario?.permisos?.includes(p));
    if (faltan.length) {
      throw new HttpError(403, 'SIN_PERMISO', 'Su perfil no tiene acceso a esta operación');
    }
    next();
  };
}
