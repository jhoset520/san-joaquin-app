import { defineConfig } from 'vitest/config';

// Configuración propia para que Vitest no cargue el vite.config.js del frontend.
export default defineConfig({
  test: {
    environment: 'node',
    // Cada archivo de integración levanta su propio PostgreSQL embebido (PGlite):
    // ejecutarlos en serie evita que compitan por memoria.
    fileParallelism: false,
  },
});
