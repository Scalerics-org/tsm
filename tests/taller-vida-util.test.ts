import { describe, expect, it } from "vitest";
import { TIPOS_DE_VEHICULO, posiciones, tipoDeVehiculo } from "../shared/taller/disposicion";
import { conRecorrido, type FilaDeCubierta, type FilaDeTramo } from "../shared/taller/cubiertas-db";
import { cubiertasPorPosicion, estadoDe, pctDeUso, type Cubierta, type Vehiculo } from "../shared/taller/tipos";
import { LIMITES_DE_VIDA_KM, colorAlSalirDelUltimo, coloresAlSalir, estadoPorKm } from "../shared/taller/vida-util";
import { recorridoDeCubierta } from "../shared/taller/movimientos";

describe("qué eje es de tracción (se marca en un solo lugar: disposicion.ts)", () => {
  const clases = (id: string) => posiciones(tipoDeVehiculo(id)).map((p) => p.clase);

  it("en el tractor doble eje sólo el primer eje trasero tracciona; el levante y la dirección van con 'resto'", () => {
    const c = clases("tractor");
    expect(c).toEqual(["resto", "resto", "traccion", "traccion", "traccion", "traccion", "resto", "resto", "resto", "resto"]);
  });

  it("en el tractor sencillo y en los rígidos, el único (o primer) eje trasero tracciona", () => {
    expect(clases("tractor-sencillo")).toEqual(["resto", "resto", "traccion", "traccion", "traccion", "traccion"]);
    expect(clases("camion-chico")).toEqual(["resto", "resto", "traccion", "traccion", "traccion", "traccion"]);
    expect(clases("doble-eje").filter((x) => x === "traccion")).toHaveLength(4);
  });

  it("los semirremolques y los acoplados no tienen ejes de tracción", () => {
    for (const t of TIPOS_DE_VEHICULO.filter((x) => x.carroceria === "semirremolque" || x.carroceria === "acoplado")) {
      expect(posiciones(t).every((p) => p.clase === "resto")).toBe(true);
    }
  });
});

describe("el color según los límites del eje", () => {
  it("los límites son los que dijo Raúl, nombrados en un solo lugar", () => {
    expect(LIMITES_DE_VIDA_KM.traccion).toEqual({ verdeHasta: 150_000, rojoDesde: 170_000 });
    expect(LIMITES_DE_VIDA_KM.resto).toEqual({ verdeHasta: 100_000, rojoDesde: 140_000 });
  });

  it("tracción: verde hasta 150.000 inclusive, amarillo hasta 170.000 inclusive, rojo después", () => {
    expect(estadoPorKm(0, "traccion")).toBe("verde");
    expect(estadoPorKm(149_999, "traccion")).toBe("verde");
    expect(estadoPorKm(150_000, "traccion")).toBe("verde");
    expect(estadoPorKm(150_001, "traccion")).toBe("ambar");
    expect(estadoPorKm(170_000, "traccion")).toBe("ambar");
    expect(estadoPorKm(170_001, "traccion")).toBe("rojo");
  });

  it("resto: verde hasta 100.000 inclusive, amarillo hasta 140.000 inclusive, rojo después", () => {
    expect(estadoPorKm(99_999, "resto")).toBe("verde");
    expect(estadoPorKm(100_000, "resto")).toBe("verde");
    expect(estadoPorKm(100_001, "resto")).toBe("ambar");
    expect(estadoPorKm(140_000, "resto")).toBe("ambar");
    expect(estadoPorKm(140_001, "resto")).toBe("rojo");
  });

  it("el mismo km pinta distinto según el eje: 160.000 es amarillo en tracción y rojo en la dirección", () => {
    expect(estadoPorKm(160_000, "traccion")).toBe("ambar");
    expect(estadoPorKm(160_000, "resto")).toBe("rojo");
    expect(estadoDe(160_000, "traccion")).toBe("ambar");
  });

  it("el % de uso cuenta contra el límite rojo de la posición", () => {
    expect(pctDeUso(85_000, "traccion")).toBe(50);
    expect(pctDeUso(70_000, "resto")).toBe(50);
    expect(pctDeUso(170_000, "traccion")).toBe(100);
    expect(pctDeUso(140_000, "resto")).toBe(100);
  });
});

describe("la cubierta se mide con los límites de su posición de hoy", () => {
  const cubierta = (numero: number, kmInicial: number, extra: Partial<Cubierta> = {}): Cubierta => ({ numero, modeloId: "1", fecha: "2026-01-01", kmInicial, obs: "", anteriores: [], ...extra });
  const vehiculo = (km: number, cubiertas: Cubierta[]): Vehiculo => ({
    patente: "GTP 1",
    tipo: "camion",
    descripcion: "",
    disposicion: tipoDeVehiculo("tractor"),
    lectura: "2026-12-01",
    choferAsignado: "",
    unidad: "km",
    km,
    cadaService: 25_000,
    kmPorDia: 0,
    cubiertas,
    services: [],
    componentes: [],
  });

  it("110.000 km: amarillo en la dirección (pos. 1) y verde en la tracción (pos. 3)", () => {
    const v = vehiculo(110_000, [cubierta(1, 0), cubierta(3, 0), cubierta(7, 0)]);
    const por = (n: number) => cubiertasPorPosicion(v).find((i) => i.posicion.numero === n);
    expect(por(1)?.estado).toBe("ambar");
    expect(por(3)?.estado).toBe("verde");
    expect(por(7)?.estado).toBe("ambar"); // el levante va con 'resto'
  });

  it("160.000 km: amarillo en la tracción y rojo en la dirección", () => {
    const v = vehiculo(160_000, [cubierta(1, 0), cubierta(3, 0)]);
    expect(cubiertasPorPosicion(v).find((i) => i.posicion.numero === 3)?.estado).toBe("ambar");
    expect(cubiertasPorPosicion(v).find((i) => i.posicion.numero === 1)?.estado).toBe("rojo");
  });

  it("los km previos y los de otros tramos cuentan en el color", () => {
    const v = vehiculo(50_000, [cubierta(3, 0, { kmPrevios: 90_000 })]); // 140.000 en tracción: verde
    expect(cubiertasPorPosicion(v).find((i) => i.posicion.numero === 3)?.estado).toBe("verde");
    const w = vehiculo(70_000, [cubierta(3, 0, { kmPrevios: 90_000 })]); // 160.000: amarillo
    expect(cubiertasPorPosicion(w).find((i) => i.posicion.numero === 3)?.estado).toBe("ambar");
  });
});

describe("el color con el que salió cada tramo, y el del stock", () => {
  it("cada tramo cerrado lleva el acumulado de la cubierta contra los límites de SU posición", () => {
    // 110.000 en la dirección (resto: amarillo) y 30.000 más en un remolque: 140.000 → amarillo (límite del tramo: resto).
    const s = coloresAlSalir([{ km: 110_000, clase: "resto" }, { km: 30_000, clase: "resto" }]);
    expect(s.map((x) => x.color)).toEqual(["ambar", "ambar"]);
    // El mismo acumulado pero el primer tramo en tracción: 110.000 es verde ahí; el segundo, 140.000 en resto: amarillo.
    expect(coloresAlSalir([{ km: 110_000, clase: "traccion" }, { km: 30_000, clase: "resto" }]).map((x) => x.color)).toEqual(["verde", "ambar"]);
    expect(coloresAlSalir([{ km: 140_000, clase: "traccion" }, { km: 1, clase: "resto" }]).map((x) => x.color)).toEqual(["verde", "rojo"]);
  });

  it("los km previos entran en el acumulado desde el primer tramo", () => {
    expect(coloresAlSalir([{ km: 10_000, clase: "resto" }], 95_000)[0]).toEqual({ kmAlSalir: 105_000, color: "ambar" });
  });

  it("en el stock queda el color con el que salió de su último tramo; sin tramos, verde", () => {
    expect(colorAlSalirDelUltimo([])).toBe("verde");
    expect(colorAlSalirDelUltimo([{ km: 160_000, clase: "traccion" }])).toBe("ambar");
    expect(colorAlSalirDelUltimo([{ km: 100_000, clase: "traccion" }, { km: 45_000, clase: "resto" }])).toBe("rojo");
  });

  it("una usada con km previos y sin tramos se mide con los límites de 'resto' (no se sabe en qué eje andaba)", () => {
    expect(colorAlSalirDelUltimo([], 120_000)).toBe("ambar");
    expect(colorAlSalirDelUltimo([], 0)).toBe("verde");
  });
});

describe("conRecorrido: el color de la API", () => {
  const fila = (id: number, estado: FilaDeCubierta["estado"], extra: Partial<FilaDeCubierta> = {}): FilaDeCubierta =>
    ({ id, codigo: `C${id}`, modelo_id: 1, estado, truck_id: null, posicion: null, version: 1, km_previos: 0, obs: "", ...extra }) as FilaDeCubierta;
  const tramo = (id: number, cubierta_id: number, truck_id: number | null, posicion: number | null, desde: string, km_desde: number | null, hasta: string | null, km_hasta: number | null): FilaDeTramo =>
    ({ id, cubierta_id, truck_id, posicion, desde, km_desde, hasta, km_hasta, motivo: null }) as FilaDeTramo;
  // El camión 1: posición 1 es dirección (resto) y 3 es tracción; el camión 2 es un remolque: todo resto.
  const claseDe = (truck: number, pos: number) => (truck === 1 && pos === 3 ? "traccion" : "resto");

  it("la colocada se mide con la posición de hoy: 160.000 en tracción amarillo, en dirección rojo", () => {
    const a = conRecorrido(fila(1, "en_uso", { truck_id: 1, posicion: 3 }), [tramo(1, 1, 1, 3, "2026-01-01", 0, null, null)], [], () => 160_000, claseDe);
    const b = conRecorrido(fila(2, "en_uso", { truck_id: 1, posicion: 1 }), [tramo(2, 2, 1, 1, "2026-01-01", 0, null, null)], [], () => 160_000, claseDe);
    expect([a.color, a.clase]).toEqual(["ambar", "traccion"]);
    expect([b.color, b.clase]).toEqual(["rojo", "resto"]);
  });

  it("dirección → remolque con 110.000 km sigue amarillo; cada tramo cerrado muestra el color con el que salió", () => {
    const tramos = [
      tramo(1, 3, 1, 1, "2026-01-01", 0, "2026-06-01", 110_000),
      tramo(2, 3, 2, 5, "2026-06-01", 0, null, null),
    ];
    const c = conRecorrido(fila(3, "en_uso", { truck_id: 2, posicion: 5 }), tramos, [], () => 0, claseDe);
    expect(c.color).toBe("ambar");
    expect(c.tramos[0].color_al_salir).toBe("ambar");
    expect(c.tramos[1].color_al_salir).toBeNull();
  });

  it("de la tracción al stock: sale verde con 140.000 y en el stock queda verde", () => {
    const tramos = [tramo(1, 4, 1, 3, "2026-01-01", 0, "2026-06-01", 140_000), tramo(2, 4, null, null, "2026-06-01", null, null, null)];
    const c = conRecorrido(fila(4, "stock_usada"), tramos, [], () => 0, claseDe);
    expect(c.tramos[0].color_al_salir).toBe("verde");
    expect(c.color).toBe("verde");
    expect(c.clase).toBe("traccion");
  });

  it("sin tramos (una nueva en el stock): verde, sin clase", () => {
    const c = conRecorrido(fila(5, "stock_nueva"), [], [], () => 0, claseDe);
    expect([c.color, c.clase]).toEqual(["verde", null]);
  });
});

describe("el recorrido muestra el color de cada tramo", () => {
  it("las líneas cerradas traen el color con el que salieron y la de hoy el de hoy", () => {
    const r = recorridoDeCubierta(
      [{ tipo: "vehiculo", patente: "A", posicion: 1, desde: "2026-01-01", kmDesde: 0, hasta: "2026-06-01", kmHasta: 110_000, colorAlSalir: "ambar" }],
      { tipo: "vehiculo", patente: "B", posicion: 5, desde: "2026-06-01", kmDesde: 0, kmActual: 10_000, color: "ambar" },
      (d) => d,
    );
    expect(r.lineas.map((l) => l.color)).toEqual(["ambar", "ambar"]);
  });
});
