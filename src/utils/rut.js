// Validaciones en el navegador para dar retroalimentación inmediata.
// La validación autoritativa ocurre en la API.

export function limpiarRut(valor) {
  return String(valor ?? '').replace(/[^0-9kK]/g, '').toUpperCase();
}

/** "123456785" -> "12.345.678-5" mientras se escribe */
export function formatearRut(valor) {
  const limpio = limpiarRut(valor).slice(0, 9);
  if (limpio.length <= 1) return limpio;
  const cuerpo = limpio.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${cuerpo}-${limpio.slice(-1)}`;
}

export function normalizarRut(valor) {
  const limpio = limpiarRut(valor);
  return limpio.length < 2 ? limpio : `${limpio.slice(0, -1)}-${limpio.slice(-1)}`;
}

export function validarRut(valor) {
  const limpio = limpiarRut(valor);
  if (limpio.length < 2 || limpio.length > 9) return false;
  const cuerpo = limpio.slice(0, -1);
  if (!/^\d+$/.test(cuerpo) || Number(cuerpo) < 1000) return false;
  let suma = 0;
  let multiplo = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += multiplo * Number(cuerpo[i]);
    multiplo = multiplo < 7 ? multiplo + 1 : 2;
  }
  const resto = 11 - (suma % 11);
  const dv = resto === 11 ? '0' : resto === 10 ? 'K' : String(resto);
  return dv === limpio.slice(-1);
}

/** RUN desde el QR (cédula nueva) o PDF417 (cédula antigua). */
export function extraerRunCedula(texto) {
  if (!texto) return null;
  const porParametro = texto.match(/RUN=([0-9.]{6,11}-?[0-9kK])/i);
  if (porParametro) {
    const run = normalizarRut(porParametro[1]);
    return validarRut(run) ? run : null;
  }
  const inicio = texto.trim().slice(0, 9).replace(/\s+$/, '');
  if (/^\d{6,8}[0-9kK]$/.test(inicio) && validarRut(inicio)) return normalizarRut(inicio);
  return null;
}

export function calcularEdad(fecha) {
  if (!fecha) return null;
  const [a, m, d] = fecha.slice(0, 10).split('-').map(Number);
  const hoy = new Date();
  let edad = hoy.getFullYear() - a;
  const mes = hoy.getMonth() + 1 - m;
  if (mes < 0 || (mes === 0 && hoy.getDate() < d)) edad--;
  return edad;
}

export function fechaHora(valor) {
  return valor ? new Date(valor).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'medium' }) : '—';
}

export function hoyISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
