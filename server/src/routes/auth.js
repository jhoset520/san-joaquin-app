import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { HttpError, validar } from '../lib/http.js';
import { auditar } from '../lib/auditoria.js';
import { incumplimientosClave } from '../lib/claves.js';
import { SQL_PERFIL, autenticar, firmarToken, perfilPublico } from '../middleware/auth.js';

// Hash señuelo: se compara igual aunque el correo no exista, para que el
// tiempo de respuesta no revele qué cuentas existen.
const HASH_SENUELO = bcrypt.hashSync('clave-inexistente-senuelo', 10);

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(120).email('Correo inválido'),
  password: z.string().min(1, 'Ingrese su contraseña').max(200),
});

const cambioSchema = z.object({
  clave_actual: z.string().min(1).max(200),
  clave_nueva: z.string().min(1).max(200),
});

export function rutasAuth({ db, config }) {
  const r = Router();

  const limitadorLogin = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new HttpError(429, 'DEMASIADOS_INTENTOS',
      'Demasiados intentos desde esta conexión. Espere 15 minutos.')),
  });

  // Cierre de autoregistro: el endpoint existe sólo para responder
  // explícitamente que no está permitido.
  r.all('/registro', () => {
    throw new HttpError(403, 'AUTOREGISTRO_DESHABILITADO',
      'No existe registro abierto. Las cuentas son creadas por la Administración o Supervisión Municipal.');
  });

  r.post('/login', limitadorLogin, async (req, res) => {
    const { email, password } = validar(loginSchema, req.body);
    const { rows } = await db.query(
      `select id, email, rol_codigo, password_hash, activo, intentos_fallidos,
              bloqueado_hasta, token_version
         from usuarios where email = $1`,
      [email],
    );
    const u = rows[0];

    if (u?.bloqueado_hasta && new Date(u.bloqueado_hasta) > new Date()) {
      const segundos = Math.ceil((new Date(u.bloqueado_hasta) - Date.now()) / 1000);
      await auditar(db, req, { tipo: 'LOGIN_RECHAZADO_CUENTA_BLOQUEADA', usuario: u, detalles: { email } });
      throw new HttpError(423, 'CUENTA_BLOQUEADA',
        `Cuenta bloqueada temporalmente por intentos fallidos. Intente en ${segundos} segundos.`,
        { segundos });
    }

    const claveOk = await bcrypt.compare(password, u?.password_hash ?? HASH_SENUELO);
    if (!u || !claveOk || !u.activo) {
      if (u) {
        const intentos = u.intentos_fallidos + 1;
        const bloquear = intentos >= config.loginMaxIntentos;
        await db.query(
          `update usuarios
              set intentos_fallidos = $2,
                  bloqueado_hasta = case when $3 then now() + make_interval(mins => $4) else null end
            where id = $1`,
          [u.id, bloquear ? 0 : intentos, bloquear, config.loginBloqueoMin],
        );
        await auditar(db, req, {
          tipo: bloquear ? 'BLOQUEO_CUENTA_FUERZA_BRUTA' : 'LOGIN_FALLIDO',
          usuario: u,
          detalles: { email, intento: intentos, motivo: u.activo ? 'clave_incorrecta' : 'cuenta_inactiva' },
        });
        if (bloquear) {
          throw new HttpError(423, 'CUENTA_BLOQUEADA',
            `Se superó el límite de ${config.loginMaxIntentos} intentos. Cuenta bloqueada por ${config.loginBloqueoMin} minutos.`);
        }
      } else {
        await auditar(db, req, { tipo: 'LOGIN_FALLIDO', usuario: { email }, detalles: { email, motivo: 'cuenta_inexistente' } });
      }
      // Mensaje genérico: no revela si el correo existe
      throw new HttpError(401, 'CREDENCIALES_INVALIDAS', 'Correo o contraseña incorrectos');
    }

    await db.query(
      'update usuarios set intentos_fallidos = 0, bloqueado_hasta = null, ultimo_acceso = now() where id = $1',
      [u.id],
    );
    const perfil = (await db.query(SQL_PERFIL, [u.id])).rows[0];
    await auditar(db, req, {
      tipo: 'LOGIN_EXITOSO', usuario: perfil,
      detalles: { credencial_temporal: perfil.debe_cambiar_clave },
    });
    res.json({ token: firmarToken(config, perfil), usuario: perfilPublico(perfil) });
  });

  const auth = autenticar({ db, config });

  r.get('/me', auth, (req, res) => res.json(perfilPublico(req.usuario)));

  r.post('/cambiar-clave', auth, async (req, res) => {
    const { clave_actual, clave_nueva } = validar(cambioSchema, req.body);
    const { rows } = await db.query('select password_hash from usuarios where id = $1', [req.usuario.id]);
    if (!(await bcrypt.compare(clave_actual, rows[0].password_hash))) {
      await auditar(db, req, { tipo: 'CAMBIO_CLAVE_FALLIDO', detalles: { motivo: 'clave_actual_incorrecta' } });
      throw new HttpError(400, 'CLAVE_ACTUAL_INCORRECTA', 'La contraseña actual no es correcta');
    }
    const errores = incumplimientosClave(clave_nueva, { email: req.usuario.email });
    if (clave_nueva === clave_actual) errores.push('Debe ser distinta de la contraseña actual');
    if (errores.length) {
      throw new HttpError(400, 'CLAVE_DEBIL', 'La nueva contraseña no cumple la política',
        { detalles: errores.map((mensaje) => ({ campo: 'clave_nueva', mensaje })) });
    }
    const hash = await bcrypt.hash(clave_nueva, config.bcryptCosto);
    const actualizado = await db.tx(async (q) => {
      await q.query(
        `update usuarios set password_hash = $2, debe_cambiar_clave = false,
                token_version = token_version + 1, clave_actualizada_en = now()
          where id = $1`,
        [req.usuario.id, hash],
      );
      await auditar(q, req, {
        tipo: 'CAMBIO_CLAVE',
        detalles: { era_temporal: req.usuario.debe_cambiar_clave },
      });
      return (await q.query(SQL_PERFIL, [req.usuario.id])).rows[0];
    });
    res.json({ token: firmarToken(config, actualizado), usuario: perfilPublico(actualizado) });
  });

  r.post('/logout', auth, async (req, res) => {
    await auditar(db, req, { tipo: 'LOGOUT' });
    res.status(204).end();
  });

  return r;
}
