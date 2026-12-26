/**
 * Registra un evento en la bitácora inmutable. `q` puede ser el pool o el
 * cliente de una transacción: si la operación de negocio falla, el evento
 * se revierte junto con ella (no quedan eventos "fantasma").
 * La fecha/hora y el hash encadenado los fija el trigger de la BD.
 */
export async function auditar(q, req, {
  tipo, beneficiarioId = null, identificador = null, detalles = {}, usuario,
}) {
  const u = usuario ?? req.usuario;
  await q.query(
    `insert into bitacora_auditoria
       (usuario_id, rol_usuario, tipo_accion, beneficiario_id, identificador_menor, detalles_operacion, ip)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
    [
      u?.email ?? 'anonimo',
      u?.rol_codigo ?? null,
      tipo,
      beneficiarioId,
      identificador,
      JSON.stringify({ ...detalles, user_agent: req.get('user-agent')?.slice(0, 200) ?? null }),
      req.ip ?? null,
    ],
  );
}
