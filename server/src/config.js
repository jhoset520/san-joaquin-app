export function cargarConfig(env = process.env) {
  const jwtSecret = env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error('JWT_SECRET es obligatorio y debe tener al menos 32 caracteres');
  }
  return {
    entorno: env.NODE_ENV || 'development',
    port: Number(env.PORT || 3000),
    databaseUrl: env.DATABASE_URL,
    jwtSecret,
    jwtExpira: env.JWT_EXPIRA || '8h',
    corsOrigins: (env.CORS_ORIGINS || 'http://localhost:5173')
      .split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean),
    // Dominio obligatorio para cuentas nuevas ("" = sin restricción)
    dominioCorreo: env.DOMINIO_CORREO ?? 'sanjoaquin.cl',
    loginMaxIntentos: Number(env.LOGIN_MAX_INTENTOS || 5),
    loginBloqueoMin: Number(env.LOGIN_BLOQUEO_MIN || 5),
    edadMaxima: Number(env.EDAD_MAXIMA || 10),
    margenProyeccion: Number(env.MARGEN_PROYECCION || 0.05),
    bcryptCosto: Number(env.BCRYPT_COSTO || 11),
  };
}
