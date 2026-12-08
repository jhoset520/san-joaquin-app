import { useEffect } from 'react';

export function Aviso({ tipo = 'info', children, onCerrar }) {
  if (!children) return null;
  return (
    <div className={`aviso ${tipo}`} role={tipo === 'error' ? 'alert' : 'status'}>
      <div>{children}</div>
      {onCerrar && <button type="button" onClick={onCerrar} aria-label="Cerrar aviso">✕</button>}
    </div>
  );
}

/** Muestra el mensaje de un ApiError y, si viene, el detalle por campo. */
export function AvisoError({ error, onCerrar }) {
  if (!error) return null;
  const detalles = error.datos?.detalles;
  return (
    <Aviso tipo="error" onCerrar={onCerrar}>
      {error.message}
      {Array.isArray(detalles) && detalles.length > 0 && (
        <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontWeight: 500 }}>
          {detalles.map((d, i) => <li key={i}>{d.mensaje}</li>)}
        </ul>
      )}
    </Aviso>
  );
}

export function Campo({ etiqueta, ayuda, error, children }) {
  return (
    <label className="campo">
      <span>{etiqueta}</span>
      {children}
      {(error || ayuda) && <div className={`ayuda ${error ? 'error' : ''}`}>{error || ayuda}</div>}
    </label>
  );
}

export function Modal({ titulo, children, onCerrar, ancho = 520 }) {
  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && onCerrar?.();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onCerrar]);
  return (
    <div className="modal-fondo" onMouseDown={(e) => e.target === e.currentTarget && onCerrar?.()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={titulo} style={{ maxWidth: ancho }}>
        <h3>{titulo}</h3>
        {children}
      </div>
    </div>
  );
}

export function Kpi({ titulo, valor, detalle, color }) {
  return (
    <div className="kpi" style={{ '--c': color }}>
      <span>{titulo}</span>
      <strong>{valor}</strong>
      {detalle && <small>{detalle}</small>}
    </div>
  );
}

export function Barra({ valor, max, color }) {
  const pct = max > 0 ? Math.min(100, Math.round((valor / max) * 100)) : 0;
  return (
    <div className="barra" title={`${pct}%`}>
      <div style={{ width: `${pct}%`, background: color }} />
    </div>
  );
}

export function BadgeRegistro({ b }) {
  if (b.estado_registro !== 'OBSERVADO') return <span className="badge b-verde">REGULAR</span>;
  if (b.revision_resultado === 'VALIDADO') return <span className="badge b-morado">OBSERVADO · VALIDADO</span>;
  if (b.revision_resultado === 'RECHAZADO') return <span className="badge b-gris">OBSERVADO · RECHAZADO</span>;
  return <span className="badge b-rojo">OBSERVADO</span>;
}

export function BadgeEntrega({ estado }) {
  const clase = { Entregado: 'b-verde', Pendiente: 'b-naranjo', Anulado: 'b-gris' }[estado] || 'b-gris';
  return <span className={`badge ${clase}`}>{estado}</span>;
}

export function Encabezado({ usuario, onSalir }) {
  return (
    <>
      <div className="franja" />
      <header className="encabezado">
        <div className="encabezado-in">
          <div className="marca">
            <div className="logo">SJ</div>
            <div>
              <h1>Municipalidad de San Joaquín</h1>
              {usuario ? (
                <p>
                  {usuario.nombre} · <span className="chip-rol">{usuario.rol_nombre}</span>
                  {usuario.jjvv_nombre && <> · {usuario.jjvv_nombre}</>}
                </p>
              ) : (
                <p>Sistema de Gestión y Trazabilidad de Beneficios · DIDECO</p>
              )}
            </div>
          </div>
          {onSalir && <button type="button" className="btn rojo peq" onClick={onSalir}>Cerrar sesión</button>}
        </div>
      </header>
    </>
  );
}
