// Función serverless de Vercel: expone la API REST de server/ en el mismo
// dominio que el frontend (https://<proyecto>.vercel.app/api/...).
// vercel.json redirige toda ruta /api/* a esta función; Express recibe la URL
// original y la enruta igual que en local.
import { cargarConfig } from '../server/src/config.js';
import { crearDb } from '../server/src/db.js';
import { createApp } from '../server/src/app.js';

let app;
let errorInicio;
try {
  const config = cargarConfig();
  // Pocas conexiones por instancia: Vercel puede levantar varias instancias en
  // paralelo y el pooler de Supabase reparte las conexiones reales.
  const db = crearDb(config.databaseUrl, { max: Number(process.env.PG_POOL_MAX || 3) });
  app = createApp({ db, config });
} catch (err) {
  // Configuración incompleta (p. ej. faltan variables de entorno en Vercel):
  // se responde un error explícito en vez de un fallo genérico de la función.
  errorInicio = err;
  console.error('[api] configuración inválida:', err.message);
}

export default function handler(req, res) {
  if (errorInicio) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({
      codigo: 'CONFIGURACION_INCOMPLETA',
      mensaje: `La API no está configurada en el servidor: ${errorInicio.message}. Revise las variables de entorno en Vercel.`,
    }));
    return;
  }
  return app(req, res);
}
