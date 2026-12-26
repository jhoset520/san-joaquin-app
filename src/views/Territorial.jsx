import { useCallback, useEffect, useState } from 'react';
import { api, puede } from '../api';
import { calcularEdad, fechaHora, formatearRut, hoyISO, validarRut } from '../utils/rut';
import ModalEntrega from '../components/ModalEntrega';
import { Aviso, AvisoError, BadgeEntrega, BadgeRegistro, Campo, Kpi, Modal } from '../components/ui';

const FORM_VACIO = {
  tipo_identificacion: 'RUT', identificador: '', nombres_menor: '', apellidos_menor: '',
  fecha_nacimiento: '', sexo: 'Masculino', rut_tutor: '', nombre_tutor: '', tutor_sin_run: false, jjvv_id: '',
};
const soloLetras = (v) => v.replace(/[^A-Za-zÁÉÍÓÚáéíóúÑñÜü' -]/g, '');

export default function Territorial({ usuario }) {
  const esMunicipal = puede(usuario, 'beneficiarios:ver_todos');
  const [form, setForm] = useState(FORM_VACIO);
  const [jjvvs, setJjvvs] = useState([]);
  const [lista, setLista] = useState({ total: 0, datos: [] });
  const [resumen, setResumen] = useState(null);
  const [busqueda, setBusqueda] = useState('');
  const [cargando, setCargando] = useState(false);
  const [exito, setExito] = useState('');
  const [error, setError] = useState(null);
  const [duplicado, setDuplicado] = useState(null);
  const [justificacion, setJustificacion] = useState('');
  const [aEntregar, setAEntregar] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(async (q = '') => {
    setCargando(true);
    try {
      const params = new URLSearchParams({ limit: '200', ...(q.trim() && { q: q.trim() }) });
      const [l, r] = await Promise.all([api(`/beneficiarios?${params}`), api('/beneficiarios/resumen')]);
      setLista(l);
      setResumen(r);
    } catch (err) {
      setError(err);
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => cargar(busqueda), 300);
    return () => clearTimeout(t);
  }, [busqueda, cargar]);

  useEffect(() => {
    if (esMunicipal) api('/jjvv').then(setJjvvs).catch(setError);
  }, [esMunicipal]);

  function cambiar(e) {
    const { name, value, type, checked } = e.target;
    let v = type === 'checkbox' ? checked : value;
    if (name === 'identificador') v = form.tipo_identificacion === 'RUT' ? formatearRut(v) : v.replace(/[^A-Za-z0-9-]/g, '').toUpperCase();
    if (name === 'rut_tutor') v = formatearRut(v);
    if (['nombres_menor', 'apellidos_menor', 'nombre_tutor'].includes(name)) v = soloLetras(v);
    setForm((f) => ({
      ...f,
      [name]: v,
      ...(name === 'tipo_identificacion' && { identificador: '' }),
      ...(name === 'tutor_sin_run' && checked && { rut_tutor: '' }),
    }));
  }

  const edad = form.fecha_nacimiento ? calcularEdad(form.fecha_nacimiento) : null;
  const errores = {
    identificador: form.tipo_identificacion === 'RUT' && form.identificador.length > 3 && !validarRut(form.identificador) ? 'RUT inválido (Módulo 11)' : null,
    rut_tutor: form.rut_tutor && form.rut_tutor.length > 3 && !validarRut(form.rut_tutor) ? 'RUT inválido (Módulo 11)' : null,
    fecha_nacimiento: edad !== null && edad > 10 ? `Tiene ${edad} años: el beneficio cubre de 0 a 10 años` : null,
  };

  async function registrar(conJustificacion) {
    setError(null);
    setExito('');
    setEnviando(true);
    const body = {
      ...form,
      rut_tutor: form.rut_tutor || null,
      nombre_tutor: form.nombre_tutor || null,
      jjvv_id: form.jjvv_id ? Number(form.jjvv_id) : undefined,
      ...(conJustificacion && { justificacion_duplicado: justificacion.trim() }),
    };
    try {
      const b = await api('/beneficiarios', { method: 'POST', body });
      setDuplicado(null);
      setJustificacion('');
      setForm({ ...FORM_VACIO, jjvv_id: form.jjvv_id });
      setExito(b.estado_registro === 'OBSERVADO'
        ? `${b.nombres_menor} ${b.apellidos_menor} quedó inscrito en estado OBSERVADO para auditoría (${fechaHora(b.fecha_registro)}).`
        : `${b.nombres_menor} ${b.apellidos_menor} inscrito correctamente (${fechaHora(b.fecha_registro)}).`);
      cargar(busqueda);
    } catch (err) {
      if (err.codigo === 'DUPLICADO') {
        setDuplicado(err.datos.coincidencias || []);
      } else {
        setDuplicado(null);
        setError(err);
      }
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      {resumen && (
        <div className="grid-kpi" style={{ marginBottom: 20 }}>
          <Kpi titulo={esMunicipal ? 'Inscritos comuna' : 'Inscritos en mi JJVV'} valor={resumen.inscritos} color="var(--morado)" />
          <Kpi titulo="Entregados" valor={resumen.entregados} color="var(--verde-osc)" />
          <Kpi titulo="Pendientes de retiro" valor={resumen.pendientes} color="var(--naranjo)" />
          <Kpi titulo="Observados" valor={resumen.observados} color="var(--rojo)" />
        </div>
      )}

      {puede(usuario, 'beneficiarios:registrar') && (
        <section className="tarjeta">
          <div className="cabecera-tarjeta">
            <div>
              <h2>Inscripción de beneficiario</h2>
              <p className="sub">Identificación dual RUT / IPE · control de duplicidad social comunal · edad 0 a 10 años</p>
            </div>
            {!esMunicipal && <span className="badge b-morado">{usuario.jjvv_nombre}</span>}
          </div>
          <Aviso tipo="exito" onCerrar={() => setExito('')}>{exito}</Aviso>
          {!duplicado && <AvisoError error={error} onCerrar={() => setError(null)} />}

          <form className="grid-form" onSubmit={(e) => { e.preventDefault(); registrar(false); }}>
            {esMunicipal && (
              <Campo etiqueta="Junta de Vecinos *">
                <select className="input" name="jjvv_id" required value={form.jjvv_id} onChange={cambiar}>
                  <option value="">Seleccione…</option>
                  {jjvvs.map((j) => <option key={j.id} value={j.id}>{j.territorio_nombre} · {j.nombre}</option>)}
                </select>
              </Campo>
            )}
            <Campo etiqueta="Tipo de identificación *">
              <select className="input" name="tipo_identificacion" value={form.tipo_identificacion} onChange={cambiar}>
                <option value="RUT">RUT nacional</option>
                <option value="IPE">IPE (Identificador Provisorio Escolar)</option>
              </select>
            </Campo>
            <Campo etiqueta={form.tipo_identificacion === 'RUT' ? 'RUT del menor *' : 'N° IPE Mineduc *'} error={errores.identificador}>
              <input className={`input ${errores.identificador ? 'error' : ''}`} name="identificador" required maxLength={form.tipo_identificacion === 'RUT' ? 12 : 20}
                placeholder={form.tipo_identificacion === 'RUT' ? '25.123.456-6' : 'IPE-10928374'} value={form.identificador} onChange={cambiar} />
            </Campo>
            <Campo etiqueta="Nombres *">
              <input className="input" name="nombres_menor" required maxLength={80} value={form.nombres_menor} onChange={cambiar} />
            </Campo>
            <Campo etiqueta="Apellidos *">
              <input className="input" name="apellidos_menor" required maxLength={80} value={form.apellidos_menor} onChange={cambiar} />
            </Campo>
            <Campo etiqueta="Fecha de nacimiento *" error={errores.fecha_nacimiento} ayuda={edad !== null && !errores.fecha_nacimiento ? `${edad} años` : null}>
              <input className={`input ${errores.fecha_nacimiento ? 'error' : ''}`} type="date" name="fecha_nacimiento" required max={hoyISO()} value={form.fecha_nacimiento} onChange={cambiar} />
            </Campo>
            <Campo etiqueta="Sexo *">
              <select className="input" name="sexo" value={form.sexo} onChange={cambiar}>
                <option>Masculino</option>
                <option>Femenino</option>
              </select>
            </Campo>
            <Campo etiqueta="Nombre del tutor">
              <input className="input" name="nombre_tutor" maxLength={120} value={form.nombre_tutor} onChange={cambiar} />
            </Campo>
            <Campo etiqueta="RUN del tutor" error={errores.rut_tutor} ayuda="Se compara con la cédula al momento de la entrega">
              <input className={`input ${errores.rut_tutor ? 'error' : ''}`} name="rut_tutor" maxLength={12} placeholder="12.345.678-5" disabled={form.tutor_sin_run} value={form.rut_tutor} onChange={cambiar} />
            </Campo>
            <label className="check">
              <input type="checkbox" name="tutor_sin_run" checked={form.tutor_sin_run} onChange={cambiar} />
              Tutor sin RUN nacional (extranjero)
            </label>
            <button type="submit" className="btn" disabled={enviando || Object.values(errores).some(Boolean)}>
              {enviando ? 'Validando…' : '+ Validar e inscribir'}
            </button>
          </form>
        </section>
      )}

      <section className="tarjeta">
        <div className="cabecera-tarjeta">
          <div>
            <h3>Padrón y entrega de regalos ({lista.total})</h3>
            <p className="sub">Entrega validada por escaneo de cédula del tutor o retiro subsidiario de la JJVV</p>
          </div>
          <div className="filtros">
            <input className="input" style={{ width: 220 }} placeholder="🔍 Buscar RUT, IPE o nombre" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} aria-label="Buscar beneficiario" />
            <button type="button" className="btn sec peq" onClick={() => cargar(busqueda)}>{cargando ? 'Cargando…' : '🔄 Actualizar'}</button>
          </div>
        </div>
        <div className="tabla-wrap">
          <table className="tabla apilada">
            <thead>
              <tr>
                <th>Identificador</th><th>Menor</th><th className="oculto-movil">Inscripción</th>
                <th>Registro</th><th>Entrega</th><th>Acción</th>
              </tr>
            </thead>
            <tbody>
              {lista.datos.length === 0 && <tr><td colSpan={6} className="vacio">Sin beneficiarios para mostrar.</td></tr>}
              {lista.datos.map((b) => (
                <tr key={b.id}>
                  <td><span className={`badge ${b.tipo_identificacion === 'IPE' ? 'b-morado' : 'b-gris'}`}>{b.tipo_identificacion}</span><br /><strong>{b.rut_menor}</strong></td>
                  <td>{b.nombres_menor} {b.apellidos_menor}<br /><small style={{ color: 'var(--texto-2)' }}>{b.edad} años · {b.sexo}{esMunicipal && ` · ${b.jjvv_nombre}`}</small></td>
                  <td className="oculto-movil" style={{ fontSize: 12 }}>{fechaHora(b.fecha_registro)}</td>
                  <td><BadgeRegistro b={b} /></td>
                  <td><BadgeEntrega estado={b.estado_entrega} />{b.metodo_entrega && <><br /><small>{b.metodo_entrega}</small></>}</td>
                  <td>
                    {b.estado_entrega === 'Pendiente' && puede(usuario, 'entregas:registrar') && (
                      <button type="button" className="btn verde peq" onClick={() => setAEntregar(b)}>🎁 Entregar</button>
                    )}
                    {b.estado_entrega === 'Entregado' && <small>{fechaHora(b.fecha_entrega)}</small>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {duplicado && (
        <Modal titulo="⚠ Duplicidad social detectada" onCerrar={() => setDuplicado(null)}>
          <p style={{ fontSize: 13, lineHeight: 1.5 }}>
            El menor <strong>{form.identificador}</strong> ya figura inscrito en otra nómina de la comuna.
            Según la normativa de San Joaquín <strong>no se niega el beneficio</strong>, pero debe justificar la situación.
            El registro quedará en estado <strong>OBSERVADO</strong> para revisión del Supervisor Municipal.
          </p>
          <ul style={{ fontSize: 12, color: 'var(--texto-2)' }}>
            {duplicado.map((c, i) => <li key={i}>{c.territorio} · {c.jjvv} · inscrito el {fechaHora(c.fecha_registro)} · {c.estado_entrega}</li>)}
          </ul>
          <AvisoError error={error} onCerrar={() => setError(null)} />
          <Campo etiqueta="Justificación social obligatoria *" ayuda={`${justificacion.trim().length}/20 caracteres mínimos`}>
            <textarea className="input" rows={3} value={justificacion} onChange={(e) => setJustificacion(e.target.value)}
              placeholder="Ej: Menor en acogida temporal con su abuela, quien reside en este territorio desde octubre." />
          </Campo>
          <div className="acciones">
            <button type="button" className="btn sec" onClick={() => setDuplicado(null)}>Cancelar</button>
            <button type="button" className="btn rojo" disabled={justificacion.trim().length < 20 || enviando} onClick={() => registrar(true)}>
              Registrar como OBSERVADO
            </button>
          </div>
        </Modal>
      )}

      {aEntregar && (
        <ModalEntrega
          beneficiario={aEntregar}
          onCerrar={() => setAEntregar(null)}
          onEntregado={(b) => {
            setAEntregar(null);
            setExito(`Entrega de ${b.nombres_menor} ${b.apellidos_menor} registrada (${b.metodo_entrega}) a las ${fechaHora(b.fecha_entrega)}.`);
            cargar(busqueda);
          }}
        />
      )}
    </>
  );
}
