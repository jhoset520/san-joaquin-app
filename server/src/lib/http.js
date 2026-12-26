import { z } from 'zod';

export class HttpError extends Error {
  constructor(status, codigo, mensaje, extra = {}) {
    super(mensaje);
    this.status = status;
    this.codigo = codigo;
    this.extra = extra;
  }
}

/** Valida con zod y lanza 400 con el detalle de cada campo. */
export function validar(schema, datos) {
  const r = schema.safeParse(datos ?? {});
  if (!r.success) {
    throw new HttpError(400, 'VALIDACION', 'Datos de entrada inválidos', {
      detalles: r.error.issues.map((i) => ({ campo: i.path.join('.'), mensaje: i.message })),
    });
  }
  return r.data;
}

export const zId = z.coerce.number().int().positive();

export function tienePermiso(usuario, permiso) {
  return Boolean(usuario?.permisos?.includes(permiso));
}

/** Un rol "territorial" sólo ve su JJVV y por eso exige jjvv_id. */
export function rolRequiereJjvv(permisos) {
  return permisos.includes('beneficiarios:ver_territorio') && !permisos.includes('beneficiarios:ver_todos');
}
