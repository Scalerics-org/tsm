import { describe, expect, it } from "vitest";
import { ErrorDePlan } from "../shared/taller/cubiertas-plan";
import {
  AVISO_BATERIA_MESES,
  BATERIAS_MAX_POR_VEHICULO,
  GARANTIA_POR_DEFECTO_MESES,
  cantidadDeBaterias,
  estadoDeGarantia,
  garantiaDeLaBateria,
  peorEstado,
  planearPoner,
  planearSalida,
  sumarMeses,
  validarCantidad,
  venceLaGarantia,
  type BateriaParaPlanear,
} from "../shared/taller/baterias";

/**
 * Las baterías (SCAL-235), lo puro: el aviso de garantía en sus bordes (2 meses justos, vencida «al año y medio más un día»),
 * cuántas lleva cada vehículo y las reglas de poner, sacar y dar de baja.
 */

const HOY = "2026-12-10";
const bateria = (p: Partial<BateriaParaPlanear> = {}): BateriaParaPlanear => ({ id: 1, estado: "stock", version: 1, fecha_compra: "2025-06-10", ...p });
const falla = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return e as ErrorDePlan;
  }
  throw new Error("tenía que fallar");
};

describe("las constantes", () => {
  it("la garantía por defecto es año y medio y el aviso son 2 meses", () => {
    expect(GARANTIA_POR_DEFECTO_MESES).toBe(18);
    expect(AVISO_BATERIA_MESES).toBe(2);
    expect(BATERIAS_MAX_POR_VEHICULO).toBe(4);
  });
});

describe("sumarMeses", () => {
  it("suma y resta meses, con cambio de año", () => {
    expect(sumarMeses("2025-06-10", 18)).toBe("2026-12-10");
    expect(sumarMeses("2026-12-10", -2)).toBe("2026-10-10");
    expect(sumarMeses("2026-01-15", -2)).toBe("2025-11-15");
    expect(sumarMeses("2026-11-15", 3)).toBe("2027-02-15");
  });
  it("si el día no existe en el mes de destino queda el último", () => {
    expect(sumarMeses("2026-08-31", 6)).toBe("2027-02-28");
    expect(sumarMeses("2027-12-31", 2)).toBe("2028-02-29"); // 2028 es bisiesto
    expect(sumarMeses("2026-04-30", -2)).toBe("2026-02-28");
  });
});

describe("el aviso de garantía", () => {
  const vence = venceLaGarantia("2025-06-10", 18);
  it("vence a los 18 meses de la compra", () => {
    expect(vence).toBe("2026-12-10");
  });

  it("verde, hasta el día anterior a faltar 2 meses", () => {
    expect(estadoDeGarantia(vence, "2026-10-09")).toBe("verde");
    expect(estadoDeGarantia(vence, "2025-06-10")).toBe("verde");
  });

  it("ámbar con 2 meses justos (el borde) y hasta el día del vencimiento inclusive", () => {
    expect(estadoDeGarantia(vence, "2026-10-10")).toBe("ambar");
    expect(estadoDeGarantia(vence, "2026-12-09")).toBe("ambar");
    expect(estadoDeGarantia(vence, "2026-12-10")).toBe("ambar");
  });

  it("rojo al año y medio más un día", () => {
    expect(estadoDeGarantia(vence, "2026-12-11")).toBe("rojo");
    expect(estadoDeGarantia(vence, "2030-01-01")).toBe("rojo");
  });

  it("cuenta desde la compra y, si no hay compra, desde la colocación", () => {
    expect(garantiaDeLaBateria({ fecha_compra: "2025-06-10", garantia_meses: 18 }, "2026-01-01", HOY)).toEqual({ desde: "2025-06-10", vence: "2026-12-10", estado: "ambar" });
    expect(garantiaDeLaBateria({ fecha_compra: null, garantia_meses: 18 }, "2026-01-01", HOY)).toEqual({ desde: "2026-01-01", vence: "2027-07-01", estado: "verde" });
    expect(garantiaDeLaBateria({ fecha_compra: null, garantia_meses: 18 }, null, HOY)).toBeNull();
  });

  it("respeta la garantía propia del modelo (12 meses)", () => {
    expect(garantiaDeLaBateria({ fecha_compra: "2025-12-01", garantia_meses: 12 }, null, HOY)?.vence).toBe("2026-12-01");
    expect(garantiaDeLaBateria({ fecha_compra: "2025-12-01", garantia_meses: 12 }, null, HOY)?.estado).toBe("rojo");
  });

  it("el peor aviso de varias baterías manda (la marca de la Flota)", () => {
    expect(peorEstado([])).toBeNull();
    expect(peorEstado(["verde", "verde"])).toBe("verde");
    expect(peorEstado(["verde", "ambar"])).toBe("ambar");
    expect(peorEstado(["ambar", "rojo", "verde"])).toBe("rojo");
  });
});

describe("cuántas baterías lleva cada vehículo", () => {
  it("sin elegir: el camión 2 y el remolque 0", () => {
    expect(cantidadDeBaterias("camion", null)).toBe(2);
    expect(cantidadDeBaterias(null, undefined)).toBe(2);
    expect(cantidadDeBaterias("remolque", null)).toBe(0);
  });
  it("lo que se elige manda, incluso 0 en un camión o 1 en un remolque frigorífico", () => {
    expect(cantidadDeBaterias("camion", 0)).toBe(0);
    expect(cantidadDeBaterias("camion", 4)).toBe(4);
    expect(cantidadDeBaterias("remolque", 1)).toBe(1);
  });
  it("se aceptan de 0 a 4 enteras", () => {
    expect([0, 1, 2, 3, 4].map(validarCantidad)).toEqual([0, 1, 2, 3, 4]);
    for (const mala of [-1, 5, 1.5, "2", null, NaN]) expect(falla(() => validarCantidad(mala)).estado).toBe(400);
  });
});

describe("poner una batería", () => {
  const ctx = (p: object = {}) => ({ bateria: bateria(), cantidadDelVehiculo: 2, ocupadas: [] as number[], hoy: HOY, ...p });
  const intencion = (p: object = {}) => ({ bateria_id: 1, truck_id: 7, posicion: 1, fecha: "2026-12-01", version: 1, ...p });

  it("arma la puesta con quién, dónde y el chofer (de la lista o escrito)", () => {
    const plan = planearPoner(ctx(), intencion({ donde: " vendedor Montevideo ", mecanico_texto: "Vendedor", driver_id: 12 }));
    expect(plan).toMatchObject({
      bateria_id: 1,
      truck_id: 7,
      posicion: 1,
      desde: "2026-12-01",
      donde: "vendedor Montevideo",
      mecanico: { id: null, texto: "Vendedor" },
      chofer: { id: 12, texto: null },
    });
    expect(planearPoner(ctx(), intencion({ mecanico_id: 3, chofer_texto: "Carlos" }))).toMatchObject({ mecanico: { id: 3, texto: null }, chofer: { id: null, texto: "Carlos" } });
    expect(planearPoner(ctx(), intencion())).toMatchObject({ donde: "", mecanico: { id: null, texto: null }, chofer: { id: null, texto: null } });
  });

  it("una batería que no existe es 404, una de otra versión 409", () => {
    expect(falla(() => planearPoner(ctx({ bateria: undefined }), intencion())).estado).toBe(404);
    expect(falla(() => planearPoner(ctx(), intencion({ version: 5 }))).estado).toBe(409);
  });

  it("sólo se pone una batería de stock", () => {
    expect(falla(() => planearPoner(ctx({ bateria: bateria({ estado: "puesta" }) }), intencion())).estado).toBe(409);
    expect(falla(() => planearPoner(ctx({ bateria: bateria({ estado: "baja" }) }), intencion())).estado).toBe(409);
  });

  it("la posición va de 1 a lo que lleva el vehículo, y tiene que estar libre", () => {
    expect(planearPoner(ctx(), intencion({ posicion: 2 })).posicion).toBe(2);
    expect(falla(() => planearPoner(ctx(), intencion({ posicion: 3 }))).estado).toBe(400);
    expect(falla(() => planearPoner(ctx(), intencion({ posicion: 0 }))).estado).toBe(400);
    expect(falla(() => planearPoner(ctx({ ocupadas: [1] }), intencion({ posicion: 1 }))).estado).toBe(409);
    expect(planearPoner(ctx({ ocupadas: [1] }), intencion({ posicion: 2 })).posicion).toBe(2);
  });

  it("un vehículo que no lleva baterías (0) no recibe ninguna hasta que se cambie cuántas lleva", () => {
    const e = falla(() => planearPoner(ctx({ cantidadDelVehiculo: 0 }), intencion()));
    expect(e.estado).toBe(400);
    expect(e.message).toMatch(/no lleva baterías/);
  });

  it("la fecha tiene que ser un día válido y no del futuro; hoy sirve", () => {
    expect(planearPoner(ctx(), intencion({ fecha: HOY })).desde).toBe(HOY);
    expect(falla(() => planearPoner(ctx(), intencion({ fecha: "2026-12-11" }))).estado).toBe(400);
    expect(falla(() => planearPoner(ctx(), intencion({ fecha: "ayer" }))).estado).toBe(400);
    expect(falla(() => planearPoner(ctx(), intencion({ fecha: undefined }))).estado).toBe(400);
  });

  it("un texto muy largo o un id raro se rechaza", () => {
    expect(falla(() => planearPoner(ctx(), intencion({ donde: "x".repeat(81) }))).estado).toBe(400);
    expect(falla(() => planearPoner(ctx(), intencion({ mecanico_texto: "x".repeat(81) }))).estado).toBe(400);
    expect(falla(() => planearPoner(ctx(), intencion({ mecanico_id: -3 }))).estado).toBe(400);
    expect(falla(() => planearPoner(ctx(), intencion({ driver_id: "7" }))).estado).toBe(400);
  });
});

describe("sacar y dar de baja", () => {
  const puesta = { id: 40, desde: "2026-06-01" };
  const ctx = (p: object = {}) => ({ bateria: bateria({ estado: "puesta" }), puestaAbierta: puesta, hoy: HOY, ...p });
  const intencion = (p: object = {}) => ({ bateria_id: 1, destino: "stock", fecha: "2026-12-01", version: 1, ...p });

  it("sacar a stock cierra el período y no pide motivo", () => {
    expect(planearSalida(ctx(), intencion())).toMatchObject({ cerrar: { puesta_id: 40, hasta: "2026-12-01" }, destino: "stock", motivo: "" });
  });

  it("dar de baja una puesta cierra el período con el motivo", () => {
    expect(planearSalida(ctx(), intencion({ destino: "baja", motivo: " se rompió en garantía " }))).toMatchObject({
      cerrar: { puesta_id: 40, hasta: "2026-12-01" },
      destino: "baja",
      motivo: "se rompió en garantía",
    });
  });

  it("la baja pide el motivo", () => {
    expect(falla(() => planearSalida(ctx(), intencion({ destino: "baja" }))).estado).toBe(400);
    expect(falla(() => planearSalida(ctx(), intencion({ destino: "baja", motivo: "   " }))).estado).toBe(400);
    expect(falla(() => planearSalida(ctx(), intencion({ destino: "baja", motivo: "x".repeat(201) }))).estado).toBe(400);
  });

  it("una de stock se puede dar de baja directamente (sin período que cerrar), pero no 'sacar' a stock", () => {
    const stock = ctx({ bateria: bateria({ estado: "stock" }), puestaAbierta: undefined });
    expect(planearSalida(stock, intencion({ destino: "baja", motivo: "vencida en el depósito" }))).toMatchObject({ cerrar: null, destino: "baja" });
    expect(falla(() => planearSalida(stock, intencion())).estado).toBe(409);
  });

  it("una de baja no se mueve más", () => {
    expect(falla(() => planearSalida(ctx({ bateria: bateria({ estado: "baja" }), puestaAbierta: undefined }), intencion({ destino: "baja", motivo: "x" }))).estado).toBe(409);
  });

  it("no se puede sacar antes de que se haya puesto, ni en el futuro", () => {
    expect(falla(() => planearSalida(ctx(), intencion({ fecha: "2026-05-31" }))).estado).toBe(400);
    expect(planearSalida(ctx(), intencion({ fecha: "2026-06-01" })).cerrar?.hasta).toBe("2026-06-01");
    expect(falla(() => planearSalida(ctx(), intencion({ fecha: "2027-01-01" }))).estado).toBe(400);
  });

  it("una versión vieja es 409, una batería que no existe 404, un destino raro 400", () => {
    expect(falla(() => planearSalida(ctx(), intencion({ version: 9 }))).estado).toBe(409);
    expect(falla(() => planearSalida(ctx({ bateria: undefined }), intencion())).estado).toBe(404);
    expect(falla(() => planearSalida(ctx(), intencion({ destino: "otro" }))).estado).toBe(400);
  });

  it("si la batería figura puesta pero ya no tiene período abierto, es un conflicto (409)", () => {
    expect(falla(() => planearSalida(ctx({ puestaAbierta: undefined }), intencion())).estado).toBe(409);
  });
});
