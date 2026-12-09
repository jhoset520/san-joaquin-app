import { useEffect, useState } from 'react';
import { api } from '../api';
import { Aviso, AvisoError, Campo, Encabezado } from '../components/ui';

export default function Login({ onIngreso }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [ayuda, setAyuda] = useState(false);
  // 'verificando' | 'lento' | 'ok' | 'caido'
  const [servidor, setServidor] = useState('verificando');

  // Verifica la API y la BD al cargar (la primera petición puede tardar mientras arrancan)
  useEffect(() => {
    let vigente = true;
    const lento = setTimeout(() => vigente && setServidor((s) => (s === 'verificando' ? 'lento' : s)), 2500);
    const intentar = async (n) => {
      try {
        const h = await api('/health');
        if (vigente) setServidor(h.db === 'ok' ? 'ok' : 'caido');
      } catch {
        if (!vigente) return;
        if (n < 6) setTimeout(() => intentar(n + 1), 10_000);
        else setServidor('caido');
      }
    };
    intentar(1);
    return () => {
      vigente = false;
      clearTimeout(lento);
    };
  }, []);

  async function enviar(e) {
    e.preventDefault();
    setError(null);
    setCargando(true);
    try {
      const r = await api('/auth/login', { method: 'POST', body: { email, password } });
      setPassword('');
      onIngreso(r);
    } catch (err) {
      setError(err);
    } finally {
      setCargando(false);
    }
  }

  return (
    <div className="login-pagina">
      <Encabezado />
      <div className="login-centro">
        <div className="login-caja">
          <header>
            <h2>Acceso Institucional</h2>
            <p>Plataforma Navideña · Dirección de Desarrollo Comunitario</p>
          </header>
          <form onSubmit={enviar} noValidate>
            {servidor === 'lento' && <Aviso tipo="info">Conectando con el servidor… la primera conexión puede tardar unos segundos.</Aviso>}
            {servidor === 'caido' && <Aviso tipo="error">El servidor no responde. Intente nuevamente en unos minutos o contacte a soporte DIDECO.</Aviso>}
            <AvisoError error={error} onCerrar={() => setError(null)} />
            <Campo etiqueta="Correo institucional">
              <input
                className="input" type="email" autoComplete="username" required
                placeholder="nombre@sanjoaquin.cl" value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Campo>
            <Campo etiqueta="Contraseña">
              <input
                className="input" type="password" autoComplete="current-password" required
                value={password} onChange={(e) => setPassword(e.target.value)}
              />
            </Campo>
            <button type="submit" className="btn bloque" disabled={cargando || !email || !password}>
              {cargando ? 'Verificando…' : 'Ingresar al sistema'}
            </button>
            <button
              type="button" onClick={() => setAyuda(!ayuda)}
              style={{ background: 'none', border: 'none', color: 'var(--morado-2)', fontSize: 12, fontWeight: 600, textDecoration: 'underline' }}
            >
              ¿No tiene cuenta u olvidó su contraseña?
            </button>
            {ayuda && (
              <div className="aviso info" style={{ marginBottom: 0 }}>
                <div>
                  No existe registro abierto. Las cuentas son creadas por la Administración o la
                  Supervisión Municipal (DIDECO), que entrega una contraseña temporal. Para recuperar
                  el acceso, solicite a su supervisor el restablecimiento de la clave.
                </div>
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
