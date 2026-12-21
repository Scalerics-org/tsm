import { describe, expect, it } from "vitest";
import { recorridoDeCubierta } from "../shared/taller/movimientos";
import { costoPorModelo } from "../shared/taller/costo-por-km";
import { conRecorrido, tramosSinKm } from "../shared/taller/cubiertas-db";
import { fmtTotalDelRecorrido } from "../src/features/taller/RecorridoDeCubierta";

/**
 * El total de km de una cubierta y su costo por km cuando falta algún tramo (SCAL-324, hallazgo 14): el total no se muestra
 * como 0 ni como si fuera completo, y el costo por km no se divide por un total parcial.
 */

const fmt = (d: string) => d;

describe("el total del recorrido con tramos sin km", () => {
  it("todo sin dato: el total dice «Sin dato», no «0 km»", () => {
    const r = recorridoDeCubierta([], { tipo: "vehiculo", patente: "GTP 2000", posicion: 1, desde: "2026-03-01", kmDesde: 0, kmActual: 0, kmSinDato: true }, fmt);
    expect(r.kmSinDato).toBe(true);
    expect(fmtTotalDelRecorrido(r)).toBe("Sin dato");
  });

  it("una parte sin dato: muestra lo que se sabe marcado como incompleto", () => {
    const r = recorridoDeCubierta(
      [
        { tipo: "vehiculo", patente: "A 1", posicion: 1, desde: "2026-01-01", kmDesde: 1000, hasta: "2026-02-01", kmHasta: 6000 },
        { tipo: "vehiculo", patente: "A 2", posicion: 1, desde: "2026-02-01", kmDesde: 0, hasta: "2026-03-01", kmHasta: 0, kmSinDato: true },
      ],
      { tipo: "stock", nueva: false },
      fmt,
    );
    expect(r.totalKm).toBe(5000);
    expect(r.kmSinDato).toBe(true);
    expect(fmtTotalDelRecorrido(r)).toMatch(/^5\.000 km \+ sin dato$/);
  });

  it("con todos los km: el total de siempre", () => {
    const r = recorridoDeCubierta([], { tipo: "vehiculo", patente: "A 1", posicion: 1, desde: "2026-03-01", kmDesde: 1000, kmActual: 3500 }, fmt);
    expect(r.kmSinDato).toBe(false);
    expect(fmtTotalDelRecorrido(r)).toMatch(/^2\.500 km$/);
  });
});

describe("el costo por km por modelo no usa km parciales", () => {
  const fila = { id: 1, estado: "baja", km_previos: 0, modelo_id: 7, precio_usd: 300 } as never;
  const cerrado = (o: object) => ({ id: 1, cubierta_id: 1, truck_id: 1, posicion: 1, desde: "2026-01-01", hasta: "2026-02-01", km_desde: 1000, km_hasta: 11000, ...o }) as never;

  it("un tramo cerrado sin km deja la cubierta con km_sin_dato", () => {
    const c = conRecorrido(fila, [cerrado({}), cerrado({ id: 2, desde: "2026-02-01", hasta: "2026-03-01", km_desde: null, km_hasta: null })], [], () => undefined);
    expect(c.km_recorridos).toBe(10000);
    expect(c.km_sin_dato).toBe(true);
  });

  it("un tramo abierto en un camión sin odómetro también", () => {
    expect(tramosSinKm([cerrado({ hasta: null, km_hasta: null })], () => undefined)).toBe(true);
    expect(tramosSinKm([cerrado({ hasta: null, km_hasta: null })], () => 20000)).toBe(false);
  });

  it("una baja con km incompletos no entra en el promedio del modelo; con km completos sí", () => {
    const base = { modelo_id: 7, estado: "baja", precio_usd: 300, km_recorridos: 10000 };
    expect(costoPorModelo([{ ...base, km_sin_dato: true }]).has(7)).toBe(false);
    expect(costoPorModelo([base]).get(7)?.promedio).toBeCloseTo(0.03);
  });
});
