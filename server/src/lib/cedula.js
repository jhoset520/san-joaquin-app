import { normalizarRut, validarRut } from './rut.js';

/**
 * Extrae el RUN desde el texto leído por la cámara en la cédula chilena.
 *
 *  - Cédula nueva (QR): URL del Registro Civil con el parámetro RUN,
 *    p. ej. https://portal.sidiv.registrocivil.cl/docstatus?RUN=12345678-5&type=CEDULA&serial=...
 *  - Cédula antigua (PDF417): los primeros 9 caracteres son el RUN con
 *    dígito verificador, sin guion (relleno con espacios a la derecha).
 *
 * Devuelve el RUN normalizado ("12345678-5") o null si no es válido.
 */
export function extraerRunCedula(texto) {
  if (!texto || typeof texto !== 'string') return null;
  const contenido = texto.trim();

  const porParametro = contenido.match(/RUN=([0-9.]{6,11}-?[0-9kK])/i);
  if (porParametro) {
    const run = normalizarRut(porParametro[1]);
    return validarRut(run) ? run : null;
  }

  // PDF417: RUN (cuerpo + DV) al inicio del código
  const inicio = contenido.slice(0, 9).replace(/\s+$/, '');
  if (/^\d{6,8}[0-9kK]$/.test(inicio)) {
    const run = normalizarRut(inicio);
    if (validarRut(run)) return run;
  }

  // Algunos lectores entregan solo el cuerpo; se descarta para no
  // aceptar lecturas ambiguas.
  return null;
}

