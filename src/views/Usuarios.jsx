import { useCallback, useEffect, useState } from 'react';
import { api, puede } from '../api';
import { fechaHora } from '../utils/rut';
import { Aviso, AvisoError, Campo, Modal } from '../components/ui';

const requiereJjvv = (rol) => rol && rol.permisos.includes('beneficiarios:ver_territorio') && !rol.permisos.includes('beneficiarios:ver_todos');

export default function Usuarios({ usuario }) {
  const [usuarios, setUsuarios] = useState([]);
  const [roles, setRoles] = useState([]);
  const [permisos, setPermisos] = useState([]);
  const [jjvvs, setJjvvs] = useState([]);
  const [form, setForm] = useState({ email: '', nombre: '', rol_codigo: 'REPRESENTANTE_JJVV', jjvv_id: '' });
  const [credencial, setCredencial] = useState(null);
  const [error, setError] = useState(null);
  const [exito, setExito] = useState('');
  const [nuevoRol, setNuevoRol] = useState({ codigo: '', nombre: '', descripcion: '', permisos: [] });

  const cargar = useCallback(async () => {
    try {
      const [u, r, j, p] = await Promise.all([api('/usuarios'), api('/roles'), api('/jjvv'), api('/roles/permisos')]);
      setUsuarios(u);
      setRoles(r);
      setJjvvs(j);
      setPermisos(p);
    } catch (err) {
      setError(err);
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- el estado se actualiza tras el await de la API
  useEffect(() => { cargar(); }, [cargar]);

  const rolSeleccionado = roles.find((r) => r.codigo === form.rol_codigo);

  async function crear(e) {
    e.preventDefault();
    setError(null);
    try {
      const r = await api('/usuarios', {
        method: 'POST',
        body: { ...form, jjvv_id: requiereJjvv(rolSeleccionado) ? Number(form.jjvv_id) : null },
      });
      setCredencial({ email: r.usuario.email, clave: r.clave_temporal, accion: 'creada' });
      setForm({ email: '', nombre: '', rol_codigo: form.rol_codigo, jjvv_id: '' });
      cargar();
    } catch (err) {
      setError(err);
    }
  }

  async function restablecer(u) {
    if (!window.confirm(`¿Generar una nueva contraseña temporal para ${u.email}? Sus sesiones abiertas se cerrarán.`)) return;
    try {
      const r = await api(`/usuarios/${u.id}/restablecer-clave`, { method: 'POST' });
      setCredencial({ email: u.email, clave: r.clave_temporal, accion: 'restablecida' });
      cargar();
    } catch (err) {
      setError(err);
    }
  }

  async function cambiarEstado(u) {
    try {
      await api(`/usuarios/${u.id}/estado`, { method: 'PATCH', body: { activo: !u.activo } });
      setExito(`Cuenta ${u.email} ${u.activo ? 'desactivada' : 'activada'}.`);
      cargar();
    } catch (err) {
      setError(err);
    }
  }

  async function crearRol(e) {
    e.preventDefault();
    setError(null);
    try {
      await api('/roles', { method: 'POST', body: { ...nuevoRol, codigo: nuevoRol.codigo.toUpperCase() } });
      setExito(`Rol ${nuevoRol.codigo.toUpperCase()} creado.`);
      setNuevoRol({ codigo: '', nombre: '', descripcion: '', permisos: [] });
      cargar();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <>
      <AvisoError error={error} onCerrar={() => setError(null)} />
      <Aviso tipo="exito" onCerrar={() => setExito('')}>{exito}</Aviso>

      <section className="tarjeta">
        <h2>Aprovisionamiento de cuentas</h2>
        <p className="sub">No existe autoregistro. El sistema genera una contraseña temporal que el usuario deberá cambiar en su primer ingreso.</p>
        <form className="grid-form" style={{ marginTop: 14 }} onSubmit={crear}>
          <Campo etiqueta="Correo institucional *">
            <input className="input" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="nombre@sanjoaquin.cl" />
          </Campo>
          <Campo etiqueta="Nombre completo *">
            <input className="input" required minLength={3} value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
          </Campo>
          <Campo etiqueta="Rol *">
            <select className="input" value={form.rol_codigo} onChange={(e) => setForm({ ...form, rol_codigo: e.target.value })}>
              {roles.map((r) => <option key={r.codigo} value={r.codigo}>{r.nombre} ({r.codigo})</option>)}
            </select>
          </Campo>
          {requiereJjvv(rolSeleccionado) && (
            <Campo etiqueta="Junta de Vecinos *">
              <select className="input" required value={form.jjvv_id} onChange={(e) => setForm({ ...form, jjvv_id: e.target.value })}>
                <option value="">Seleccione…</option>
                {jjvvs.map((j) => <option key={j.id} value={j.id}>{j.territorio_nombre} · {j.nombre}</option>)}
              </select>
            </Campo>
          )}
          <button type="submit" className="btn">Crear cuenta</button>
        </form>
      </section>

      <section className="tarjeta">
        <h3>Cuentas del sistema ({usuarios.length})</h3>
        <div className="tabla-wrap" style={{ marginTop: 10 }}>
          <table className="tabla">
            <thead><tr><th>Usuario</th><th>Rol</th><th>JJVV</th><th>Estado</th><th className="oculto-movil">Último acceso</th><th>Acciones</th></tr></thead>
            <tbody>
              {usuarios.map((u) => (
                <tr key={u.id}>
                  <td><strong>{u.nombre}</strong><br /><small>{u.email}</small></td>
                  <td><span className="badge b-morado">{u.rol_codigo}</span></td>
                  <td><small>{u.jjvv_nombre || '—'}</small></td>
                  <td>
                    <span className={`badge ${u.activo ? 'b-verde' : 'b-gris'}`}>{u.activo ? 'Activa' : 'Inactiva'}</span>
                    {u.debe_cambiar_clave && <><br /><span className="badge b-naranjo">Clave temporal</span></>}
                    {u.bloqueado && <><br /><span className="badge b-rojo">Bloqueada</span></>}
                  </td>
                  <td className="oculto-movil"><small>{fechaHora(u.ultimo_acceso)}</small></td>
                  <td>
                    {u.id !== usuario.id && (
                      <div className="filtros">
                        <button type="button" className="btn sec peq" onClick={() => restablecer(u)}>Restablecer clave</button>
                        <button type="button" className={`btn peq ${u.activo ? 'rojo' : 'verde'}`} onClick={() => cambiarEstado(u)}>{u.activo ? 'Desactivar' : 'Activar'}</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="tarjeta">
        <h3>Roles y permisos (RBAC extensible)</h3>
        <p className="sub">Los roles nuevos (ej. Representante Jardín Infantil, Club Deportivo) se crean sin modificar el código</p>
        <div className="tabla-wrap" style={{ marginTop: 10 }}>
          <table className="tabla">
            <thead><tr><th>Rol</th><th>Permisos</th></tr></thead>
            <tbody>
              {roles.map((r) => (
                <tr key={r.codigo}>
                  <td><strong>{r.nombre}</strong><br /><small>{r.codigo}{r.es_sistema && ' · base'}</small></td>
                  <td>{r.permisos.map((p) => <span key={p} className="badge b-gris" style={{ margin: 2 }}>{p}</span>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {puede(usuario, 'roles:gestionar') && (
          <form onSubmit={crearRol} style={{ marginTop: 18 }}>
            <h3 style={{ fontSize: 14 }}>Nuevo rol</h3>
            <div className="grid-form" style={{ margin: '10px 0' }}>
              <Campo etiqueta="Código *" ayuda="MAYÚSCULAS_Y_GUION_BAJO">
                <input className="input" required pattern="[A-Za-z_]{3,40}" value={nuevoRol.codigo} placeholder="REPRESENTANTE_JARDIN" onChange={(e) => setNuevoRol({ ...nuevoRol, codigo: e.target.value.toUpperCase() })} />
              </Campo>
              <Campo etiqueta="Nombre *">
                <input className="input" required minLength={3} value={nuevoRol.nombre} placeholder="Representante Jardín Infantil" onChange={(e) => setNuevoRol({ ...nuevoRol, nombre: e.target.value })} />
              </Campo>
              <Campo etiqueta="Descripción">
                <input className="input" value={nuevoRol.descripcion} onChange={(e) => setNuevoRol({ ...nuevoRol, descripcion: e.target.value })} />
              </Campo>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 6 }}>
              {permisos.map((p) => (
                <label key={p.codigo} className="check">
                  <input
                    type="checkbox" checked={nuevoRol.permisos.includes(p.codigo)}
                    onChange={(e) => setNuevoRol({
                      ...nuevoRol,
                      permisos: e.target.checked ? [...nuevoRol.permisos, p.codigo] : nuevoRol.permisos.filter((x) => x !== p.codigo),
                    })}
                  />
                  <span><strong>{p.codigo}</strong><br /><small>{p.descripcion}</small></span>
                </label>
              ))}
            </div>
            <div className="acciones"><button type="submit" className="btn" disabled={nuevoRol.permisos.length === 0}>Crear rol</button></div>
          </form>
        )}
      </section>

      {credencial && (
        <Modal titulo={`Contraseña ${credencial.accion}`} onCerrar={() => setCredencial(null)}>
          <p style={{ fontSize: 13 }}>Entregue esta contraseña temporal a <strong>{credencial.email}</strong> por un canal seguro. <strong>No se volverá a mostrar.</strong> Al ingresar, el sistema le exigirá cambiarla.</p>
          <div className="clave-temporal">{credencial.clave}</div>
          <div className="acciones">
            <button type="button" className="btn sec" onClick={() => navigator.clipboard?.writeText(credencial.clave)}>Copiar</button>
            <button type="button" className="btn" onClick={() => setCredencial(null)}>Listo</button>
          </div>
        </Modal>
      )}
    </>
  );
}
