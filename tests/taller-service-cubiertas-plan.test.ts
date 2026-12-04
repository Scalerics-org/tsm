import { describe, expect, it } from "vitest";
import type { FilaDeCubierta } from "../shared/taller/cubiertas-db";
import { ErrorDePlan, estadoDesdeFilas, type CamionParaPlanear } from "../shared/taller/cubiertas-plan";
import { conTodasRevisadas, planearCubiertasDelService, posicionesDelanteras, type AccionDePosicion } from "../shared/taller/service-cubiertas";
import { tipoDeVehiculo } from "../shared/taller/disposicion";

/**
 * Las acciones del service sobre la disposición del camión, sin D1 de por medio: qué se escribe para cada cosa que se marca
 * en el dibujo, que sólo se balancee en el eje delantero y que "Todas revisadas" marque lo que no tiene otra acción.
 */

const fila = (p: Partial<FilaDeCubierta> & { id: number }): FilaDeCubierta => ({
  codigo: null,
  modelo_id: 1,
  estado: "en_uso",
  truck_id: 1,
  posicion: 1,
  km_inicial: 1000,
  fecha_colocacion: "2026-01-01",
  motivo_baja: null,
  fecha_baja: null,
  obs: "",
  proveedor: null,
  comprada_el: null,
  version: 1,
  created_at: "2026-01-01 00:00:00",
  updated_at: "2026-01-01 00:00:00",
  ...p,
});

// Un camión chico: 2 delanteras (1 y 2) y 4 traseras (3 a 6).
const camiones: CamionParaPlanear[] = [{ id: 1, odometro: 50_000, posiciones: 6 }];
const puestas = [1, 2, 3, 4, 5].map((p) => fila({ id: 10 + p, codigo: `P${p}`, posicion: p, km_inicial: 40_000 }));
const stock = fila({ id: 30, codigo: "S1", estado: "stock_nueva", truck_id: null, posicion: null, km_inicial: null, fecha_colocacion: null });
const estado = () => estadoDesdeFilas([...puestas, stock], camiones);
const visto = (c: FilaDeCubierta) => ({ id: c.id, version: c.version });
const en = (p: number) => visto(puestas[p - 1]);
const delanteras = posicionesDelanteras(tipoDeVehiculo("camion-chico"));
const entrada = (acciones: AccionDePosicion[]) => ({ truck_id: 1, fecha: "2026-12-04", km: 50_500, etiqueta: "A+R del 04/12", acciones });
const planear = (acciones: AccionDePosicion[]) => planearCubiertasDelService(estado(), entrada(acciones), delanteras);

function error(f: () => unknown): ErrorDePlan {
  try {
    f();
  } catch (e) {
    if (e instanceof ErrorDePlan) return e;
    throw e;
  }
  throw new Error("tenía que fallar");
}

describe("qué posiciones se balancean", () => {
  it("sólo las del eje delantero: en el camión chico, la 1 y la 2", () => {
    expect(delanteras).toEqual([1, 2]);
  });

  it("en un camión tractor también son las dos de adelante", () => {
    expect(posicionesDelanteras(tipoDeVehiculo("tractor"))).toEqual([1, 2]);
  });

  it("balancear una delantera lo anota en el plan y en un ítem del service", () => {
    const r = planear([{ posicion: 2, actual: en(2), accion: "revisada", balancear: true }]);
    expect(r.plan.balanceos).toEqual([{ truck_id: 1, posicion: 2, fecha: "2026-12-04", km: 50_500 }]);
    expect(r.items.map((i) => i.pieza)).toContain("Balanceo de la cubierta 2");
  });

  it("balancear una trasera es 400", () => {
    const e = error(() => planear([{ posicion: 5, actual: en(5), accion: "revisada", balancear: true }]));
    expect(e.estado).toBe(400);
    expect(e.message).toMatch(/delanteras/);
  });

  it("una posición que se saca queda vacía y no se balancea", () => {
    expect(error(() => planear([{ posicion: 1, actual: en(1), accion: "sacar", balancear: true }])).estado).toBe(400);
  });
});

describe("las acciones sobre una posición", () => {
  it("revisada no cambia nada: un ítem 'revisado' y ningún movimiento", () => {
    const r = planear([{ posicion: 3, actual: en(3), accion: "revisada" }]);
    expect(r.plan.cambios).toEqual([]);
    expect(r.items).toEqual([expect.objectContaining({ seccion: "Cubiertas", sujeto: "Posición 3", accion: "revisado" })]);
  });

  it("rotar la 3 con la 4 intercambia las dos con UN solo plan, y las dos marcan lo mismo", () => {
    const r = planear([
      { posicion: 3, actual: en(3), accion: "rotar", con: 4 },
      { posicion: 4, actual: en(4), accion: "rotar", con: 3 },
    ]);
    const finales = r.plan.cambios.map((c) => [c.id, c.final.posicion]).sort();
    expect(finales).toEqual([[13, 4], [14, 3]]);
    expect(r.items.map((i) => i.obs)).toEqual(expect.arrayContaining(["rotada con la 4", "rotada con la 3"]));
  });

  it("rotar sin que la otra posición marque lo mismo es 400", () => {
    expect(error(() => planear([{ posicion: 3, actual: en(3), accion: "rotar", con: 4 }])).estado).toBe(400);
    expect(error(() => planear([{ posicion: 3, actual: en(3), accion: "rotar", con: 3 }])).estado).toBe(400);
  });

  it("cambiar por una del stock: la nueva entra y la que estaba va a stock usada", () => {
    const r = planear([{ posicion: 1, actual: en(1), accion: "cambiar", cubierta: visto(stock) }]);
    const entra = r.plan.cambios.find((c) => c.id === stock.id);
    const sale = r.plan.cambios.find((c) => c.id === puestas[0].id);
    expect(entra?.final).toMatchObject({ estado: "en_uso", truck_id: 1, posicion: 1 });
    expect(sale?.final).toMatchObject({ estado: "stock_usada", truck_id: null });
  });

  it("cambiar y mandar la que sale a baja pide el motivo", () => {
    expect(error(() => planear([{ posicion: 1, actual: en(1), accion: "cambiar", cubierta: visto(stock), sale: { baja: "x" as any } }])).estado).toBe(400);
    const r = planear([{ posicion: 1, actual: en(1), accion: "cambiar", cubierta: visto(stock), sale: { baja: "fin_de_vida" } }]);
    expect(r.plan.cambios.find((c) => c.id === puestas[0].id)?.final).toMatchObject({ estado: "baja", motivo_baja: "fin_de_vida" });
  });

  it("agregar una nueva en una posición vacía la da de alta y la pone ahí", () => {
    const r = planear([{ posicion: 6, actual: null, accion: "agregar", nueva: { modelo_id: 2, codigo: "NUEVA" } }]);
    expect(r.plan.cambios).toHaveLength(1);
    expect(r.plan.cambios[0]).toMatchObject({ id: null, nueva: expect.anything(), final: { estado: "en_uso", posicion: 6 } });
    expect(r.items[0]).toMatchObject({ sujeto: "Posición 6", accion: "nuevo" });
  });

  it("sacar deja la posición vacía y la cubierta a stock usada; dar de baja pide motivo", () => {
    const sacada = planear([{ posicion: 5, actual: en(5), accion: "sacar" }]);
    expect(sacada.plan.cambios[0].final).toMatchObject({ estado: "stock_usada" });
    expect(error(() => planear([{ posicion: 5, actual: en(5), accion: "baja" }])).estado).toBe(400);
    const baja = planear([{ posicion: 5, actual: en(5), accion: "baja", motivo: "fin_de_vida" }]);
    expect(baja.plan.cambios[0].final).toMatchObject({ estado: "baja", motivo_baja: "fin_de_vida" });
  });

  it("revisar o rotar una posición vacía es 400", () => {
    expect(error(() => planear([{ posicion: 6, actual: null, accion: "revisada" }])).estado).toBe(400);
  });
});

describe("lo que se vio tiene que ser lo que hay", () => {
  it("si la cubierta de la posición cambió de versión: 409", () => {
    const vieja = { id: puestas[2].id, version: 0 };
    expect(error(() => planear([{ posicion: 3, actual: vieja, accion: "revisada" }])).estado).toBe(409);
  });

  it("si se vio vacía una posición que ya tiene una cubierta: 409", () => {
    expect(error(() => planear([{ posicion: 3, actual: null, accion: "revisada" }])).estado).toBe(409);
  });

  it("la misma cubierta del stock en dos posiciones es 400", () => {
    const e = error(() =>
      planear([
        { posicion: 1, actual: en(1), accion: "cambiar", cubierta: visto(stock) },
        { posicion: 2, actual: en(2), accion: "cambiar", cubierta: visto(stock) },
      ]),
    );
    expect(e.estado).toBeGreaterThanOrEqual(400);
  });

  it("una posición marcada dos veces o fuera del camión es 400", () => {
    expect(error(() => planear([await_(3), await_(3)])).estado).toBe(400);
    expect(error(() => planear([{ posicion: 9, actual: null, accion: "revisada" }])).estado).toBe(400);
  });
});

function await_(p: number): AccionDePosicion {
  return { posicion: p, actual: en(p), accion: "revisada" };
}

describe("el botón «Todas revisadas»", () => {
  const ocupadas = new Map(puestas.map((c) => [c.posicion as number, visto(c)]));

  it("marca como revisadas las ocupadas que no tienen otra acción y no toca las que ya tienen una", () => {
    const rotar: AccionDePosicion[] = [
      { posicion: 3, actual: en(3), accion: "rotar", con: 4 },
      { posicion: 4, actual: en(4), accion: "rotar", con: 3 },
    ];
    const r = conTodasRevisadas(ocupadas, rotar);
    expect(r.map((a) => a.posicion).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(r.find((a) => a.posicion === 3)?.accion).toBe("rotar");
    expect(r.find((a) => a.posicion === 1)).toMatchObject({ accion: "revisada", actual: en(1) });
  });

  it("no inventa acciones para las posiciones vacías", () => {
    expect(conTodasRevisadas(ocupadas, []).some((a) => a.posicion === 6)).toBe(false);
  });

  it("no pisa un balanceo marcado en una posición", () => {
    const r = conTodasRevisadas(ocupadas, [{ posicion: 2, actual: en(2), accion: "revisada", balancear: true }]);
    expect(r.find((a) => a.posicion === 2)?.balancear).toBe(true);
  });
});
