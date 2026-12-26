import { lazy, Suspense, useCallback, useState } from 'react';
import { api } from '../api';
import { extraerRunCedula, formatearRut, normalizarRut, validarRut } from '../utils/rut';
// ZXing (~500 KB) se descarga sólo al abrir el escáner
const EscanerCedula = lazy(() => import('./EscanerCedula'));
import { Aviso, AvisoError, Campo, Modal } from './ui';

export default function ModalEntrega({ beneficiario: b, onCerrar, onEntregado }) {
  const [metodo, setMetodo] = useState(b.tutor_sin_run ? 'SUBSIDIARIO' : 'QR');
  const [codigo, setCodigo] = useState('');
  const [rutManual, setRutManual] = useState('');
  const [observacion, setObservacion] = useState('');
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const onLeido = useCallback((texto) => setCodigo(texto), []);
  const runLeido = extraerRunCedula(codigo);
  const tutor = b.rut_tutor ? normalizarRut(b.rut_tutor) : null;
  const coincide = runLeido && (!tutor || runLeido === tutor);

  const listo = {
    QR: Boolean(coincide),
    MANUAL: validarRut(rutManual) && observacion.trim().length >= 10 && (!tutor || normalizarRut(rutManual) === tutor),
    SUBSIDIARIO: observacion.trim().length >= 20,
  }[metodo];

  function cambiarMetodo(m) {
    setMetodo(m);
    setError(null);
    setObservacion('');
  }

  async function confirmar() {
    setError(null);
    setEnviando(true);
    const body = {
      QR: { metodo, codigo_leido: codigo },
      MANUAL: { metodo, rut_verificado: rutManual, observacion: observacion.trim() },
      SUBSIDIARIO: { metodo, observacion: observacion.trim() },
    }[metodo];
    try {
      const r = await api(`/beneficiarios/${b.id}/entrega`, { method: 'POST', body });
      onEntregado(r);
    } catch (err) {
      setError(err);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal titulo="Entrega de juguete en terreno" onCerrar={onCerrar}>
      <p style={{ fontSize: 13, margin: '0 0 12px' }}>
        <strong>{b.nombres_menor} {b.apellidos_menor}</strong> ({b.rut_menor})<br />
        Tutor registrado: {b.nombre_tutor || 'sin nombre'} · {tutor || 'sin RUN registrado'}
        {b.tutor_sin_run && <span className="badge b-naranjo" style={{ marginLeft: 6 }}>Tutor sin RUN nacional</span>}
      </p>

      <div className="metodos" role="tablist">
        {[['QR', '📷 Escanear cédula'], ['MANUAL', '⌨️ Validación manual'], ['SUBSIDIARIO', '🤝 Retiro subsidiario']].map(([m, t]) => (
          <button key={m} type="button" role="tab" aria-selected={metodo === m} className={`metodo ${metodo === m ? 'activo' : ''}`} onClick={() => cambiarMetodo(m)}>{t}</button>
        ))}
      </div>

      <AvisoError error={error} onCerrar={() => setError(null)} />

      {metodo === 'QR' && (
        codigo ? (
          <div>
            {coincide ? (
              <Aviso tipo="exito">✔ Cédula leída: RUN {runLeido}{tutor && ' — coincide con el tutor registrado'}</Aviso>
            ) : (
              <Aviso tipo="error">
                {runLeido
                  ? `El RUN de la cédula (${runLeido}) no coincide con el tutor registrado (${tutor}). Si retira otra persona use "Retiro subsidiario".`
                  : 'El código leído no contiene un RUN válido de cédula chilena.'}
              </Aviso>
            )}
            <button type="button" className="btn sec peq" onClick={() => setCodigo('')}>Escanear de nuevo</button>
          </div>
        ) : (
          <Suspense fallback={<p style={{ fontSize: 12 }}>Cargando lector de cédula…</p>}>
            <EscanerCedula onLeido={onLeido} />
          </Suspense>
        )
      )}

      {metodo === 'MANUAL' && (
        <div style={{ display: 'grid', gap: 12 }}>
          <Aviso tipo="alerta">Use esta opción sólo si la cámara no logra leer la cédula. Queda registrada en la bitácora como validación manual.</Aviso>
          <Campo etiqueta="RUN de la cédula exhibida *" error={rutManual && !validarRut(rutManual) ? 'RUN inválido (Módulo 11)' : tutor && validarRut(rutManual) && normalizarRut(rutManual) !== tutor ? 'No coincide con el tutor registrado' : null}>
            <input className="input" value={rutManual} maxLength={12} placeholder="12.345.678-5" onChange={(e) => setRutManual(formatearRut(e.target.value))} />
          </Campo>
          <Campo etiqueta="Motivo de la validación manual *" ayuda={`${observacion.trim().length}/10 caracteres mínimos`}>
            <textarea className="input" rows={2} value={observacion} onChange={(e) => setObservacion(e.target.value)} placeholder="Ej: Cédula con QR dañado, se verifica visualmente RUN y fotografía" />
          </Campo>
        </div>
      )}

      {metodo === 'SUBSIDIARIO' && (
        <div style={{ display: 'grid', gap: 12 }}>
          <Aviso tipo="alerta">
            Protocolo para tutores sin RUN nacional: usted, como representante de la JJVV, asume la entrega como custodio y queda registrado como responsable.
          </Aviso>
          <Campo etiqueta="Observación fundamentada *" ayuda={`${observacion.trim().length}/20 caracteres mínimos`}>
            <textarea className="input" rows={3} value={observacion} onChange={(e) => setObservacion(e.target.value)} placeholder="Ej: Tutora extranjera en trámite de residencia, sin RUN. Exhibe pasaporte N° ... La dirigenta recibe el juguete y lo entrega en el domicilio." />
          </Campo>
        </div>
      )}

      <div className="acciones">
        <button type="button" className="btn sec" onClick={onCerrar}>Cancelar</button>
        <button type="button" className={`btn ${metodo === 'SUBSIDIARIO' ? 'naranjo' : 'verde'}`} disabled={!listo || enviando} onClick={confirmar}>
          {enviando ? 'Registrando…' : 'Confirmar entrega'}
        </button>
      </div>
    </Modal>
  );
}
