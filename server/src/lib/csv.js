/**
 * Convierte filas a CSV (separador ";", compatible con Excel en es-CL).
 * Neutraliza la inyección de fórmulas (=, +, -, @) al abrir en Excel.
 */
export function celdaCsv(valor) {
  if (valor == null) return '';
  let texto = typeof valor === 'object' && !(valor instanceof Date)
    ? JSON.stringify(valor)
    : valor instanceof Date ? valor.toISOString() : String(valor);
  if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
  if (/[";\n\r]/.test(texto)) texto = `"${texto.replace(/"/g, '""')}"`;
  return texto;
}

export function aCsv(columnas, filas) {
  const encabezado = columnas.map((c) => celdaCsv(c.titulo)).join(';');
  const cuerpo = filas.map((f) => columnas.map((c) => celdaCsv(
    typeof c.valor === 'function' ? c.valor(f) : f[c.campo],
  )).join(';'));
  return '﻿' + [encabezado, ...cuerpo].join('\r\n');
}
