import { useEffect, useState } from 'react';
import { alExpirarSesion, api, hayToken, puede, setToken } from './api';
import { Aviso, Encabezado } from './components/ui';
import Login from './views/Login';
import CambioClave from './views/CambioClave';
import Territorial from './views/Territorial';
import Dashboard from './views/Dashboard';
import Auditoria from './views/Auditoria';
import Usuarios from './views/Usuarios';
import Compras from './views/Compras';

// Cada pestaña se muestra sólo si el rol tiene el permiso (la API lo vuelve a exigir)
const PESTANAS = [
  { id: 'dashboard', titulo: '📊 Monitor ejecutivo', permiso: 'dashboard:ver', Vista: Dashboard },
  { id: 'terreno', titulo: '📋 Inscripción y entrega', permiso: ['beneficiarios:registrar', 'entregas:registrar', 'beneficiarios:ver_todos'], Vista: Territorial },
  { id: 'auditoria', titulo: '🔒 Auditoría', permiso: 'auditoria:ver', Vista: Auditoria },
  { id: 'compras', titulo: '🛒 Compras', permiso: 'compras:gestionar', Vista: Compras },
  { id: 'usuarios', titulo: '👥 Usuarios y roles', permiso: 'usuarios:gestionar', Vista: Usuarios },
];

export default function App() {
  const [usuario, setUsuario] = useState(null);
  const [verificando, setVerificando] = useState(hayToken());
  const [pestana, setPestana] = useState(null);
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    alExpirarSesion(() => {
      setUsuario(null);
      setAviso('Su sesión expiró o fue revocada. Ingrese nuevamente.');
    });
    if (hayToken()) {
      api('/auth/me')
        .then(setUsuario)
        .catch(() => setToken(null))
        .finally(() => setVerificando(false));
    }
  }, []);

  function iniciar({ token, usuario: u }) {
    setToken(token);
    setUsuario(u);
    setAviso('');
    setPestana(null);
  }

  async function salir() {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      // la sesión local se cierra igual
    }
    setToken(null);
    setUsuario(null);
  }

  if (verificando) return <p style={{ padding: 24 }}>Verificando sesión…</p>;
  if (!usuario) {
    return (
      <>
        {aviso && <div style={{ maxWidth: 410, margin: '16px auto 0' }}><Aviso tipo="alerta" onCerrar={() => setAviso('')}>{aviso}</Aviso></div>}
        <Login onIngreso={iniciar} />
      </>
    );
  }
  if (usuario.debe_cambiar_clave) return <CambioClave usuario={usuario} onCambiada={iniciar} onSalir={salir} />;

  const visibles = PESTANAS.filter((p) => [].concat(p.permiso).some((x) => puede(usuario, x)));
  const activa = visibles.find((p) => p.id === pestana) ?? visibles[0];

  return (
    <>
      <Encabezado usuario={usuario} onSalir={salir} />
      <main className="contenedor">
        {visibles.length > 1 && (
          <nav className="pestanas" aria-label="Secciones">
            {visibles.map((p) => (
              <button key={p.id} type="button" className={`pestana ${p.id === activa.id ? 'activa' : ''}`} onClick={() => setPestana(p.id)}>
                {p.titulo}
              </button>
            ))}
          </nav>
        )}
        {activa ? <activa.Vista usuario={usuario} /> : <Aviso tipo="info">Su rol aún no tiene permisos asignados. Contacte a DIDECO.</Aviso>}
      </main>
    </>
  );
}
