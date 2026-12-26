import { Router } from 'express';
import { z } from 'zod';
import { validar, zId } from '../lib/http.js';
import { proyectarDemanda } from '../lib/proyeccion.js';
import { TRAMOS } from '../lib/fechas.js';
import { requierePermiso } from '../middleware/auth.js';

// Edad al momento de la inscripción: el tramo no cambia con el tiempo y los
// informes históricos son reproducibles.
const BASE = `
  with base as (
    select b.territorio_id, b.sexo, b.estado_entrega, b.estado_registro,
           b.revision_resultado, b.retiro_subsidiario,
           tramo_edad(b.fecha_nacimiento, b.fecha_registro::date) as tramo
      from beneficiarios b
     where b.estado_entrega <> 'Anulado'
       and extract(year from b.fecha_registro) = $1
       and ($2::int is null or b.territorio_id = $2)
  )`;

export function rutasDashboard({ db, config }) {
  const r = Router();
  r.use(requierePermiso('dashboard:ver'));

  const filtros = z.object({
    anio: z.coerce.number().int().min(2020).max(2100).default(new Date().getFullYear()),
    territorio_id: zId.optional(),
  });

  r.get('/resumen', async (req, res) => {
    const f = validar(filtros, req.query);
    const p = [f.anio, f.territorio_id ?? null];
    const [kpis, tramos, territorios, compras] = await Promise.all([
      db.query(`${BASE}
        select count(*) as asignados,
               count(*) filter (where estado_entrega = 'Entregado') as entregados,
               count(*) filter (where estado_entrega = 'Pendiente') as pendientes,
               count(*) filter (where estado_registro = 'OBSERVADO') as observados,
               count(*) filter (where estado_registro = 'OBSERVADO' and revision_resultado is null) as observados_sin_revisar,
               count(*) filter (where retiro_subsidiario) as subsidiarios
          from base`, p),
      db.query(`${BASE}
        select tramo, count(*) as asignados,
               count(*) filter (where estado_entrega = 'Entregado') as entregados,
               count(*) filter (where estado_entrega = 'Pendiente') as pendientes,
               count(*) filter (where sexo = 'Masculino') as masculino,
               count(*) filter (where sexo = 'Femenino') as femenino
          from base group by tramo`, p),
      db.query(`${BASE}
        select t.id, t.nombre,
               count(base.territorio_id) as asignados,
               count(base.territorio_id) filter (where base.estado_entrega = 'Entregado') as entregados,
               count(base.territorio_id) filter (where base.estado_entrega = 'Pendiente') as pendientes,
               count(base.territorio_id) filter (where base.tramo = '0-3') as tramo_0_3,
               count(base.territorio_id) filter (where base.tramo = '4-7') as tramo_4_7,
               count(base.territorio_id) filter (where base.tramo = '8-10') as tramo_8_10,
               count(base.territorio_id) filter (where base.estado_registro = 'OBSERVADO') as observados
          from territorios t left join base on base.territorio_id = t.id
         where ($2::int is null or t.id = $2)
         group by t.id, t.nombre order by t.id`, p),
      db.query(
        'select tramo_edad as tramo, sum(cantidad) as comprados from compras_juguetes where anio = $1 group by tramo_edad',
        [f.anio],
      ),
    ]);

    const comprasPorTramo = Object.fromEntries(compras.rows.map((c) => [c.tramo, c.comprados]));
    const porTramo = [...TRAMOS, 'FUERA_RANGO'].map((tramo) => {
      const fila = tramos.rows.find((t) => t.tramo === tramo) ?? {};
      return {
        tramo,
        comprados: comprasPorTramo[tramo] ?? 0,
        asignados: fila.asignados ?? 0,
        entregados: fila.entregados ?? 0,
        pendientes: fila.pendientes ?? 0,
        masculino: fila.masculino ?? 0,
        femenino: fila.femenino ?? 0,
      };
    }).filter((t) => t.tramo !== 'FUERA_RANGO' || t.asignados > 0);

    const comprados = compras.rows.reduce((a, c) => a + c.comprados, 0);
    const k = kpis.rows[0];
    res.json({
      anio: f.anio,
      territorio_id: f.territorio_id ?? null,
      actualizado_en: new Date().toISOString(),
      kpis: {
        ...k,
        comprados,
        // El stock comprado es comunal: sólo se compara sin filtro de territorio
        disponibles: f.territorio_id ? null : comprados - k.asignados,
        avance: k.asignados ? Number((k.entregados / k.asignados).toFixed(4)) : 0,
      },
      por_tramo: porTramo,
      por_territorio: territorios.rows,
    });
  });

  r.get('/proyeccion', async (req, res) => {
    const f = validar(z.object({ territorio_id: zId.optional() }), req.query);
    const { rows } = await db.query(
      `select extract(year from b.fecha_registro)::int as anio,
              tramo_edad(b.fecha_nacimiento, b.fecha_registro::date) as tramo,
              count(*) as inscritos,
              count(*) filter (where b.estado_entrega = 'Entregado') as entregados
         from beneficiarios b
        where b.estado_entrega <> 'Anulado' and ($1::int is null or b.territorio_id = $1)
        group by 1, 2 order by 1, 2`,
      [f.territorio_id ?? null],
    );
    const historico = rows.filter((h) => TRAMOS.includes(h.tramo));
    res.json({
      metodo: 'Base último año × (1 + crecimiento interanual promedio, acotado ±50%) × (1 + margen de seguridad)',
      historico,
      proyeccion: proyectarDemanda(historico, { margen: config.margenProyeccion }),
    });
  });

  return r;
}
