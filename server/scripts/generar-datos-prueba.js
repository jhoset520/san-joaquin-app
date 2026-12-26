// Genera db/datos_prueba.sql (DML): cuentas de prueba, compras y
// beneficiarios ficticios con RUT válidos (Módulo 11).
// Uso: node scripts/generar-datos-prueba.js
import { writeFile } from 'node:fs/promises';
import bcrypt from 'bcryptjs';
import { calcularDv } from '../src/lib/rut.js';

const CLAVE_DEMO = 'Local#Dev2026';
const CLAVE_TEMPORAL = 'Cambiar#Dev2026';
const hash = bcrypt.hashSync(CLAVE_DEMO, 11);
const hashTemp = bcrypt.hashSync(CLAVE_TEMPORAL, 11);
const q = (v) => (v === null ? 'null' : `'${String(v).replace(/'/g, "''")}'`);

const cuentas = [
  ['admin@sanjoaquin.cl', 'Administrador DIDECO', 'SUPER_ADMIN', null, false],
  ['supervisor@sanjoaquin.cl', 'Supervisora Municipal', 'SUPERVISOR_MUNI', null, false],
  ['jjvv1@sanjoaquin.cl', 'Dirigenta JJVV Territorio 1', 'REPRESENTANTE_JJVV', 1, false],
  ['jjvv2@sanjoaquin.cl', 'Dirigente JJVV Territorio 2', 'REPRESENTANTE_JJVV', 2, false],
  ['nuevo@sanjoaquin.cl', 'Dirigente recién creado', 'REPRESENTANTE_JJVV', 3, true],
];

const NOMBRES = ['Mateo', 'Sofía', 'Agustín', 'Emilia', 'Benjamín', 'Isidora', 'Tomás', 'Josefa', 'Lucas', 'Florencia'];
const APELLIDOS = ['González', 'Muñoz', 'Rojas', 'Díaz', 'Pérez', 'Soto', 'Contreras', 'Silva', 'Martínez', 'Sepúlveda'];

const filas = [];
for (let g = 1; g <= 120; g++) {
  const cuerpo = String(24000000 + g * 7919);
  const tutor = String(12000000 + g * 3571);
  const territorio = (g % 7) + 1;
  const entregado = g % 5 < 2;
  const desfaseAnio = [0, 0, 1, 2][g % 4]; // historial de 3 campañas para la proyección
  filas.push(`  ('RUT', ${q(`${cuerpo}-${calcularDv(cuerpo)}`)}, ${q(NOMBRES[g % 10])}, ${q(`${APELLIDOS[(g * 3) % 10]} ${APELLIDOS[(g * 7) % 10]}`)}, `
    + `current_date - ${200 + ((g * 97) % 3500)}, ${q(g % 2 ? 'Femenino' : 'Masculino')}, ${territorio}, ${territorio}, `
    + `${q(`${tutor}-${calcularDv(tutor)}`)}, ${q(`Tutor ${APELLIDOS[g % 10]}`)}, ${q(entregado ? 'Entregado' : 'Pendiente')}, `
    + `make_timestamptz(extract(year from current_date)::int - ${desfaseAnio}, 11, ${1 + (g % 25)}, 12, 0, 0, 'America/Santiago'), 'carga_inicial', `
    + `${entregado ? "'QR'" : 'null'}, ${entregado ? `make_timestamptz(extract(year from current_date)::int - ${desfaseAnio}, 12, 20, 11, 0, 0, 'America/Santiago')` : 'null'}, ${entregado})`);
}

const sql = `-- =====================================================================
-- DATOS DE PRUEBA (DML) — ejecutar DESPUÉS de schema.sql
-- Generado por server/scripts/generar-datos-prueba.js
--
-- Cuentas de prueba (contraseña):
${cuentas.map(([e, , r, , t]) => `--   ${r.padEnd(20)} ${e.padEnd(28)} ${t ? `${CLAVE_TEMPORAL} (temporal: exige cambio)` : CLAVE_DEMO}`).join('\n')}
--
-- Solo para desarrollo local: no cargue estas cuentas en producción.
-- Idempotente: no duplica datos si se ejecuta más de una vez.
-- =====================================================================
begin;

insert into usuarios (email, nombre, rol_codigo, jjvv_id, password_hash, debe_cambiar_clave) values
${cuentas.map(([e, n, r, j, t]) => `  (${q(e)}, ${q(n)}, ${q(r)}, ${j ?? 'null'}, ${q(t ? hashTemp : hash)}, ${t})`).join(',\n')}
on conflict (email) do nothing;

insert into compras_juguetes (anio, tramo_edad, cantidad, orden_compra, proveedor, registrado_por)
select extract(year from current_date)::int, t.tramo, t.cantidad, t.oc, 'Proveedor de prueba S.A.', 'carga_inicial'
  from (values ('0-3', 40, 'OC-PRUEBA-01'), ('4-7', 60, 'OC-PRUEBA-02'), ('8-10', 30, 'OC-PRUEBA-03')) as t(tramo, cantidad, oc)
 where not exists (select 1 from compras_juguetes where orden_compra like 'OC-PRUEBA-%');

insert into beneficiarios (tipo_identificacion, rut_menor, nombres_menor, apellidos_menor, fecha_nacimiento, sexo,
  territorio_id, jjvv_id, rut_tutor, nombre_tutor, estado_entrega, fecha_registro, registrado_por,
  metodo_entrega, fecha_entrega, tutor_escaneado_qr)
select * from (values
${filas.join(',\n')}
) as v
where not exists (select 1 from beneficiarios where registrado_por = 'carga_inicial');

commit;
`;

await writeFile(new URL('../db/datos_prueba.sql', import.meta.url), sql);
console.log('db/datos_prueba.sql generado');
