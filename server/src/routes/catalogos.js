import { Router } from 'express';
import { z } from 'zod';
import { validar, zId } from '../lib/http.js';
import { auditar } from '../lib/auditoria.js';
import { requierePermiso } from '../middleware/auth.js';

export function rutasCatalogos({ db }) {
  const r = Router();

  r.get('/territorios', async (_req, res) => {
    const { rows } = await db.query('select id, nombre from territorios order by id');
    res.json(rows);
  });

  r.get('/jjvv', async (req, res) => {
    const f = validar(z.object({ territorio_id: zId.optional() }), req.query);
    const { rows } = await db.query(
      `select j.id, j.nombre, j.territorio_id, t.nombre as territorio_nombre
         from jjvv j join territorios t on t.id = j.territorio_id
        where j.activa and ($1::int is null or j.territorio_id = $1)
        order by j.territorio_id, j.nombre`,
      [f.territorio_id ?? null],
    );
    res.json(rows);
  });

  return r;
}

export function rutasCompras({ db }) {
  const r = Router();
  r.use(requierePermiso('compras:gestionar'));

  r.get('/', async (req, res) => {
    const f = validar(z.object({ anio: z.coerce.number().int().min(2020).max(2100).optional() }), req.query);
    const { rows } = await db.query(
      `select id, anio, tramo_edad, cantidad, orden_compra, proveedor, registrado_por, fecha_registro
         from compras_juguetes where ($1::int is null or anio = $1) order by fecha_registro desc`,
      [f.anio ?? null],
    );
    res.json(rows);
  });

  r.post('/', async (req, res) => {
    const d = validar(z.object({
      anio: z.coerce.number().int().min(2020).max(2100),
      tramo_edad: z.enum(['0-3', '4-7', '8-10']),
      cantidad: z.coerce.number().int().min(1).max(100000),
      orden_compra: z.string().trim().max(60).optional(),
      proveedor: z.string().trim().max(120).optional(),
    }), req.body);
    const fila = await db.tx(async (q) => {
      const { rows } = await q.query(
        `insert into compras_juguetes (anio, tramo_edad, cantidad, orden_compra, proveedor, registrado_por)
         values ($1, $2, $3, $4, $5, $6) returning *`,
        [d.anio, d.tramo_edad, d.cantidad, d.orden_compra || null, d.proveedor || null, req.usuario.email],
      );
      await auditar(q, req, { tipo: 'COMPRA_REGISTRADA', detalles: d });
      return rows[0];
    });
    res.status(201).json(fila);
  });

  return r;
}
