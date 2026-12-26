import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';

function mensajeCamara(err) {
  if (!window.isSecureContext) return 'La cámara requiere HTTPS. Abra el sistema desde su URL pública segura.';
  switch (err?.name) {
    case 'NotAllowedError': return 'Permiso de cámara denegado. Habilítelo en el navegador (ícono del candado) y reintente.';
    case 'NotFoundError':
    case 'OverconstrainedError': return 'No se detectó una cámara en este dispositivo.';
    case 'NotReadableError': return 'La cámara está siendo usada por otra aplicación.';
    default: return 'No se pudo iniciar la cámara.';
  }
}

/**
 * Lee el código QR (cédula nueva) o PDF417 (cédula antigua) del carnet
 * chileno usando la cámara trasera. Llama a onLeido(texto) una sola vez.
 */
export default function EscanerCedula({ onLeido }) {
  const videoRef = useRef(null);
  const onLeidoRef = useRef(onLeido);
  const [estado, setEstado] = useState('iniciando');
  const [error, setError] = useState('');
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    onLeidoRef.current = onLeido;
  }, [onLeido]);

  useEffect(() => {
    let controles = null;
    let terminado = false;
    const hints = new Map([
      [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.QR_CODE, BarcodeFormat.PDF_417]],
      [DecodeHintType.TRY_HARDER, true],
    ]);
    const lector = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150 });

    lector.decodeFromConstraints(
      { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } } },
      videoRef.current,
      (resultado, _err, ctrl) => {
        if (resultado && !terminado) {
          terminado = true;
          ctrl.stop();
          navigator.vibrate?.(120);
          onLeidoRef.current(resultado.getText());
        }
      },
    ).then((c) => {
      if (terminado) c.stop();
      else {
        controles = c;
        setEstado('activo');
      }
    }).catch((err) => {
      if (!terminado) {
        setEstado('error');
        setError(mensajeCamara(err));
      }
    });

    return () => {
      terminado = true;
      controles?.stop();
    };
  }, [intento]);

  return (
    <div style={{ background: '#1e1e2f', borderRadius: 12, padding: 14, color: '#fff', textAlign: 'center' }}>
      <div className="visor">
        <video ref={videoRef} muted playsInline />
        <div className="guia" />
      </div>
      {estado === 'iniciando' && <p style={{ fontSize: 12, color: '#90caf9', margin: 0 }}>Iniciando cámara…</p>}
      {estado === 'activo' && <p style={{ fontSize: 12, color: '#90caf9', margin: 0 }}>Apunte al código QR (cédula nueva) o al código del reverso (cédula antigua)</p>}
      {estado === 'error' && (
        <div>
          <p style={{ fontSize: 12, color: '#ffab91', margin: '0 0 8px' }}>⚠ {error}</p>
          <button type="button" className="btn sec peq" onClick={() => { setEstado('iniciando'); setIntento((n) => n + 1); }}>
            Reintentar
          </button>
        </div>
      )}
    </div>
  );
}
