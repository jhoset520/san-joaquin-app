/** Edad cumplida en años a una fecha de corte. fecha: "YYYY-MM-DD". */
export function calcularEdad(fecha, corte = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha ?? '')) return null;
  const [a, m, d] = fecha.split('-').map(Number);
  let edad = corte.getFullYear() - a;
  const mes = corte.getMonth() + 1 - m;
  if (mes < 0 || (mes === 0 && corte.getDate() < d)) edad--;
  return edad;
}

export function esFechaValida(fecha) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha ?? '')) return false;
  const [a, m, d] = fecha.split('-').map(Number);
  const f = new Date(Date.UTC(a, m - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
}

export const TRAMOS = ['0-3', '4-7', '8-10'];

export function tramoEdad(edad) {
  if (edad == null || edad < 0) return 'SIN_DATO';
  if (edad <= 3) return '0-3';
  if (edad <= 7) return '4-7';
  if (edad <= 10) return '8-10';
  return 'FUERA_RANGO';
}
