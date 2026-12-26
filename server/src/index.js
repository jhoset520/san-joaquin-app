import { cargarConfig } from './config.js';
import { crearDb } from './db.js';
import { createApp } from './app.js';

const config = cargarConfig();
const db = crearDb(config.databaseUrl);
const app = createApp({ db, config });

const server = app.listen(config.port, () => {
  console.log(`API San Joaquín escuchando en puerto ${config.port} (${config.entorno})`);
});

function cerrar(senal) {
  console.log(`${senal} recibido, cerrando...`);
  server.close(() => db.end().finally(() => process.exit(0)));
}
process.on('SIGTERM', () => cerrar('SIGTERM'));
process.on('SIGINT', () => cerrar('SIGINT'));
