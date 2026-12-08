import { randomInt } from 'node:crypto';

export const POLITICA_CLAVE =
  'Mínimo 10 caracteres, con mayúscula, minúscula, número y símbolo.';

/** Devuelve la lista de reglas incumplidas (vacía si la clave es válida). */
export function incumplimientosClave(clave, { email } = {}) {
  const errores = [];
  const c = String(clave ?? '');
  if (c.length < 10) errores.push('Debe tener al menos 10 caracteres');
  if (c.length > 72) errores.push('No puede superar 72 caracteres');
  if (!/[A-Z]/.test(c)) errores.push('Debe incluir una mayúscula');
  if (!/[a-z]/.test(c)) errores.push('Debe incluir una minúscula');
  if (!/\d/.test(c)) errores.push('Debe incluir un número');
  if (!/[^A-Za-z0-9]/.test(c)) errores.push('Debe incluir un símbolo');
  const local = String(email ?? '').split('@')[0].toLowerCase();
  if (local.length >= 4 && c.toLowerCase().includes(local)) {
    errores.push('No puede contener el nombre de usuario');
  }
  return errores;
}

const MAYUS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const MINUS = 'abcdefghijkmnpqrstuvwxyz';
const DIGITOS = '23456789';
const SIMBOLOS = '*#%+!?';

/** Clave temporal aleatoria (CSPRNG) que cumple la política. */
export function generarClaveTemporal(largo = 12) {
  const todos = MAYUS + MINUS + DIGITOS + SIMBOLOS;
  const pick = (set) => set[randomInt(set.length)];
  const chars = [pick(MAYUS), pick(MINUS), pick(DIGITOS), pick(SIMBOLOS)];
  while (chars.length < largo) chars.push(pick(todos));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
