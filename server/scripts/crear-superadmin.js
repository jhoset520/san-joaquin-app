// Crea la primera cuenta SUPER_ADMIN (no existe autoregistro, así que la
// cuenta inicial se aprovisiona desde la terminal del equipo de TI).
// Uso: npm run crear-admin -- admin@sanjoaquin.cl "Administrador DIDECO"
import bcrypt from 'bcryptjs';
import { crearDb } from '../src/db.js';
import { generarClaveTemporal } from '../src/lib/claves.js';

const [email, nombre = 'Administrador Municipal'] = process.argv.slice(2);
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Uso: npm run crear-admin -- <correo> ["Nombre"]');
  process.exit(1);
}

const db = crearDb(process.env.DATABASE_URL);
try {
  const clave = generarClaveTemporal();
  const hash = await bcrypt.hash(clave, 11);
  const { rows } = await db.query(
    `insert into usuarios (email, nombre, rol_codigo, password_hash, debe_cambiar_clave)
     values ($1, $2, 'SUPER_ADMIN', $3, true)
     on conflict (email) do nothing returning id`,
    [email.toLowerCase(), nombre, hash],
  );
  if (!rows[0]) {
    console.error(`Ya existe una cuenta con el correo ${email}`);
    process.exitCode = 1;
  } else {
    await db.query(
      `insert into bitacora_auditoria (usuario_id, rol_usuario, tipo_accion, detalles_operacion)
       values ('sistema', 'CLI', 'USUARIO_CREADO', $1::jsonb)`,
      [JSON.stringify({ nuevo_usuario: email.toLowerCase(), rol: 'SUPER_ADMIN', origen: 'script crear-superadmin' })],
    );
    console.log('Cuenta SUPER_ADMIN creada.');
    console.log(`  Correo:          ${email.toLowerCase()}`);
    console.log(`  Clave temporal:  ${clave}`);
    console.log('Al primer ingreso el sistema exigirá cambiarla.');
  }
} finally {
  await db.end();
}
