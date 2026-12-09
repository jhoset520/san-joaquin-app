// Cliente de la API REST. El frontend ya no se conecta directo a la base de
// datos: toda operación pasa por el backend con JWT y control RBAC.
// En producción la API vive en el mismo dominio (función /api de Vercel), por
// lo que basta una ruta relativa. En desarrollo apunta al servidor local.
const BASE = (import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? 'http://localhost:3000' : '')).replace(/\/$/, '');
const CLAVE_TOKEN = 'sj_token';

let token = sessionStorage.getItem(CLAVE_TOKEN);
let alExpirar = () => {};

export function setToken(nuevo) {
  token = nuevo;
  if (nuevo) sessionStorage.setItem(CLAVE_TOKEN, nuevo);
  else sessionStorage.removeItem(CLAVE_TOKEN);
}

export const hayToken = () => Boolean(token);

export function alExpirarSesion(fn) {
  alExpirar = fn;
}

export class ApiError extends Error {
  constructor(status, cuerpo) {
    super(cuerpo?.mensaje || `Error ${status}`);
    this.status = status;
    this.codigo = cuerpo?.codigo;
    this.datos = cuerpo ?? {};
  }
}

async function solicitar(ruta, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`${BASE}/api${ruta}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, { codigo: 'SIN_CONEXION', mensaje: 'No hay conexión con el servidor. Verifique su Internet e intente nuevamente.' });
  }
  if (res.status === 401 && token) {
    setToken(null);
    alExpirar();
  }
  return res;
}

export async function api(ruta, opciones) {
  const res = await solicitar(ruta, opciones);
  const cuerpo = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, cuerpo);
  return cuerpo;
}

/** Descarga un archivo protegido (CSV) usando el JWT. */
export async function descargar(ruta, nombrePorDefecto) {
  const res = await solicitar(ruta);
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
  const disposicion = res.headers.get('Content-Disposition') || '';
  const nombre = disposicion.match(/filename="([^"]+)"/)?.[1] || nombrePorDefecto;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.click();
  URL.revokeObjectURL(url);
}

export const puede = (usuario, permiso) => Boolean(usuario?.permisos?.includes(permiso));
