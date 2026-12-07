import { describe, expect, it } from "vitest";
import { bajasDePantalla, conLasCubiertasDeLaBase, stockDePantalla, type EstadoDeCubiertas } from "../src/features/taller/cubiertas-api";
import { conRecorrido, type FilaDeBalanceo, type FilaDeCubierta, type FilaDeTramo } from "../shared/taller/cubiertas-db";
import { kmRecorridos, type Vehiculo } from "../shared/taller/tipos";
import { tipoDeVehiculo } from "../shared/taller/disposicion";

/**
 * De lo que devuelve la API (filas con su recorrido) a lo que dibujan las pantallas del Taller: las cubiertas colocadas de cada
 * vehículo, el stock y las bajas. La cuenta de km de la pantalla tiene que dar lo mismo que la del servidor.
 */

const fila = (p: Partial<FilaDeCubierta> & { id: number }): FilaDeCubierta => ({
  codigo: null,
  modelo_id: 1,
  estado: "en_uso",
  truck_id: 1,
  posicion: 1,
  km_inicial: 0,
  fecha_colocacion: "2026-01-01",
  motivo_baja: null,
  fecha_baja: null,
  obs: "",
  proveedor: null,
  comprada_el: null,
  version: 1,
  created_at: "",
  updated_at: "",
  ...p,
});
let tramoId = 0;
const tramo = (p: Partial<FilaDeTramo> & { cubierta_id: number }): FilaDeTramo => ({
  id: ++tramoId,
  truck_id: 1,
  posicion: 1,
  desde: "2026-01-01",
  km_desde: 0,
  hasta: null,
  km_hasta: null,
  motivo: null,
  ...p,
});

const ODOMETROS: Record<number, number> = { 1: 60_000, 2: 90_000 };
const odometro = (id: number) => ODOMETROS[id];

const filas = [
  // A: colocada en el camión 1, posición 1; antes estuvo en el camión 2 (20.000 → 25.000) y un tiempo en el stock.
  fila({ id: 1, codigo: "A-1", truck_id: 1, posicion: 1, km_inicial: 50_000, version: 4 }),
  // B: estuvo en el camión 1, posición 2 (de 40.000 a 55.000) y ahora está en stock usada.
  fila({ id: 2, codigo: "B-1", estado: "stock_usada", truck_id: null, posicion: null, km_inicial: null, fecha_colocacion: null }),
  // C: una nueva, sin código, en stock.
  fila({ id: 3, codigo: null, estado: "stock_nueva", truck_id: null, posicion: null, km_inicial: null, comprada_el: "2026-12-05", proveedor: "Michelin" }),
  // D: dada de baja, venía del camión 2 posición 3.
  fila({ id: 4, codigo: "D-1", estado: "baja", truck_id: null, posicion: null, km_inicial: null, motivo_baja: "objeto", fecha_baja: "2026-11-20" }),
];
const tramos: FilaDeTramo[] = [
  tramo({ cubierta_id: 1, truck_id: 2, posicion: 4, desde: "2026-02-01", km_desde: 20_000, hasta: "2026-03-01", km_hasta: 25_000, motivo: "Movida a la posición 1 de TAL 1" }),
  tramo({ cubierta_id: 1, truck_id: null, posicion: null, desde: "2026-03-01", km_desde: null, hasta: "2026-04-01", km_hasta: null, motivo: "Colocada en TAL 1, posición 1" }),
  tramo({ cubierta_id: 1, truck_id: 1, posicion: 1, desde: "2026-04-01", km_desde: 50_000 }),
  tramo({ cubierta_id: 2, truck_id: 1, posicion: 2, desde: "2026-01-01", km_desde: 40_000, hasta: "2026-10-01", km_hasta: 55_000, motivo: "Cambio para guardarla en el stock de usadas · pinchada" }),
  tramo({ cubierta_id: 2, truck_id: null, posicion: null, desde: "2026-10-01", km_desde: null }),
  tramo({ cubierta_id: 3, truck_id: null, posicion: null, desde: "2026-12-05", km_desde: null }),
  tramo({ cubierta_id: 4, truck_id: 2, posicion: 3, desde: "2026-01-10", km_desde: 70_000, hasta: "2026-11-20", km_hasta: 88_000, motivo: "Se rompió por agarrar un objeto" }),
];
const balanceos: FilaDeBalanceo[] = [{ id: 1, cubierta_id: 1, fecha: "2026-05-01", km: 52_000 }];

const estado: EstadoDeCubiertas = {
  listo: true,
  error: null,
  modelos: [{ id: 1, nombre: "Pirelli", medida: "295", activo: 1 }],
  cubiertas: filas.map((f) => conRecorrido(f, tramos, balanceos, odometro)),
  patentes: new Map([
    [1, "TAL 1"],
    [2, "TAL 2"],
  ]),
};

const camion1: Vehiculo = {
  id: 1,
  patente: "TAL 1",
  tipo: "camion",
  descripcion: "",
  disposicion: tipoDeVehiculo("tractor"),
  lectura: "2026-12-01",
  choferAsignado: "",
  unidad: "km",
  km: 60_000,
  cadaService: 25_000,
  kmPorDia: 0,
  cubiertas: [],
  services: [],
  componentes: [],
};

describe("las cubiertas de un vehículo, desde la base", () => {
  const v = conLasCubiertasDeLaBase(camion1, estado);

  it("trae las colocadas, en su posición, con id y versión para escribir", () => {
    expect(v.cubiertas).toHaveLength(1);
    expect(v.cubiertas[0]).toMatchObject({ id: 1, version: 4, uid: "1", numero: 1, codigo: "A-1", modeloId: "1", kmInicial: 50_000, fecha: "2026-01-01" });
  });

  it("los km de la pantalla dan lo mismo que los del servidor (tramos cerrados + el abierto contra el odómetro)", () => {
    const delServidor = estado.cubiertas.find((c) => c.id === 1)!.km_recorridos;
    expect(kmRecorridos(v, v.cubiertas[0])).toBe(delServidor);
    expect(delServidor).toBe(5_000 + 10_000);
  });

  it("el historial son los tramos que ya terminaron, con la patente de cada lugar", () => {
    expect(v.cubiertas[0].historial).toEqual([
      { tipo: "vehiculo", patente: "TAL 2", posicion: 4, desde: "2026-02-01", kmDesde: 20_000, hasta: "2026-03-01", kmHasta: 25_000, colorAlSalir: "verde" },
      { tipo: "stock", desde: "2026-03-01", hasta: "2026-04-01" },
    ]);
  });

  it("los balanceos llegan con su km", () => {
    expect(v.cubiertas[0].balanceos).toEqual([{ fecha: "2026-05-01", km: 52_000 }]);
  });

  it("las posiciones que quedaron sin cubierta guardan quién estuvo ahí y por qué salió", () => {
    expect(v.vacias?.[2]).toEqual([
      expect.objectContaining({ codigo: "B-1", desde: "2026-01-01", hasta: "2026-10-01", kmRecorridos: 15_000, motivo: "Cambio para guardarla en el stock de usadas · pinchada" }),
    ]);
  });

  it("un vehículo sin id (el montacargas de ejemplo) queda como estaba", () => {
    const m = { ...camion1, id: undefined };
    expect(conLasCubiertasDeLaBase(m, estado)).toBe(m);
  });
});

describe("el stock y las bajas, desde la base", () => {
  it("el stock trae nuevas y usadas con su compra, su proveedor y su recorrido", () => {
    const stock = stockDePantalla(estado);
    expect(stock.map((s) => [s.codigo, s.estado])).toEqual([
      ["B-1", "usada"],
      ["", "nueva"],
    ]);
    expect(stock[1]).toMatchObject({ id: 3, version: 1, desde: "2026-12-05", proveedor: "Michelin" });
    expect(stock[0].historial).toEqual([expect.objectContaining({ tipo: "vehiculo", patente: "TAL 1", posicion: 2 })]);
  });

  it("las bajas dicen de dónde salieron, cuántos km hicieron y por qué", () => {
    const [baja] = bajasDePantalla(estado);
    expect(baja).toMatchObject({ id: 4, codigo: "D-1", fecha: "2026-11-20", patente: "TAL 2", posicion: 3, km: 18_000, motivo: "Se rompió por agarrar un objeto" });
    expect(baja.historial).toHaveLength(1);
  });
});
