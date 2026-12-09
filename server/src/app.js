import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { HttpError } from './lib/http.js';
import { autenticar, exigirClaveVigente } from './middleware/auth.js';
import { rutasAuth } from './routes/auth.js';
import { rutasRoles, rutasUsuarios } from './routes/usuarios.js';
import { rutasBeneficiarios } from './routes/beneficiarios.js';
import { rutasDashboard } from './routes/dashboard.js';
import { rutasAuditoria, rutasReportes } from './routes/auditoria.js';
import { rutasCatalogos, rutasCompras } from './routes/catalogos.js';

export const VERSION = '1.0.0';

export function createApp({ db, config, logger = console }) {
  const app = express();
  const deps = { db, config };

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Vercel está detrás de un proxy: IP real para rate limit y auditoría
  app.use(helmet());
  app.use(cors({
    origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes(origin)),
    methods: ['GET', 'POST', 'PATCH'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: ['Content-Disposition'],
    maxAge: 600,
  }));
  app.use(express.json({ limit: '50kb' }));
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', async (_req, res) => {
    let estadoDb = 'ok';
    try {
      await db.query('select 1');
    } catch (err) {
      estadoDb = 'error';
      // Sólo código y mensaje del driver (nunca la cadena de conexión).
      console.error('[health] fallo BD:', err.code || '', err.message);
    }
    res.status(estadoDb === 'ok' ? 200 : 503).json({
      estado: estadoDb === 'ok' ? 'ok' : 'degradado',
      db: estadoDb,
      version: VERSION,
      entorno: config.entorno,
      hora_servidor: new Date().toISOString(),
    });
  });

  app.use('/api/auth', rutasAuth(deps));

  // Todo lo demás exige sesión válida y clave definitiva
  const protegidas = express.Router();
  protegidas.use(autenticar(deps), exigirClaveVigente);
  protegidas.use('/usuarios', rutasUsuarios(deps));
  protegidas.use('/roles', rutasRoles(deps));
  protegidas.use('/beneficiarios', rutasBeneficiarios(deps));
  protegidas.use('/dashboard', rutasDashboard(deps));
  protegidas.use('/auditoria', rutasAuditoria(deps));
  protegidas.use('/reportes', rutasReportes(deps));
  protegidas.use('/compras', rutasCompras(deps));
  protegidas.use('/', rutasCatalogos(deps));
  app.use('/api', protegidas);

  app.use((_req, _res, next) => next(new HttpError(404, 'NO_ENCONTRADO', 'Recurso no encontrado')));

  app.use((err, req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ codigo: err.codigo, mensaje: err.message, ...err.extra });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ codigo: 'JSON_INVALIDO', mensaje: 'El cuerpo de la solicitud no es JSON válido' });
    }
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ codigo: 'DEMASIADO_GRANDE', mensaje: 'La solicitud excede el tamaño permitido' });
    }
    if (err.code === '23505') {
      return res.status(409).json({ codigo: 'YA_EXISTE', mensaje: 'El registro ya existe' });
    }
    // Nunca se expone el detalle interno (stack, SQL) al cliente
    logger.error(`[error] ${req.method} ${req.originalUrl}`, err);
    return res.status(500).json({ codigo: 'ERROR_INTERNO', mensaje: 'Error interno del servidor' });
  });

  return app;
}
