import pg from 'pg';

// DATE -> "YYYY-MM-DD" (evita corrimientos por zona horaria)
pg.types.setTypeParser(1082, (v) => v);
// BIGINT (count) y NUMERIC (sum) -> number
pg.types.setTypeParser(20, (v) => Number.parseInt(v, 10));
pg.types.setTypeParser(1700, (v) => Number.parseFloat(v));

export function crearDb(databaseUrl, { max = 10 } = {}) {
  if (!databaseUrl) throw new Error('DATABASE_URL es obligatorio');
  const local = /localhost|127\.0\.0\.1/.test(databaseUrl);
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    ssl: local ? false : { rejectUnauthorized: false },
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  pool.on('error', (err) => console.error('[db] error en cliente inactivo', err.message));

  return {
    query: (text, params) => pool.query(text, params),
    /** Ejecuta fn dentro de una transacción (BEGIN/COMMIT/ROLLBACK). */
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const resultado = await fn({ query: (t, p) => client.query(t, p) });
        await client.query('COMMIT');
        return resultado;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    end: () => pool.end(),
  };
}
