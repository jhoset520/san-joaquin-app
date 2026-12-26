// Utilidades de RUT/RUN chileno (algoritmo Módulo 11)

/** Deja solo dígitos y K, en mayúscula. */
export function limpiarRut(valor) {
  return String(valor ?? '').replace(/[^0-9kK]/g, '').toUpperCase();
}

/** Formato canónico de almacenamiento: "12345678-9" (sin puntos). */
export function normalizarRut(valor) {
  const limpio = limpiarRut(valor);
  if (limpio.length < 2) return limpio;
  return `${limpio.slice(0, -1)}-${limpio.slice(-1)}`;
}

export function calcularDv(cuerpo) {
  let suma = 0;
  let multiplo = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += multiplo * Number(cuerpo[i]);
    multiplo = multiplo < 7 ? multiplo + 1 : 2;
  }
  const resto = 11 - (suma % 11);
  if (resto === 11) return '0';
  if (resto === 10) return 'K';
  return String(resto);
}

export function validarRut(valor) {
  const limpio = limpiarRut(valor);
  if (limpio.length < 2 || limpio.length > 9) return false;
  const cuerpo = limpio.slice(0, -1);
  if (!/^\d+$/.test(cuerpo) || Number(cuerpo) < 1000) return false;
  return calcularDv(cuerpo) === limpio.slice(-1);
}

/**
 * IPE (Identificador Provisorio Escolar, Mineduc): alfanumérico,
 * se normaliza a mayúsculas, sin puntos ni espacios.
 */
export function normalizarIpe(valor) {
  return String(valor ?? '').replace(/[.\s]/g, '').toUpperCase();
}

export function validarIpe(valor) {
  return /^[A-Z0-9][A-Z0-9-]{4,19}$/.test(normalizarIpe(valor));
}
