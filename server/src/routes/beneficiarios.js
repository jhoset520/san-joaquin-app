import { Router } from 'express';
import { z } from 'zod';
import { HttpError, tienePermiso, validar, zId } from '../lib/http.js';
import { auditar } from '../lib/auditoria.js';
import { normalizarIpe, normalizarRut, validarIpe, validarRut } from '../lib/rut.js';
import { extraerRunCedula } from '../lib/cedula.js';
import { calcularEdad, esFechaValida } from '../lib/fechas.js';
import { requierePermiso } from '../middleware/auth.js';

const zTexto = (min, max) => z.string().trim().min(min).max(max);
const zNombre = zTexto(2, 80).regex(/^[A-Za-zÁÉÍÓÚáéíóúÑñÜü' -]+$/, 'Sólo letras y espacios');

const COLUMNAS = `
  b.id, b.tipo_identificacion, b.rut_menor, b.nombres_menor, b.apellidos_menor,
  b.fecha_nacimiento, b.sexo, b.territorio_id, t.nombre as territorio_nombre,
  b.jjvv_id, j.nombre as jjvv_nombre, b.rut_tutor, b.nombre_tutor, b.tutor_sin_run,
  b.estado_entrega, b.estado_registro, b.justificacion_duplicado, b.fecha_registro,
  b.registrado_por, b.tutor_escaneado_qr, b.retiro_subsidiario, b.observacion_retiro,
  b.metodo_entrega, b.rut_retira, b.fecha_entrega, b.entregado_por,
  b.revision_resultado, b.revision_comentario, b.revisado_por, b.fecha_revision,
  date_part('year', age(current_date, b.fecha_nacimiento))::int as edad`;

const FROM = `from beneficiarios b
  left join jjvv j on j.id = b.jjvv_id
  left join territorios t on t.id = b.territorio_id`;

/** Un representante sólo accede a beneficiarios de su JJVV. */
function alcanceJjvv(usuario) {
  if (tienePermiso(usuario, 'beneficiarios:ver_todos')) return null;
  if (tienePermiso(usuario, 'beneficiarios:ver_territorio') && usuario.jjvv_id) return usuario.jjvv_id;
  throw new HttpError(403, 'SIN_PERMISO', 'Su perfil no tiene acceso a beneficiarios');
}

async function cargarConAlcance(q, usuario, id, { bloquear = false } = {}) {
  const jjvv = alcanceJjvv(usuario);
  const { rows } = await q.query(
    `select b.* from beneficiarios b where b.id = $1 and ($2::int is null or b.jjvv_id = $2)
     ${bloquear ? 'for update' : ''}`,
    [id, jjvv],
  );
  // 404 también fuera de alcance: no revela registros de otras JJVV
  if (!rows[0]) throw new HttpError(404, 'NO_ENCONTRADO', 'Beneficiario no encontrado');
  return rows[0];
}

export function rutasBeneficiarios({ db, config }) {
  const r = Router();

  const listaSchema = z.object({
    q: z.string().trim().max(80).optional(),
    estado_registro: z.enum(['REGULAR', 'OBSERVADO']).optional(),
    estado_entrega: z.enum(['Pendiente', 'Entregado', 'Anulado']).optional(),
    territorio_id: zId.optional(),
    pendientes_revision: z.enum(['true', 'false']).optional(),
    limit: z.coerce.number().int().min(1).max(500).default(100),
    offset: z.coerce.number().int().min(0).default(0),
  });

  r.get('/', async (req, res) => {
    const f = validar(listaSchema, req.query);
    const jjvv = alcanceJjvv(req.usuario);
    const patron = f.q ? `%${f.q.replace(/[\\%_]/g, '\\$&')}%` : null;
    const { rows } = await db.query(
      `select ${COLUMNAS}, count(*) over() as total ${FROM}
        where ($1::int is null or b.jjvv_id = $1)
          and ($2::text is null or b.estado_registro = $2)
          and ($3::text is null or b.estado_entrega = $3)
          and ($4::int is null or b.territorio_id = $4)
          and ($5::text is null or b.rut_menor ilike $5 or b.nombres_menor ilike $5 or b.apellidos_menor ilike $5)
          and ($6::boolean is not true or (b.estado_registro = 'OBSERVADO' and b.revision_resultado is null))
        order by b.id desc limit $7 offset $8`,
      [jjvv, f.estado_registro ?? null, f.estado_entrega ?? null, f.territorio_id ?? null,
        patron, f.pendientes_revision === 'true', f.limit, f.offset],
    );
    res.json({ total: rows[0]?.total ?? 0, datos: rows.map(({ total: _t, ...b }) => b) });
  });

  // Resumen del propio alcance (tarjetas del representante JJVV)
  r.get('/resumen', async (req, res) => {
    const jjvv = alcanceJjvv(req.usuario);
    const { rows } = await db.query(
      `select count(*) filter (where estado_entrega <> 'Anulado') as inscritos,
              count(*) filter (where estado_entrega = 'Entregado') as entregados,
              count(*) filter (where estado_entrega = 'Pendiente') as pendientes,
              count(*) filter (where estado_registro = 'OBSERVADO') as observados
         from beneficiarios where ($1::int is null or jjvv_id = $1)`,
      [jjvv],
    );
    res.json(rows[0]);
  });

  const registroSchema = z.object({
    tipo_identificacion: z.enum(['RUT', 'IPE']),
    identificador: zTexto(3, 20),
    nombres_menor: zNombre,
    apellidos_menor: zNombre,
    fecha_nacimiento: z.string().refine(esFechaValida, 'Fecha inválida (AAAA-MM-DD)'),
    sexo: z.enum(['Masculino', 'Femenino']),
    rut_tutor: z.string().trim().max(15).optional().nullable(),
    nombre_tutor: z.string().trim().max(120).regex(/^[A-Za-zÁÉÍÓÚáéíóúÑñÜü' -]*$/, 'Sólo letras y espacios').optional().nullable(),
    tutor_sin_run: z.boolean().default(false),
    jjvv_id: zId.optional(),
    justificacion_duplicado: z.string().trim().max(1000).optional(),
  });

  r.post('/', requierePermiso('beneficiarios:registrar'), async (req, res) => {
    const d = validar(registroSchema, req.body);

    // 1. Identificación dual RUT / IPE
    let identificador;
    if (d.tipo_identificacion === 'RUT') {
      if (!validarRut(d.identificador)) {
        throw new HttpError(400, 'RUT_INVALIDO', 'El RUT del menor no es válido (Módulo 11)');
      }
      identificador = normalizarRut(d.identificador);
    } else {
      if (!validarIpe(d.identificador)) {
        throw new HttpError(400, 'IPE_INVALIDO', 'El IPE debe tener entre 5 y 20 caracteres alfanuméricos');
      }
      identificador = normalizarIpe(d.identificador);
    }

    let rutTutor = null;
    if (d.rut_tutor) {
      if (!validarRut(d.rut_tutor)) throw new HttpError(400, 'RUT_TUTOR_INVALIDO', 'El RUT del tutor no es válido (Módulo 11)');
      rutTutor = normalizarRut(d.rut_tutor);
    }

    // 2. Rango etario del beneficio (tramos 0-3, 4-7, 8-10)
    const edad = calcularEdad(d.fecha_nacimiento);
    if (edad < 0 || new Date(`${d.fecha_nacimiento}T00:00:00`) > new Date()) {
      throw new HttpError(400, 'FECHA_FUTURA', 'La fecha de nacimiento no puede ser futura');
    }
    if (edad > config.edadMaxima) {
      throw new HttpError(400, 'FUERA_DE_RANGO',
        `El menor tiene ${edad} años y excede el rango del beneficio (0 a ${config.edadMaxima} años)`);
    }

    // 3. JJVV: la del representante; el personal municipal puede elegirla
    let jjvvId = req.usuario.jjvv_id;
    if (tienePermiso(req.usuario, 'beneficiarios:ver_todos') && d.jjvv_id) jjvvId = d.jjvv_id;
    if (!jjvvId) throw new HttpError(400, 'JJVV_REQUERIDA', 'Debe indicar la Junta de Vecinos');
    const { rows: jj } = await db.query('select id, territorio_id, nombre from jjvv where id = $1 and activa', [jjvvId]);
    if (!jj[0]) throw new HttpError(400, 'JJVV_INEXISTENTE', 'La Junta de Vecinos no existe');

    const resultado = await db.tx(async (q) => {
      // 4. Gestión de duplicidad social (bloquea la fila lógica con un lock por identificador)
      await q.query('select pg_advisory_xact_lock(hashtext($1))', [identificador]);
      const { rows: previos } = await q.query(
        `select b.id, b.jjvv_id, j.nombre as jjvv_nombre, b.territorio_id, t.nombre as territorio_nombre,
                b.fecha_registro, b.estado_entrega
           from beneficiarios b
           left join jjvv j on j.id = b.jjvv_id
           left join territorios t on t.id = b.territorio_id
          where upper(b.rut_menor) = $1 and b.estado_entrega <> 'Anulado'`,
        [identificador],
      );

      let estado = 'REGULAR';
      let justificacion = null;
      if (previos.length) {
        if (previos.some((p) => p.jjvv_id === jjvvId)) {
          throw new HttpError(409, 'DUPLICADO_MISMA_NOMINA',
            'El menor ya está inscrito en la nómina de esta misma Junta de Vecinos');
        }
        const coincidencias = previos.map((p) => ({
          territorio: p.territorio_nombre, jjvv: p.jjvv_nombre,
          fecha_registro: p.fecha_registro, estado_entrega: p.estado_entrega,
        }));
        if (!d.justificacion_duplicado || d.justificacion_duplicado.length < 20) {
          // Se cierra la transacción sin insertar; se audita y responde después
          return { duplicado: { coincidencias, ids: previos.map((p) => p.id) } };
        }
        estado = 'OBSERVADO';
        justificacion = d.justificacion_duplicado;
      }

      const { rows } = await q.query(
        `insert into beneficiarios
           (tipo_identificacion, rut_menor, nombres_menor, apellidos_menor, fecha_nacimiento, sexo,
            territorio_id, jjvv_id, rut_tutor, nombre_tutor, tutor_sin_run, estado_entrega,
            estado_registro, justificacion_duplicado, registrado_por, fecha_registro,
            tutor_escaneado_qr, retiro_subsidiario)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'Pendiente', $12, $13, $14, now(), false, false)
         returning id`,
        [d.tipo_identificacion, identificador, d.nombres_menor, d.apellidos_menor, d.fecha_nacimiento,
          d.sexo, jj[0].territorio_id, jjvvId, rutTutor, d.nombre_tutor || null, d.tutor_sin_run,
          estado, justificacion, req.usuario.email],
      );
      const id = rows[0].id;
      await auditar(q, req, {
        tipo: estado === 'OBSERVADO' ? 'REGISTRO_DUPLICADO_JUSTIFICADO' : 'REGISTRO_BENEFICIARIO',
        beneficiarioId: id,
        identificador,
        detalles: {
          tipo_doc: d.tipo_identificacion, jjvv_id: jjvvId, territorio_id: jj[0].territorio_id,
          ...(estado === 'OBSERVADO' && { motivo: justificacion, coincidencias_previas: previos.map((p) => p.id) }),
        },
      });
      return { id, estado };
    });

    if (resultado.duplicado) {
      await auditar(db, req, {
        tipo: 'DUPLICADO_DETECTADO', identificador,
        detalles: { coincidencias: resultado.duplicado.ids, jjvv_id: jjvvId },
      });
      throw new HttpError(409, 'DUPLICADO',
        'El menor ya figura inscrito en otra nómina de la comuna. Ingrese una justificación social (mínimo 20 caracteres) para registrarlo como OBSERVADO.',
        { coincidencias: resultado.duplicado.coincidencias });
    }

    const { rows } = await db.query(`select ${COLUMNAS} ${FROM} where b.id = $1`, [resultado.id]);
    res.status(201).json(rows[0]);
  });

  const entregaSchema = z.discriminatedUnion('metodo', [
    z.object({ metodo: z.literal('QR'), codigo_leido: zTexto(5, 2000) }),
    z.object({
      metodo: z.literal('MANUAL'),
      rut_verificado: zTexto(3, 15),
      observacion: zTexto(10, 500),
    }),
    z.object({ metodo: z.literal('SUBSIDIARIO'), observacion: zTexto(20, 1000) }),
  ]);

  r.post('/:id/entrega', requierePermiso('entregas:registrar'), async (req, res) => {
    const id = validar(z.object({ id: zId }), req.params).id;
    const d = validar(entregaSchema, req.body);

    await db.tx(async (q) => {
      const b = await cargarConAlcance(q, req.usuario, id, { bloquear: true });
      if (b.estado_entrega !== 'Pendiente') {
        throw new HttpError(409, 'NO_PENDIENTE', `El beneficio ya está en estado ${b.estado_entrega}`);
      }

      let rutRetira = null;
      let observacion;
      let tipoAuditoria;
      if (d.metodo === 'QR' || d.metodo === 'MANUAL') {
        rutRetira = d.metodo === 'QR' ? extraerRunCedula(d.codigo_leido) : normalizarRut(d.rut_verificado);
        if (!rutRetira || !validarRut(rutRetira)) {
          throw new HttpError(422, 'RUN_ILEGIBLE', d.metodo === 'QR'
            ? 'No se pudo leer un RUN válido desde la cédula. Reintente o use la validación manual.'
            : 'El RUN ingresado no es válido (Módulo 11)');
        }
        if (b.rut_tutor && normalizarRut(b.rut_tutor) !== rutRetira) {
          throw new HttpError(422, 'RUN_NO_COINCIDE',
            `El RUN de la cédula (${rutRetira}) no coincide con el tutor registrado. Si retira otra persona, registre un retiro subsidiario con observación.`);
        }
        observacion = d.metodo === 'QR'
          ? `Cédula escaneada (QR/PDF417): RUN ${rutRetira}`
          : `Validación manual de cédula RUN ${rutRetira}: ${d.observacion}`;
        tipoAuditoria = d.metodo === 'QR' ? 'ENTREGA_VALIDADA_QR' : 'ENTREGA_VALIDACION_MANUAL';
      } else {
        observacion = d.observacion;
        tipoAuditoria = 'RETIRO_SUBSIDIARIO_JJVV';
      }

      await q.query(
        `update beneficiarios
            set estado_entrega = 'Entregado', tutor_escaneado_qr = $2, retiro_subsidiario = $3,
                observacion_retiro = $4, metodo_entrega = $5, rut_retira = $6,
                fecha_entrega = now(), entregado_por = $7
          where id = $1`,
        [id, d.metodo === 'QR', d.metodo === 'SUBSIDIARIO', observacion, d.metodo, rutRetira, req.usuario.email],
      );
      await auditar(q, req, {
        tipo: tipoAuditoria, beneficiarioId: id, identificador: b.rut_menor,
        detalles: {
          metodo: d.metodo, rut_retira: rutRetira, observacion,
          ...(d.metodo === 'SUBSIDIARIO' && { custodio_jjvv: req.usuario.nombre }),
        },
      });
    });

    const { rows } = await db.query(`select ${COLUMNAS} ${FROM} where b.id = $1`, [id]);
    res.json(rows[0]);
  });

  r.post('/:id/revertir-entrega', requierePermiso('entregas:revertir'), async (req, res) => {
    const id = validar(z.object({ id: zId }), req.params).id;
    const { motivo } = validar(z.object({ motivo: zTexto(10, 500) }), req.body);
    await db.tx(async (q) => {
      const b = await cargarConAlcance(q, req.usuario, id, { bloquear: true });
      if (b.estado_entrega !== 'Entregado') {
        throw new HttpError(409, 'NO_ENTREGADO', 'Sólo se puede revertir una entrega registrada');
      }
      await q.query(
        `update beneficiarios
            set estado_entrega = 'Pendiente', tutor_escaneado_qr = false, retiro_subsidiario = false,
                observacion_retiro = null, metodo_entrega = null, rut_retira = null,
                fecha_entrega = null, entregado_por = null
          where id = $1`,
        [id],
      );
      // La entrega original queda intacta en la bitácora
      await auditar(q, req, {
        tipo: 'REVERSION_ENTREGA', beneficiarioId: id, identificador: b.rut_menor,
        detalles: {
          motivo, entrega_revertida: {
            metodo: b.metodo_entrega, rut_retira: b.rut_retira,
            fecha_entrega: b.fecha_entrega, entregado_por: b.entregado_por,
          },
        },
      });
    });
    const { rows } = await db.query(`select ${COLUMNAS} ${FROM} where b.id = $1`, [id]);
    res.json(rows[0]);
  });

  // Bandeja de duplicados OBSERVADOS: resolución del supervisor
  r.post('/:id/revision', requierePermiso('beneficiarios:revisar'), async (req, res) => {
    const id = validar(z.object({ id: zId }), req.params).id;
    const d = validar(z.object({
      resultado: z.enum(['VALIDADO', 'RECHAZADO']),
      comentario: zTexto(10, 500),
    }), req.body);
    await db.tx(async (q) => {
      const b = await cargarConAlcance(q, req.usuario, id, { bloquear: true });
      if (b.estado_registro !== 'OBSERVADO' || b.revision_resultado) {
        throw new HttpError(409, 'SIN_REVISION_PENDIENTE', 'El registro no tiene una revisión pendiente');
      }
      if (d.resultado === 'RECHAZADO' && b.estado_entrega === 'Entregado') {
        throw new HttpError(409, 'YA_ENTREGADO', 'No se puede rechazar un beneficio ya entregado; revierta primero la entrega');
      }
      await q.query(
        `update beneficiarios
            set revision_resultado = $2, revision_comentario = $3, revisado_por = $4, fecha_revision = now(),
                estado_entrega = case when $2 = 'RECHAZADO' then 'Anulado' else estado_entrega end
          where id = $1`,
        [id, d.resultado, d.comentario, req.usuario.email],
      );
      await auditar(q, req, {
        tipo: d.resultado === 'VALIDADO' ? 'OBSERVADO_VALIDADO' : 'OBSERVADO_RECHAZADO',
        beneficiarioId: id, identificador: b.rut_menor,
        detalles: { comentario: d.comentario, justificacion_original: b.justificacion_duplicado },
      });
    });
    const { rows } = await db.query(`select ${COLUMNAS} ${FROM} where b.id = $1`, [id]);
    res.json(rows[0]);
  });

  return r;
}
