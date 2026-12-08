import { useCallback, useEffect, useState } from 'react';
import { api, descargar, puede } from '../api';
import { fechaHora } from '../utils/rut';
import { Aviso, AvisoError, Barra, Campo, Kpi, Modal } from '../components/ui';

const INTERVALO_MS = 15_000;
const COLORES = { comprados: '#1565c0', asignados: '#6a1b9a', entregados: '#7cb342', pendientes: '#e65100' };
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');

export default function Dashboard({ usuario }) {
  const anioActual = new Date().getFullYear();
  const [anio, setAnio] = useState(anioActual);
  const [territorio, setTerritorio] = useState('');
  const [territorios, setTerritorios] = useState([]);
  const [datos, setDatos] = useState(null);
  const [proy, setProy] = useState(null);
  const [bandeja, setBandeja] = useState({ total: 0, datos: [] });
  const [entregados, setEntregados] = useState({ total: 0, datos: [] });
  const [error, setError] = useState(null);
  const [exito, setExito] = useState('');
  const [revision, setRevision] = useState(null);
  const [reversion, setReversion] = useState(null);

  const cargar = useCallback(async () => {
    const f = new URLSearchParams({ anio: String(anio), ...(territorio && { territorio_id: territorio }) });
    const ft = territorio ? `&territorio_id=${territorio}` : '';
    try {
      const [d, p, b, e] = await Promise.all([
        api(`/dashboard/resumen?${f}`),
        api(`/dashboard/proyeccion?${territorio ? `territorio_id=${territorio}` : ''}`),
        api(`/beneficiarios?pendientes_revision=true&limit=100${ft}`),
        puede(usuario, 'entregas:revertir') ? api(`/beneficiarios?estado_entrega=Entregado&limit=8${ft}`) : Promise.resolve({ total: 0, datos: [] }),
      ]);
      setDatos(d);
      setProy(p);
      setBandeja(b);
      setEntregados(e);
      setError(null);
    } catch (err) {
      setError(err);
    }
  }, [anio, territorio, usuario]);

  useEffect(() => {
    api('/territorios').then(setTerritorios).catch(setError);
  }, []);

  // Monitor en tiempo real: refresca cada 15 s mientras la pestaña está visible
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- el estado se actualiza tras el await de la API
    cargar();
    const id = setInterval(() => document.visibilityState === 'visible' && cargar(), INTERVALO_MS);
    const alVolver = () => document.visibilityState === 'visible' && cargar();
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, [cargar]);

  async function exportar(ruta, nombre) {
    try {
      await descargar(ruta, nombre);
    } catch (err) {
      setError(err);
    }
  }

  if (!datos) return error ? <AvisoError error={error} /> : <p>Cargando monitor…</p>;
  const k = datos.kpis;
  const maxTramo = Math.max(1, ...datos.por_tramo.flatMap((t) => [t.comprados, t.asignados]));
  const anios = Array.from({ length: 5 }, (_, i) => anioActual - i);

  return (
    <>
      <AvisoError error={error} onCerrar={() => setError(null)} />
      <Aviso tipo="exito" onCerrar={() => setExito('')}>{exito}</Aviso>

      <section className="tarjeta">
        <div className="cabecera-tarjeta">
          <div>
            <h2>Monitor Ejecutivo Comunal</h2>
            <p className="sub"><span className="en-vivo">En vivo</span> · actualizado {fechaHora(datos.actualizado_en)} · refresco cada 15 s</p>
          </div>
          <div className="filtros">
            <select className="input" style={{ width: 'auto' }} value={anio} onChange={(e) => setAnio(Number(e.target.value))} aria-label="Año de campaña">
              {anios.map((a) => <option key={a} value={a}>Campaña {a}</option>)}
            </select>
            <select className="input" style={{ width: 'auto' }} value={territorio} onChange={(e) => setTerritorio(e.target.value)} aria-label="Territorio">
              <option value="">Los 7 territorios</option>
              {territorios.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </select>
            {puede(usuario, 'reportes:exportar') && (
              <>
                <button type="button" className="btn verde peq" onClick={() => exportar('/reportes/contraloria.csv', 'Auditoria_Contraloria.csv')}>📥 Reporte Contraloría</button>
                <button type="button" className="btn sec peq" onClick={() => exportar(`/reportes/nomina.csv?anio=${anio}${territorio ? `&territorio_id=${territorio}` : ''}`, 'Nomina.csv')}>📥 Nómina CSV</button>
              </>
            )}
          </div>
        </div>
        <div className="grid-kpi">
          <Kpi titulo="Juguetes comprados" valor={k.comprados} detalle="Stock comunal de la campaña" color={COLORES.comprados} />
          <Kpi titulo="Asignados" valor={k.asignados} detalle="1 juguete por inscrito vigente" color={COLORES.asignados} />
          <Kpi titulo="Entregados" valor={k.entregados} detalle={`Avance ${pct(k.entregados, k.asignados)}`} color={COLORES.entregados} />
          <Kpi titulo="Pendientes" valor={k.pendientes} detalle="Por retirar en terreno" color={COLORES.pendientes} />
          {k.disponibles !== null && (
            <Kpi titulo={k.disponibles >= 0 ? 'Stock disponible' : 'Déficit de stock'} valor={Math.abs(k.disponibles)}
              detalle={k.disponibles >= 0 ? 'Comprados − asignados' : 'Faltan juguetes por comprar'} color={k.disponibles >= 0 ? '#00897b' : '#c62828'} />
          )}
          <Kpi titulo="Observados" valor={k.observados} detalle={`${k.observados_sin_revisar} sin revisar`} color="#c62828" />
          <Kpi titulo="Retiros subsidiarios" valor={k.subsidiarios} detalle="Bajo custodia JJVV" color="#bf360c" />
        </div>
      </section>

      <div className="grid-2">
        <section className="tarjeta">
          <h3>Por tramo de edad</h3>
          <p className="sub">Comprados vs. asignados vs. entregados (edad al inscribir)</p>
          <div style={{ display: 'grid', gap: 16, marginTop: 14 }}>
            {datos.por_tramo.map((t) => (
              <div key={t.tramo}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 700 }}>
                  <span>{t.tramo === 'FUERA_RANGO' ? 'Fuera de rango (registros antiguos)' : `${t.tramo} años`}</span>
                  <span style={{ color: 'var(--texto-2)', fontWeight: 500 }}>♂ {t.masculino} · ♀ {t.femenino}</span>
                </div>
                {['comprados', 'asignados', 'entregados', 'pendientes'].map((c) => (
                  <div key={c} style={{ display: 'grid', gridTemplateColumns: '90px 1fr 40px', gap: 8, alignItems: 'center', fontSize: 12, marginTop: 4 }}>
                    <span style={{ textTransform: 'capitalize' }}>{c}</span>
                    <Barra valor={t[c]} max={maxTramo} color={COLORES[c]} />
                    <strong className="num">{t[c]}</strong>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>

        <section className="tarjeta">
          <h3>Entregas por territorio</h3>
          <p className="sub">Asignados, avance de entrega y composición por tramo</p>
          <div className="tabla-wrap" style={{ marginTop: 10 }}>
            <table className="tabla">
              <thead>
                <tr><th>Territorio</th><th className="num">Asig.</th><th className="num">Entr.</th><th className="num">Pend.</th><th>Avance</th><th className="num">0-3</th><th className="num">4-7</th><th className="num">8-10</th></tr>
              </thead>
              <tbody>
                {datos.por_territorio.map((t) => (
                  <tr key={t.id}>
                    <td><strong>{t.nombre}</strong>{t.observados > 0 && <span className="badge b-rojo" style={{ marginLeft: 6 }}>{t.observados} obs.</span>}</td>
                    <td className="num">{t.asignados}</td>
                    <td className="num">{t.entregados}</td>
                    <td className="num">{t.pendientes}</td>
                    <td style={{ minWidth: 90 }}><Barra valor={t.entregados} max={t.asignados} /> <small>{pct(t.entregados, t.asignados)}</small></td>
                    <td className="num">{t.tramo_0_3}</td>
                    <td className="num">{t.tramo_4_7}</td>
                    <td className="num">{t.tramo_8_10}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="tarjeta">
        <div className="cabecera-tarjeta">
          <div>
            <h3>Bandeja de duplicados OBSERVADOS ({bandeja.total})</h3>
            <p className="sub">Inscripciones duplicadas con justificación social, pendientes de revisión</p>
          </div>
        </div>
        <div className="tabla-wrap">
          <table className="tabla">
            <thead><tr><th>Identificador</th><th>Menor</th><th>JJVV</th><th>Justificación</th><th>Inscrito por</th><th>Acción</th></tr></thead>
            <tbody>
              {bandeja.datos.length === 0 && <tr><td colSpan={6} className="vacio">No hay observados pendientes de revisión.</td></tr>}
              {bandeja.datos.map((b) => (
                <tr key={b.id}>
                  <td><strong>{b.rut_menor}</strong></td>
                  <td>{b.nombres_menor} {b.apellidos_menor}<br /><small>{b.edad} años</small></td>
                  <td>{b.territorio_nombre}<br /><small>{b.jjvv_nombre}</small></td>
                  <td style={{ maxWidth: 320 }}>{b.justificacion_duplicado}</td>
                  <td><small>{b.registrado_por}<br />{fechaHora(b.fecha_registro)}</small></td>
                  <td>{puede(usuario, 'beneficiarios:revisar') && <button type="button" className="btn peq" onClick={() => setRevision({ b, resultado: 'VALIDADO', comentario: '' })}>Revisar</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {proy && (
        <section className="tarjeta">
          <h3>Analítica predictiva para la próxima licitación (Mercado Público)</h3>
          <p className="sub">Método: {proy.metodo}</p>
          <div className="tabla-wrap" style={{ marginTop: 10 }}>
            <table className="tabla">
              <thead>
                <tr>
                  <th>Tramo</th>
                  {[...new Set(proy.historico.map((h) => h.anio))].map((a) => <th key={a} className="num">Inscritos {a}</th>)}
                  <th className="num">Crecimiento</th><th className="num">Tasa de retiro</th>
                  <th className="num">Demanda estimada {proy.proyeccion[0]?.anio}</th>
                </tr>
              </thead>
              <tbody>
                {proy.proyeccion.map((p) => (
                  <tr key={p.tramo}>
                    <td><strong>{p.tramo} años</strong></td>
                    {[...new Set(proy.historico.map((h) => h.anio))].map((a) => (
                      <td key={a} className="num">{proy.historico.find((h) => h.anio === a && h.tramo === p.tramo)?.inscritos ?? 0}</td>
                    ))}
                    <td className="num">{(p.crecimiento * 100).toFixed(1)}%</td>
                    <td className="num">{p.tasa_retiro === null ? '—' : `${(p.tasa_retiro * 100).toFixed(0)}%`}</td>
                    <td className="num"><strong>{p.estimado}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {puede(usuario, 'entregas:revertir') && (
        <section className="tarjeta">
          <h3>Últimas entregas (corrección auditada)</h3>
          <p className="sub">Revertir una entrega mal registrada deja constancia del motivo; el evento original permanece en la bitácora</p>
          <div className="tabla-wrap" style={{ marginTop: 10 }}>
            <table className="tabla">
              <thead><tr><th>Menor</th><th>JJVV</th><th>Método</th><th>Entregado por</th><th>Fecha</th><th /></tr></thead>
              <tbody>
                {entregados.datos.length === 0 && <tr><td colSpan={6} className="vacio">Sin entregas registradas.</td></tr>}
                {entregados.datos.map((b) => (
                  <tr key={b.id}>
                    <td>{b.nombres_menor} {b.apellidos_menor}<br /><small>{b.rut_menor}</small></td>
                    <td><small>{b.jjvv_nombre}</small></td>
                    <td><span className="badge b-morado">{b.metodo_entrega || '—'}</span></td>
                    <td><small>{b.entregado_por}</small></td>
                    <td><small>{fechaHora(b.fecha_entrega)}</small></td>
                    <td><button type="button" className="btn sec peq" onClick={() => setReversion({ b, motivo: '' })}>↩ Revertir</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {revision && (
        <ModalAccion
          titulo={`Revisión de observado: ${revision.b.nombres_menor} ${revision.b.apellidos_menor}`}
          onCerrar={() => setRevision(null)}
          onConfirmar={async () => {
            await api(`/beneficiarios/${revision.b.id}/revision`, { method: 'POST', body: { resultado: revision.resultado, comentario: revision.comentario.trim() } });
            setExito(`Observado ${revision.resultado === 'VALIDADO' ? 'validado' : 'rechazado (beneficio anulado)'}.`);
            setRevision(null);
            cargar();
          }}
          habilitado={revision.comentario.trim().length >= 10}
        >
          <p style={{ fontSize: 13 }}><strong>Justificación de la JJVV:</strong> {revision.b.justificacion_duplicado}</p>
          <div className="metodos" style={{ gridTemplateColumns: '1fr 1fr' }}>
            {['VALIDADO', 'RECHAZADO'].map((r) => (
              <button key={r} type="button" className={`metodo ${revision.resultado === r ? 'activo' : ''}`} onClick={() => setRevision({ ...revision, resultado: r })}>
                {r === 'VALIDADO' ? '✔ Validar (mantener beneficio)' : '✕ Rechazar (anular inscripción)'}
              </button>
            ))}
          </div>
          <Campo etiqueta="Comentario de revisión *" ayuda="Mínimo 10 caracteres">
            <textarea className="input" rows={3} value={revision.comentario} onChange={(e) => setRevision({ ...revision, comentario: e.target.value })} />
          </Campo>
        </ModalAccion>
      )}

      {reversion && (
        <ModalAccion
          titulo={`Revertir entrega de ${reversion.b.nombres_menor} ${reversion.b.apellidos_menor}`}
          onCerrar={() => setReversion(null)}
          onConfirmar={async () => {
            await api(`/beneficiarios/${reversion.b.id}/revertir-entrega`, { method: 'POST', body: { motivo: reversion.motivo.trim() } });
            setExito('Entrega revertida a Pendiente. El evento quedó registrado en la bitácora.');
            setReversion(null);
            cargar();
          }}
          habilitado={reversion.motivo.trim().length >= 10}
        >
          <Campo etiqueta="Motivo de la corrección *" ayuda="Mínimo 10 caracteres">
            <textarea className="input" rows={3} value={reversion.motivo} onChange={(e) => setReversion({ ...reversion, motivo: e.target.value })} />
          </Campo>
        </ModalAccion>
      )}
    </>
  );
}

function ModalAccion({ titulo, children, onCerrar, onConfirmar, habilitado }) {
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);
  return (
    <Modal titulo={titulo} onCerrar={onCerrar}>
      <AvisoError error={error} onCerrar={() => setError(null)} />
      {children}
      <div className="acciones">
        <button type="button" className="btn sec" onClick={onCerrar}>Cancelar</button>
        <button
          type="button" className="btn" disabled={!habilitado || enviando}
          onClick={async () => {
            setEnviando(true);
            try {
              await onConfirmar();
            } catch (err) {
              setError(err);
            } finally {
              setEnviando(false);
            }
          }}
        >
          Confirmar
        </button>
      </div>
    </Modal>
  );
}
