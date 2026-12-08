import { TRAMOS } from './fechas.js';

/**
 * Proyección de demanda de juguetes por tramo etario para la próxima
 * licitación en Mercado Público.
 *
 * historico: [{ anio, tramo, inscritos, entregados }]
 * Método: base = inscritos del último año; crecimiento = promedio de las
 * variaciones interanuales disponibles (acotado a ±50%); se agrega un
 * margen de seguridad (por defecto 5%) para cubrir inscripciones tardías.
 */
export function proyectarDemanda(historico, { margen = 0.05, anioObjetivo } = {}) {
  const anios = [...new Set(historico.map((h) => h.anio))].sort((a, b) => a - b);
  if (anios.length === 0) return [];
  const ultimo = anios[anios.length - 1];
  const objetivo = anioObjetivo ?? ultimo + 1;

  return TRAMOS.map((tramo) => {
    const serie = anios.map((anio) => {
      const fila = historico.find((h) => h.anio === anio && h.tramo === tramo);
      return { anio, inscritos: fila?.inscritos ?? 0, entregados: fila?.entregados ?? 0 };
    });

    const variaciones = [];
    for (let i = 1; i < serie.length; i++) {
      if (serie[i - 1].inscritos > 0) {
        variaciones.push(serie[i].inscritos / serie[i - 1].inscritos - 1);
      }
    }
    const promedio = variaciones.length
      ? variaciones.reduce((a, b) => a + b, 0) / variaciones.length
      : 0;
    const crecimiento = Math.max(-0.5, Math.min(0.5, promedio));
    const base = serie[serie.length - 1].inscritos;
    const totalInscritos = serie.reduce((a, s) => a + s.inscritos, 0);
    const totalEntregados = serie.reduce((a, s) => a + s.entregados, 0);

    return {
      anio: objetivo,
      tramo,
      base,
      crecimiento: Number(crecimiento.toFixed(4)),
      margen,
      estimado: Math.ceil(base * (1 + crecimiento) * (1 + margen)),
      tasa_retiro: totalInscritos ? Number((totalEntregados / totalInscritos).toFixed(4)) : null,
    };
  });
}
