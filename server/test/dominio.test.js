import { describe, expect, it } from 'vitest';
import { normalizarRut, validarIpe, validarRut } from '../src/lib/rut.js';
import { extraerRunCedula } from '../src/lib/cedula.js';
import { calcularEdad, esFechaValida, tramoEdad } from '../src/lib/fechas.js';
import { generarClaveTemporal, incumplimientosClave } from '../src/lib/claves.js';
import { aCsv, celdaCsv } from '../src/lib/csv.js';
import { proyectarDemanda } from '../src/lib/proyeccion.js';

describe('RUT Módulo 11 (M2 Identificación dual)', () => {
  it.each(['11.111.111-1', '12345678-5', '76086428-5', '5126663-3', '10000013-K'])('acepta RUT válido %s', (r) => {
    expect(validarRut(r)).toBe(true);
  });
  it.each(['12345678-9', '11111111-2', 'abc', '', '1-9', '123456789-0'])('rechaza RUT inválido %s', (r) => {
    expect(validarRut(r)).toBe(false);
  });
  it('normaliza a cuerpo-DV sin puntos', () => {
    expect(normalizarRut('12.345.678-5')).toBe('12345678-5');
    expect(normalizarRut('10000013k')).toBe('10000013-K');
  });
  it('valida formato IPE', () => {
    expect(validarIpe('IPE-10928374')).toBe(true);
    expect(validarIpe('100123456')).toBe(true);
    expect(validarIpe('ab')).toBe(false);
    expect(validarIpe('<script>')).toBe(false);
  });
});

describe('Lectura de cédula (M3 Escaneo QR/PDF417)', () => {
  it('extrae RUN del QR de la cédula nueva', () => {
    const qr = 'https://portal.sidiv.registrocivil.cl/docstatus?RUN=12345678-5&type=CEDULA&serial=A123456789&mrz=123';
    expect(extraerRunCedula(qr)).toBe('12345678-5');
  });
  it('extrae RUN del PDF417 de la cédula antigua', () => {
    expect(extraerRunCedula('123456785 SILVA ROJAS 0000')).toBe('12345678-5');
    expect(extraerRunCedula('5126663 3')).toBe(null);
  });
  it('rechaza RUN con DV incorrecto o texto arbitrario', () => {
    expect(extraerRunCedula('https://x.cl/?RUN=12345678-9')).toBe(null);
    expect(extraerRunCedula('hola mundo')).toBe(null);
    expect(extraerRunCedula('')).toBe(null);
  });
});

describe('Edad y tramos (M4 Dashboard)', () => {
  const corte = new Date(2026, 11, 7);
  it('calcula edad cumplida', () => {
    expect(calcularEdad('2016-12-07', corte)).toBe(10);
    expect(calcularEdad('2016-12-08', corte)).toBe(9);
  });
  it('asigna tramos oficiales 0-3, 4-7, 8-10', () => {
    expect([0, 3, 4, 7, 8, 10, 11].map(tramoEdad)).toEqual(['0-3', '0-3', '4-7', '4-7', '8-10', '8-10', 'FUERA_RANGO']);
  });
  it('valida fechas reales de calendario', () => {
    expect(esFechaValida('2020-02-29')).toBe(true);
    expect(esFechaValida('2021-02-29')).toBe(false);
    expect(esFechaValida('29-02-2020')).toBe(false);
  });
});

describe('Política de contraseñas (M1)', () => {
  it('rechaza claves débiles', () => {
    expect(incumplimientosClave('admin123')).not.toHaveLength(0);
    expect(incumplimientosClave('SoloLetrasMayus')).toContain('Debe incluir un número');
    expect(incumplimientosClave('Jperez2026*x', { email: 'jperez@sanjoaquin.cl' }))
      .toContain('No puede contener el nombre de usuario');
  });
  it('acepta clave robusta', () => {
    expect(incumplimientosClave('Navidad#2026sj')).toEqual([]);
  });
  it('genera claves temporales que cumplen la política y no se repiten', () => {
    const claves = new Set(Array.from({ length: 200 }, () => generarClaveTemporal()));
    expect(claves.size).toBe(200);
    for (const c of claves) expect(incumplimientosClave(c)).toEqual([]);
  });
});

describe('Exportación CSV (reportes Contraloría)', () => {
  it('neutraliza inyección de fórmulas en Excel', () => {
    expect(celdaCsv('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(celdaCsv('+56912345678')).toBe("'+56912345678");
  });
  it('escapa separadores y serializa JSON', () => {
    const csv = aCsv([{ titulo: 'A', campo: 'a' }, { titulo: 'B', campo: 'b' }], [{ a: 'x;y', b: { k: 1 } }]);
    expect(csv).toBe('﻿A;B\r\n"x;y";"{""k"":1}"');
  });
});

describe('Analítica predictiva de compras (M4)', () => {
  it('proyecta con crecimiento promedio y margen', () => {
    const h = [
      { anio: 2024, tramo: '0-3', inscritos: 100, entregados: 90 },
      { anio: 2025, tramo: '0-3', inscritos: 110, entregados: 100 },
      { anio: 2026, tramo: '0-3', inscritos: 121, entregados: 115 },
    ];
    const p = proyectarDemanda(h, { margen: 0.05 }).find((x) => x.tramo === '0-3');
    expect(p.anio).toBe(2027);
    expect(p.crecimiento).toBeCloseTo(0.1, 4);
    expect(p.estimado).toBe(Math.ceil(121 * 1.1 * 1.05));
  });
  it('sin historia previa usa crecimiento 0', () => {
    const p = proyectarDemanda([{ anio: 2026, tramo: '4-7', inscritos: 50, entregados: 0 }]);
    expect(p.find((x) => x.tramo === '4-7')).toMatchObject({ base: 50, crecimiento: 0, estimado: 53 });
    expect(p.find((x) => x.tramo === '8-10').estimado).toBe(0);
  });
  it('acota crecimientos extremos a ±50%', () => {
    const p = proyectarDemanda([
      { anio: 2025, tramo: '8-10', inscritos: 10, entregados: 0 },
      { anio: 2026, tramo: '8-10', inscritos: 100, entregados: 0 },
    ], { margen: 0 });
    expect(p.find((x) => x.tramo === '8-10')).toMatchObject({ crecimiento: 0.5, estimado: 150 });
  });
});
