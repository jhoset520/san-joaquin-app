import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { fechaHora } from '../utils/rut';
import { Aviso, AvisoError, Campo } from '../components/ui';

export default function Compras() {
  const anioActual = new Date().getFullYear();
  const [compras, setCompras] = useState([]);
  const [form, setForm] = useState({ anio: anioActual, tramo_edad: '0-3', cantidad: '', orden_compra: '', proveedor: '' });
  const [error, setError] = useState(null);
  const [exito, setExito] = useState('');

  const cargar = useCallback(() => api('/compras').then(setCompras).catch(setError), []);
  useEffect(() => { cargar(); }, [cargar]);

  async function registrar(e) {
    e.preventDefault();
    setError(null);
    try {
      await api('/compras', { method: 'POST', body: { ...form, cantidad: Number(form.cantidad) } });
      setExito(`Compra de ${form.cantidad} juguetes (${form.tramo_edad} años) registrada.`);
      setForm({ ...form, cantidad: '', orden_compra: '', proveedor: '' });
      cargar();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <section className="tarjeta">
      <h2>Compras de juguetes</h2>
      <p className="sub">Alimenta el indicador “juguetes comprados” y el stock por tramo del monitor ejecutivo</p>
      <div style={{ marginTop: 14 }}>
        <AvisoError error={error} onCerrar={() => setError(null)} />
        <Aviso tipo="exito" onCerrar={() => setExito('')}>{exito}</Aviso>
      </div>
      <form className="grid-form" onSubmit={registrar}>
        <Campo etiqueta="Campaña *">
          <input className="input" type="number" min={2020} max={2100} required value={form.anio} onChange={(e) => setForm({ ...form, anio: e.target.value })} />
        </Campo>
        <Campo etiqueta="Tramo de edad *">
          <select className="input" value={form.tramo_edad} onChange={(e) => setForm({ ...form, tramo_edad: e.target.value })}>
            <option value="0-3">0 a 3 años</option>
            <option value="4-7">4 a 7 años</option>
            <option value="8-10">8 a 10 años</option>
          </select>
        </Campo>
        <Campo etiqueta="Cantidad *">
          <input className="input" type="number" min={1} required value={form.cantidad} onChange={(e) => setForm({ ...form, cantidad: e.target.value })} />
        </Campo>
        <Campo etiqueta="Orden de compra (Mercado Público)">
          <input className="input" maxLength={60} value={form.orden_compra} placeholder="2404-55-LE26" onChange={(e) => setForm({ ...form, orden_compra: e.target.value })} />
        </Campo>
        <Campo etiqueta="Proveedor">
          <input className="input" maxLength={120} value={form.proveedor} onChange={(e) => setForm({ ...form, proveedor: e.target.value })} />
        </Campo>
        <button type="submit" className="btn">Registrar compra</button>
      </form>

      <div className="tabla-wrap" style={{ marginTop: 18 }}>
        <table className="tabla">
          <thead><tr><th>Campaña</th><th>Tramo</th><th className="num">Cantidad</th><th>Orden de compra</th><th>Proveedor</th><th>Registrado</th></tr></thead>
          <tbody>
            {compras.length === 0 && <tr><td colSpan={6} className="vacio">Sin compras registradas.</td></tr>}
            {compras.map((c) => (
              <tr key={c.id}>
                <td>{c.anio}</td><td>{c.tramo_edad}</td><td className="num">{c.cantidad}</td>
                <td>{c.orden_compra || '—'}</td><td>{c.proveedor || '—'}</td>
                <td><small>{c.registrado_por}<br />{fechaHora(c.fecha_registro)}</small></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
