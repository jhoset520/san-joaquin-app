import { Router } from 'express';
import { z } from 'zod';
import { validar, zId } from '../lib/http.js';
import { auditar } from '../lib/auditoria.js';
import { aCsv } from '../lib/csv.js';
import { requierePermiso } from '../middleware/auth.js';

const zFecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato AAAA-MM-DD');

const filtrosSchema = z.object({
  desde: zFecha.optional(),
  hasta: zFecha.optional(),
  tipo: z.string().trim().max(60).optional(),
  usuario: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

// Fechas interpretadas en hora de Chile continental
const WHERE = `
  where ($1::date is null or fecha_evento >= ($1::date::timestamp at time zone 'America/Santiago'))
    and ($2::date is null or fecha_evento <  (($2::date + 1)::timestamp at time zone 'America/Santiago'))
    and ($3::text is null or tipo_accion = $3)
    and ($4::text is null or usuario_id ilike $4)`;

function params(f) {
  return [f.desde ?? null, f.hasta ?? null, f.tipo ?? null,
    f.usuario ? `%${f.usuario.replace(/[\\%_]/g, '\\$&')}%` : null];
}

export function rutasAuditoria({ db }) {
  const r = Router();
  r.use(requierePermiso('auditoria:ver'));

  r.get('/', async (req, res) => {
    const f = validar(filtrosSchema, req.query);
    const { rows } = await db.query(
      `select id, fecha_evento, usuario_id, rol_usuario, tipo_accion, beneficiario_id,
              identificador_menor, detalles_operacion, ip, hash, count(*) over() as total
         from bitacora_auditoria ${WHERE}
        order by id desc limit $5 offset $6`,
      [...params(f), f.limit, f.offset],
    );
    res.json({ total: rows[0]?.total ?? 0, datos: rows.map(({ total: _t, ...e }) => e) });
  });

  r.get('/tipos', async (_req, res) => {
    const { rows } = await db.query('select distinct tipo_accion from bitacora_auditoria order by 1');
    res.json(rows.map((x) => x.tipo_accion));
  });

  // Recalcula la cadena de hash y reporta cualquier registro alterado
  r.get('/verificar', async (req, res) => {
    const { rows } = await db.query(
      `select id,
              hash = bitacora_calcular_hash(hash_previo, id, tipo_accion, usuario_id, beneficiario_id,
                                            detalles_operacion, fecha_evento) as hash_ok,
              hash_previo is not distinct from lag(hash) over (order by id) as enlace_ok
         from bitacora_auditoria where hash is not null order by id`,
    );
    const rotos = rows.filter((x) => !x.hash_ok || !x.enlace_ok).map((x) => x.id);
    await auditar(db, req, { tipo: 'VERIFICACION_BITACORA', detalles: { eventos: rows.length, alterados: rotos.length } });
    res.json({ integra: rotos.length === 0, eventos_verificados: rows.length, eventos_alterados: rotos });
  });

  return r;
}

export function rutasReportes({ db }) {
  const r = Router();
  r.use(requierePermiso('reportes:exportar'));

  function enviarCsv(res, nombre, csv) {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
    res.send(csv);
  }

  // Reporte de fiscalización para la Contraloría General de la República
  r.get('/contraloria.csv', async (req, res) => {
    const f = validar(filtrosSchema.omit({ limit: true, offset: true }), req.query);
    const { rows } = await db.query(
      `select id, fecha_evento, usuario_id, rol_usuario, tipo_accion, beneficiario_id,
              identificador_menor, detalles_operacion, ip, hash_previo, hash
         from bitacora_auditoria ${WHERE} order by id`,
      params(f),
    );
    await auditar(db, req, { tipo: 'EXPORTACION_REPORTE', detalles: { reporte: 'contraloria', filtros: f, filas: rows.length } });
    enviarCsv(res, `Auditoria_Contraloria_${new Date().toISOString().slice(0, 10)}.csv`, aCsv([
      { titulo: 'ID Evento', campo: 'id' },
      { titulo: 'Fecha y hora (UTC)', valor: (e) => new Date(e.fecha_evento).toISOString() },
      { titulo: 'Fecha y hora (Chile)', valor: (e) => new Date(e.fecha_evento).toLocaleString('es-CL', { timeZone: 'America/Santiago' }) },
      { titulo: 'Usuario responsable', campo: 'usuario_id' },
      { titulo: 'Rol', campo: 'rol_usuario' },
      { titulo: 'Tipo de acción', campo: 'tipo_accion' },
      { titulo: 'ID Beneficiario', campo: 'beneficiario_id' },
      { titulo: 'Identificador menor', campo: 'identificador_menor' },
      { titulo: 'Detalle', campo: 'detalles_operacion' },
      { titulo: 'IP', campo: 'ip' },
      { titulo: 'Hash previo', campo: 'hash_previo' },
      { titulo: 'Hash SHA-256', campo: 'hash' },
    ], rows));
  });

  // Nómina para Mercado Público / análisis histórico
  r.get('/nomina.csv', async (req, res) => {
    const f = validar(z.object({
      anio: z.coerce.number().int().min(2020).max(2100).optional(),
      territorio_id: zId.optional(),
    }), req.query);
    const { rows } = await db.query(
      `select b.id, b.tipo_identificacion, b.rut_menor, b.nombres_menor, b.apellidos_menor,
              b.fecha_nacimiento, tramo_edad(b.fecha_nacimiento, b.fecha_registro::date) as tramo,
              b.sexo, t.nombre as territorio, j.nombre as jjvv, b.fecha_registro, b.estado_registro,
              b.justificacion_duplicado, b.revision_resultado, b.estado_entrega, b.metodo_entrega,
              b.fecha_entrega, b.retiro_subsidiario
         from beneficiarios b
         left join territorios t on t.id = b.territorio_id
         left join jjvv j on j.id = b.jjvv_id
        where ($1::int is null or extract(year from b.fecha_registro) = $1)
          and ($2::int is null or b.territorio_id = $2)
        order by b.territorio_id, b.id`,
      [f.anio ?? null, f.territorio_id ?? null],
    );
    await auditar(db, req, { tipo: 'EXPORTACION_REPORTE', detalles: { reporte: 'nomina', filtros: f, filas: rows.length } });
    const fecha = (v) => (v ? new Date(v).toLocaleString('es-CL', { timeZone: 'America/Santiago' }) : '');
    enviarCsv(res, `Nomina_San_Joaquin_${new Date().toISOString().slice(0, 10)}.csv`, aCsv([
      { titulo: 'ID', campo: 'id' },
      { titulo: 'Tipo doc', campo: 'tipo_identificacion' },
      { titulo: 'Identificador', campo: 'rut_menor' },
      { titulo: 'Nombres', campo: 'nombres_menor' },
      { titulo: 'Apellidos', campo: 'apellidos_menor' },
      { titulo: 'Fecha nacimiento', campo: 'fecha_nacimiento' },
      { titulo: 'Tramo', campo: 'tramo' },
      { titulo: 'Sexo', campo: 'sexo' },
      { titulo: 'Territorio', campo: 'territorio' },
      { titulo: 'JJVV', campo: 'jjvv' },
      { titulo: 'Fecha inscripción', valor: (b) => fecha(b.fecha_registro) },
      { titulo: 'Estado registro', campo: 'estado_registro' },
      { titulo: 'Justificación duplicado', campo: 'justificacion_duplicado' },
      { titulo: 'Revisión', campo: 'revision_resultado' },
      { titulo: 'Estado entrega', campo: 'estado_entrega' },
      { titulo: 'Método entrega', campo: 'metodo_entrega' },
      { titulo: 'Fecha entrega', valor: (b) => fecha(b.fecha_entrega) },
      { titulo: 'Retiro subsidiario', valor: (b) => (b.retiro_subsidiario ? 'SI' : 'NO') },
    ], rows));
  });

  return r;
}
