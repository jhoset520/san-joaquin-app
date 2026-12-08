import { useState } from 'react';
import { api } from '../api';
import { AvisoError, Campo, Encabezado } from '../components/ui';

const REGLAS = [
  ['Al menos 10 caracteres', (c) => c.length >= 10],
  ['Una letra mayúscula', (c) => /[A-Z]/.test(c)],
  ['Una letra minúscula', (c) => /[a-z]/.test(c)],
  ['Un número', (c) => /\d/.test(c)],
  ['Un símbolo (ej: * # ! ?)', (c) => /[^A-Za-z0-9]/.test(c)],
];

/** Intercepción obligatoria tras ingresar con credenciales temporales. */
export default function CambioClave({ usuario, onCambiada, onSalir }) {
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);

  const cumple = REGLAS.every(([, f]) => f(nueva));
  const coincide = nueva && nueva === confirmar;

  async function enviar(e) {
    e.preventDefault();
    setError(null);
    setCargando(true);
    try {
      const r = await api('/auth/cambiar-clave', { method: 'POST', body: { clave_actual: actual, clave_nueva: nueva } });
      onCambiada(r);
    } catch (err) {
      setError(err);
    } finally {
      setCargando(false);
    }
  }

  return (
    <div className="login-pagina">
      <Encabezado usuario={usuario} onSalir={onSalir} />
      <div className="login-centro">
        <div className="login-caja">
          <header>
            <h2>Cambio obligatorio de contraseña</h2>
            <p>Ingresó con una credencial temporal. Debe definir su contraseña personal para continuar.</p>
          </header>
          <form onSubmit={enviar}>
            <AvisoError error={error} onCerrar={() => setError(null)} />
            <Campo etiqueta="Contraseña temporal">
              <input className="input" type="password" autoComplete="current-password" required value={actual} onChange={(e) => setActual(e.target.value)} />
            </Campo>
            <Campo etiqueta="Nueva contraseña">
              <input className="input" type="password" autoComplete="new-password" required value={nueva} onChange={(e) => setNueva(e.target.value)} />
            </Campo>
            <ul className="reglas" aria-label="Requisitos de la contraseña">
              {REGLAS.map(([texto, f]) => <li key={texto} className={f(nueva) ? 'ok' : ''}>{texto}</li>)}
            </ul>
            <Campo etiqueta="Confirmar nueva contraseña" error={confirmar && !coincide ? 'Las contraseñas no coinciden' : null}>
              <input className={`input ${confirmar && !coincide ? 'error' : ''}`} type="password" autoComplete="new-password" required value={confirmar} onChange={(e) => setConfirmar(e.target.value)} />
            </Campo>
            <button type="submit" className="btn bloque" disabled={!actual || !cumple || !coincide || cargando}>
              {cargando ? 'Guardando…' : 'Actualizar contraseña y continuar'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
