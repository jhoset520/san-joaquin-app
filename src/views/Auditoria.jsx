import { useCallback, useEffect, useState } from 'react';
import { api, descargar, puede } from '../api';
import { fechaHora } from '../utils/rut';
import { Aviso, AvisoError, Campo } from '../components/ui';

const POR_PAGINA = 50;

export default function Auditoria({ usuario }) {
  const [filtros, setFiltros] = useState({ desde: '', hasta: '', tipo: '', usuario: '' });
  const [pagina, setPagina] = useState(0);
  const [datos, setDatos] = useState({ total: 0, datos: [] });
  const [tipos, setTipos] = useState([]);
  const [verificacion, setVerificacion] = useState(null);
  const [error, setError] = useState(null);

  const query = useCallback((extra = {}) => {
    const p = new URLSearchParams(extra);
    Object.entries(filtros).forEach(([k, v]) => v && p.set(k, v));
    return p.toString();
  }, [filtros]);

  const cargar = useCallback(async () => {
    try {
      setDatos(await api(`/auditoria?${query({ limit: POR_PAGINA, offset: pagina * POR_PAGINA })}`));
    } catch (err) {
      setError(err);
    }
  }, [query, pagina]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- el estado se actualiza tras el await de la API
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { api('/auditoria/tipos').then(setTipos).catch(setError); }, []);

  const cambiar = (e) => {
    setPagina(0);
    setFiltros((f) => ({ ...f, [e.target.name]: e.target.value }));
  };

  async function verificar() {
    try {
      setVerificacion(await api('/auditoria/verificar'));
    } catch (err) {
      setError(err);
    }
  }

  return (
    <section className="tarjeta">
      <div className="cabecera-tarjeta">
        <div>
          <h2>Bitácora de auditoría (Contraloría General de la República)</h2>
          <p className="sub">Registro inmutable: fecha y hora del servidor, usuario responsable, tipo de acción y detalle JSON encadenado con SHA-256</p>
        </div>
        <div className="filtros">
          <button type="button" className="btn sec peq" onClick={verificar}>🔒 Verificar integridad</button>
          {puede(usuario, 'reportes:exportar') && (
            <button type="button" className="btn verde peq" onClick={() => descargar(`/reportes/contraloria.csv?${query()}`, 'Auditoria_Contraloria.csv').catch(setError)}>
              📥 Exportar filtrado (CSV)
            </button>
          )}
        </div>
      </div>

      <AvisoError error={error} onCerrar={() => setError(null)} />
      {verificacion && (
        <Aviso tipo={verificacion.integra ? 'exito' : 'error'} onCerrar={() => setVerificacion(null)}>
          {verificacion.integra
            ? `Cadena íntegra: ${verificacion.eventos_verificados} eventos verificados, ninguno alterado.`
            : `¡ALERTA! ${verificacion.eventos_alterados.length} evento(s) alterado(s): ID ${verificacion.eventos_alterados.join(', ')}`}
        </Aviso>
      )}

      <div className="grid-form" style={{ marginBottom: 14 }}>
        <Campo etiqueta="Desde"><input className="input" type="date" name="desde" value={filtros.desde} onChange={cambiar} /></Campo>
        <Campo etiqueta="Hasta"><input className="input" type="date" name="hasta" value={filtros.hasta} onChange={cambiar} /></Campo>
        <Campo etiqueta="Tipo de acción">
          <select className="input" name="tipo" value={filtros.tipo} onChange={cambiar}>
            <option value="">Todas</option>
            {tipos.map((t) => <option key={t}>{t}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Usuario"><input className="input" name="usuario" placeholder="correo" value={filtros.usuario} onChange={cambiar} /></Campo>
      </div>

      <div className="tabla-wrap">
        <table className="tabla">
          <thead><tr><th>ID</th><th>Fecha y hora</th><th>Usuario</th><th>Acción</th><th>Identificador</th><th>Detalle</th><th className="oculto-movil">Hash</th></tr></thead>
          <tbody>
            {datos.datos.length === 0 && <tr><td colSpan={7} className="vacio">Sin eventos para los filtros seleccionados.</td></tr>}
            {datos.datos.map((e) => (
              <tr key={e.id}>
                <td>{e.id}</td>
                <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>{fechaHora(e.fecha_evento)}</td>
                <td><strong style={{ fontSize: 12 }}>{e.usuario_id}</strong><br /><small>{e.rol_usuario} · {e.ip}</small></td>
                <td><span className="badge b-morado">{e.tipo_accion}</span></td>
                <td>{e.identificador_menor}</td>
                <td className="mono" style={{ maxWidth: 360 }}>{JSON.stringify(e.detalles_operacion)}</td>
                <td className="mono oculto-movil" title={e.hash}>{e.hash ? `${e.hash.slice(0, 10)}…` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="acciones">
        <small style={{ alignSelf: 'center' }}>{datos.total} eventos · página {pagina + 1} de {Math.max(1, Math.ceil(datos.total / POR_PAGINA))}</small>
        <button type="button" className="btn sec peq" disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>← Anterior</button>
        <button type="button" className="btn sec peq" disabled={(pagina + 1) * POR_PAGINA >= datos.total} onClick={() => setPagina(pagina + 1)}>Siguiente →</button>
      </div>
    </section>
  );
}
