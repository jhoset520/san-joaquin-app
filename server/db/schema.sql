-- =====================================================================
-- Sistema Municipal de Gestión y Trazabilidad de Beneficios
-- Ilustre Municipalidad de San Joaquín — Migración EV3 (idempotente)
--
-- Se puede ejecutar varias veces sin perder datos:
--   * Crea las tablas que faltan y agrega columnas nuevas a las existentes
--     (beneficiarios, bitacora_auditoria) sin borrar registros.
--   * Elimina la restricción UNIQUE sobre rut_menor: la regla de negocio
--     de "Duplicidad Social" exige permitir el duplicado justificado
--     (estado OBSERVADO) en lugar de bloquearlo.
--   * Deja la bitácora de auditoría inmutable (sin UPDATE/DELETE/TRUNCATE)
--     y encadenada con hash SHA-256 para detectar manipulaciones.
--   * Activa RLS sin políticas y revoca permisos a los roles públicos de
--     Supabase: la única vía de acceso a los datos es la API REST.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. RBAC extensible: roles, permisos y su relación
-- ---------------------------------------------------------------------
create table if not exists roles (
  codigo      text primary key check (codigo ~ '^[A-Z_]{3,40}$'),
  nombre      text not null,
  descripcion text,
  es_sistema  boolean not null default false,
  creado_en   timestamptz not null default now()
);

create table if not exists permisos (
  codigo      text primary key,
  descripcion text not null
);

create table if not exists rol_permisos (
  rol_codigo     text not null references roles(codigo) on delete cascade,
  permiso_codigo text not null references permisos(codigo) on delete cascade,
  primary key (rol_codigo, permiso_codigo)
);

insert into permisos (codigo, descripcion) values
  ('usuarios:gestionar',       'Crear cuentas, restablecer claves y activar/desactivar usuarios'),
  ('roles:gestionar',          'Crear nuevos roles y asignarles permisos'),
  ('beneficiarios:registrar',  'Inscribir beneficiarios (RUT o IPE)'),
  ('beneficiarios:ver_territorio', 'Ver beneficiarios de la propia JJVV'),
  ('beneficiarios:ver_todos',  'Ver beneficiarios de toda la comuna'),
  ('beneficiarios:revisar',    'Resolver la bandeja de duplicados OBSERVADOS'),
  ('entregas:registrar',       'Registrar entregas en terreno (QR, manual o subsidiaria)'),
  ('entregas:revertir',        'Revertir una entrega registrada por error'),
  ('dashboard:ver',            'Ver el monitor ejecutivo y la analítica'),
  ('auditoria:ver',            'Consultar y verificar la bitácora de auditoría'),
  ('reportes:exportar',        'Exportar reportes para Contraloría y Mercado Público'),
  ('compras:gestionar',        'Registrar compras de juguetes (órdenes de Mercado Público)')
on conflict (codigo) do update set descripcion = excluded.descripcion;

insert into roles (codigo, nombre, descripcion, es_sistema) values
  ('SUPER_ADMIN',        'Administrador Municipal',       'Control total del sistema (DIDECO)', true),
  ('SUPERVISOR_MUNI',    'Supervisor Municipal',          'Supervisión comunal, aprovisionamiento de cuentas y auditoría', true),
  ('REPRESENTANTE_JJVV', 'Representante Junta de Vecinos', 'Inscripción y entrega en terreno de su JJVV', true)
on conflict (codigo) do nothing;

-- SUPER_ADMIN: todos los permisos
insert into rol_permisos (rol_codigo, permiso_codigo)
select 'SUPER_ADMIN', codigo from permisos
on conflict do nothing;

insert into rol_permisos (rol_codigo, permiso_codigo) values
  ('SUPERVISOR_MUNI', 'usuarios:gestionar'),
  ('SUPERVISOR_MUNI', 'beneficiarios:ver_todos'),
  ('SUPERVISOR_MUNI', 'beneficiarios:revisar'),
  ('SUPERVISOR_MUNI', 'entregas:revertir'),
  ('SUPERVISOR_MUNI', 'dashboard:ver'),
  ('SUPERVISOR_MUNI', 'auditoria:ver'),
  ('SUPERVISOR_MUNI', 'reportes:exportar'),
  ('SUPERVISOR_MUNI', 'compras:gestionar'),
  ('REPRESENTANTE_JJVV', 'beneficiarios:registrar'),
  ('REPRESENTANTE_JJVV', 'beneficiarios:ver_territorio'),
  ('REPRESENTANTE_JJVV', 'entregas:registrar')
on conflict do nothing;

-- ---------------------------------------------------------------------
-- 2. Territorios (7) y Juntas de Vecinos
-- ---------------------------------------------------------------------
create table if not exists territorios (
  id     smallint primary key,
  nombre text not null
);

insert into territorios (id, nombre)
select g, 'Territorio ' || g from generate_series(1, 7) g
on conflict (id) do nothing;

create table if not exists jjvv (
  id           serial primary key,
  nombre       text not null,
  territorio_id smallint not null references territorios(id),
  activa       boolean not null default true
);

-- Una JJVV inicial por territorio (los nombres reales se editan en la tabla)
insert into jjvv (id, nombre, territorio_id)
select g, 'Junta de Vecinos Territorio ' || g, g from generate_series(1, 7) g
on conflict (id) do nothing;
select setval(pg_get_serial_sequence('jjvv', 'id'), greatest((select max(id) from jjvv), 1));

-- ---------------------------------------------------------------------
-- 3. Usuarios (sin autoregistro: solo se crean desde la API por un
--    usuario con permiso usuarios:gestionar)
-- ---------------------------------------------------------------------
create table if not exists usuarios (
  id                   uuid primary key default gen_random_uuid(),
  email                text not null unique check (email = lower(email)),
  nombre               text not null,
  rol_codigo           text not null references roles(codigo),
  jjvv_id              integer references jjvv(id),
  password_hash        text not null,
  debe_cambiar_clave   boolean not null default true,
  activo               boolean not null default true,
  intentos_fallidos    integer not null default 0,
  bloqueado_hasta      timestamptz,
  token_version        integer not null default 0,
  ultimo_acceso        timestamptz,
  clave_actualizada_en timestamptz,
  creado_por           uuid references usuarios(id),
  creado_en            timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 4. Beneficiarios (se conserva la tabla existente y se amplía)
-- ---------------------------------------------------------------------
create table if not exists beneficiarios (
  id                      bigserial primary key,
  tipo_identificacion     text not null default 'RUT',
  rut_menor               text not null,
  nombres_menor           text not null,
  apellidos_menor         text not null,
  fecha_nacimiento        date not null,
  sexo                    text not null,
  territorio_id           integer,
  jjvv_id                 integer,
  rut_tutor               text,
  nombre_tutor            text,
  estado_entrega          text not null default 'Pendiente',
  estado_registro         text not null default 'REGULAR',
  justificacion_duplicado text,
  fecha_registro          timestamptz not null default now(),
  tutor_escaneado_qr      boolean not null default false,
  retiro_subsidiario      boolean not null default false,
  observacion_retiro      text
);

alter table beneficiarios add column if not exists tutor_sin_run       boolean not null default false;
alter table beneficiarios add column if not exists registrado_por      text;
alter table beneficiarios add column if not exists metodo_entrega      text;
alter table beneficiarios add column if not exists rut_retira          text;
alter table beneficiarios add column if not exists fecha_entrega       timestamptz;
alter table beneficiarios add column if not exists entregado_por       text;
alter table beneficiarios add column if not exists revision_resultado  text;
alter table beneficiarios add column if not exists revision_comentario text;
alter table beneficiarios add column if not exists revisado_por        text;
alter table beneficiarios add column if not exists fecha_revision      timestamptz;

-- Bases heredadas de la versión anterior (Supabase Auth) tenían registrado_por uuid con FK a auth.users.
-- La API guarda el correo del usuario que registra, por lo que la columna debe ser text.
do $$
declare r record;
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'beneficiarios'
                and column_name = 'registrado_por' and data_type <> 'text') then
    for r in select c.conname from pg_constraint c
               join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
              where c.conrelid = 'beneficiarios'::regclass and c.contype = 'f' and a.attname = 'registrado_por'
    loop
      execute format('alter table beneficiarios drop constraint %I', r.conname);
    end loop;
    alter table beneficiarios alter column registrado_por type text using registrado_por::text;
  end if;
  -- La app anterior también enlazaba jjvv_id a la tabla legada juntas_vecinos; el modelo actual usa jjvv (fk_benef_jjvv).
  for r in select c.conname from pg_constraint c
            where c.conrelid = 'beneficiarios'::regclass and c.contype = 'f'
              and c.confrelid::regclass::text in ('juntas_vecinos', 'public.juntas_vecinos')
  loop
    execute format('alter table beneficiarios drop constraint %I', r.conname);
  end loop;
end $$;

-- La versión anterior exigía RUN y nombre del tutor; el modelo actual admite tutores sin RUN
-- nacional (retiro subsidiario) y el nombre es opcional. DROP NOT NULL es idempotente.
alter table beneficiarios alter column rut_tutor    drop not null;
alter table beneficiarios alter column nombre_tutor drop not null;

-- Defaults en el servidor de BD (la versión anterior los fijaba el navegador)
alter table beneficiarios alter column fecha_registro      set default now();
alter table beneficiarios alter column estado_entrega      set default 'Pendiente';
alter table beneficiarios alter column estado_registro     set default 'REGULAR';
alter table beneficiarios alter column tipo_identificacion set default 'RUT';
alter table beneficiarios alter column tutor_escaneado_qr  set default false;
alter table beneficiarios alter column retiro_subsidiario  set default false;

-- Normaliza registros antiguos
update beneficiarios set fecha_registro  = now()       where fecha_registro is null;
update beneficiarios set estado_entrega  = 'Pendiente' where estado_entrega is null;
update beneficiarios set estado_registro = 'REGULAR'   where estado_registro is null;
update beneficiarios set tipo_identificacion = 'RUT'   where tipo_identificacion is null;
update beneficiarios set tutor_escaneado_qr = false    where tutor_escaneado_qr is null;
update beneficiarios set retiro_subsidiario = false    where retiro_subsidiario is null;
update beneficiarios b set territorio_id = j.territorio_id
  from jjvv j where b.jjvv_id = j.id and b.territorio_id is null;

-- Quita cualquier UNIQUE sobre beneficiarios (salvo la PK): bloqueaba la
-- regla de Duplicidad Social. El control de duplicados lo hace la API.
do $$
declare r record;
begin
  for r in select conname from pg_constraint
           where conrelid = 'beneficiarios'::regclass and contype = 'u' loop
    execute format('alter table beneficiarios drop constraint %I', r.conname);
  end loop;
  for r in select i.relname as indexname
           from pg_index x
           join pg_class i on i.oid = x.indexrelid
           where x.indrelid = 'beneficiarios'::regclass and x.indisunique and not x.indisprimary loop
    execute format('drop index if exists %I', r.indexname);
  end loop;
end $$;

create index if not exists idx_benef_identificador on beneficiarios (upper(rut_menor));
create index if not exists idx_benef_jjvv          on beneficiarios (jjvv_id);
create index if not exists idx_benef_territorio    on beneficiarios (territorio_id);
create index if not exists idx_benef_estado        on beneficiarios (estado_registro, estado_entrega);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'chk_benef_tipo_identificacion') then
    alter table beneficiarios add constraint chk_benef_tipo_identificacion
      check (tipo_identificacion in ('RUT', 'IPE')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chk_benef_estado_entrega') then
    alter table beneficiarios add constraint chk_benef_estado_entrega
      check (estado_entrega in ('Pendiente', 'Entregado', 'Anulado')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chk_benef_estado_registro') then
    alter table beneficiarios add constraint chk_benef_estado_registro
      check (estado_registro in ('REGULAR', 'OBSERVADO')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chk_benef_observado_justificado') then
    alter table beneficiarios add constraint chk_benef_observado_justificado
      check (estado_registro <> 'OBSERVADO' or length(coalesce(justificacion_duplicado, '')) > 0) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chk_benef_sexo') then
    alter table beneficiarios add constraint chk_benef_sexo
      check (sexo in ('Masculino', 'Femenino')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'fk_benef_jjvv') then
    alter table beneficiarios add constraint fk_benef_jjvv
      foreign key (jjvv_id) references jjvv(id) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'fk_benef_territorio') then
    alter table beneficiarios add constraint fk_benef_territorio
      foreign key (territorio_id) references territorios(id) not valid;
  end if;
end $$;

-- Tramo etario oficial (0-3, 4-7, 8-10) a una fecha de corte
create or replace function tramo_edad(fn date, corte date default current_date)
returns text language sql stable as $$
  select case
    when fn is null then 'SIN_DATO'
    when date_part('year', age(corte, fn)) <= 3  then '0-3'
    when date_part('year', age(corte, fn)) <= 7  then '4-7'
    when date_part('year', age(corte, fn)) <= 10 then '8-10'
    else 'FUERA_RANGO'
  end
$$;

-- ---------------------------------------------------------------------
-- 5. Compras de juguetes (para "juguetes comprados" y proyección)
-- ---------------------------------------------------------------------
create table if not exists compras_juguetes (
  id             serial primary key,
  anio           integer not null check (anio between 2020 and 2100),
  tramo_edad     text not null check (tramo_edad in ('0-3', '4-7', '8-10')),
  cantidad       integer not null check (cantidad > 0),
  orden_compra   text,
  proveedor      text,
  registrado_por text not null,
  fecha_registro timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 6. Bitácora de auditoría (documento JSONB desestructurado) inmutable
--    y encadenada por hash SHA-256
-- ---------------------------------------------------------------------
create table if not exists bitacora_auditoria (
  id                  bigserial primary key,
  fecha_evento        timestamptz not null default now(),
  usuario_id          text,
  rol_usuario         text,
  tipo_accion         text not null,
  beneficiario_id     bigint,
  identificador_menor text,
  detalles_operacion  jsonb not null default '{}'::jsonb
);

alter table bitacora_auditoria add column if not exists ip          text;
alter table bitacora_auditoria add column if not exists hash_previo text;
alter table bitacora_auditoria add column if not exists hash        text;
alter table bitacora_auditoria alter column fecha_evento set default now();

create index if not exists idx_bitacora_fecha on bitacora_auditoria (fecha_evento desc);
create index if not exists idx_bitacora_tipo  on bitacora_auditoria (tipo_accion);

create or replace function bitacora_calcular_hash(
  p_previo text, p_id bigint, p_tipo text, p_usuario text,
  p_beneficiario bigint, p_detalles jsonb, p_fecha timestamptz
) returns text language sql immutable as $$
  select encode(sha256(convert_to(
    coalesce(p_previo, '') || '|' || p_id::text || '|' || p_tipo || '|' ||
    coalesce(p_usuario, '') || '|' || coalesce(p_beneficiario::text, '') || '|' ||
    p_detalles::text || '|' ||
    to_char(p_fecha at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
  'UTF8')), 'hex')
$$;

create or replace function bitacora_antes_insertar() returns trigger
language plpgsql as $$
begin
  -- La hora la fija el servidor de BD, no el cliente
  new.fecha_evento := now();
  -- Serializa las inserciones para que la cadena de hash no se bifurque
  perform pg_advisory_xact_lock(4242001);
  select hash into new.hash_previo
    from bitacora_auditoria where hash is not null
    order by id desc limit 1;
  new.hash := bitacora_calcular_hash(new.hash_previo, new.id, new.tipo_accion,
    new.usuario_id, new.beneficiario_id, new.detalles_operacion, new.fecha_evento);
  return new;
end $$;

create or replace function bitacora_bloquear_cambios() returns trigger
language plpgsql as $$
begin
  raise exception 'La bitácora de auditoría es inmutable: operación % no permitida', tg_op
    using errcode = 'insufficient_privilege';
end $$;

drop trigger if exists trg_bitacora_hash on bitacora_auditoria;
create trigger trg_bitacora_hash before insert on bitacora_auditoria
  for each row execute function bitacora_antes_insertar();

drop trigger if exists trg_bitacora_inmutable on bitacora_auditoria;
create trigger trg_bitacora_inmutable before update or delete on bitacora_auditoria
  for each row execute function bitacora_bloquear_cambios();

drop trigger if exists trg_bitacora_no_truncate on bitacora_auditoria;
create trigger trg_bitacora_no_truncate before truncate on bitacora_auditoria
  for each statement execute function bitacora_bloquear_cambios();

-- ---------------------------------------------------------------------
-- 7. Cierre del acceso directo desde el navegador (anon key de Supabase)
--    La API se conecta con el rol dueño de las tablas (no afectado por RLS)
-- ---------------------------------------------------------------------
alter table roles              enable row level security;
alter table permisos           enable row level security;
alter table rol_permisos       enable row level security;
alter table territorios        enable row level security;
alter table jjvv               enable row level security;
alter table usuarios           enable row level security;
alter table beneficiarios      enable row level security;
alter table compras_juguetes   enable row level security;
alter table bitacora_auditoria enable row level security;

do $$
declare
  r record;
  rol text;
begin
  -- Elimina políticas antiguas que abrían las tablas a la anon key
  for r in select policyname, tablename from pg_policies
           where schemaname = 'public'
             and tablename in ('beneficiarios', 'bitacora_auditoria') loop
    execute format('drop policy if exists %I on %I', r.policyname, r.tablename);
  end loop;

  foreach rol in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = rol) then
      execute format('revoke all on roles, permisos, rol_permisos, territorios, jjvv, usuarios, beneficiarios, compras_juguetes, bitacora_auditoria from %I', rol);
    end if;
  end loop;
end $$;

commit;
