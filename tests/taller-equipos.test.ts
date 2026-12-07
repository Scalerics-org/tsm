import { describe, expect, it } from "vitest";
import {
  kmDeEquipoDesdeTractor,
  kmDeEquipoHoy,
  kmDeTractorDesdeEquipo,
  planearEquipo,
  type Enganche,
  type EstadoDeEquipos,
} from "../shared/taller/equipos";
import { ErrorDePlan } from "../shared/taller/cubiertas-plan";

/** Cuentas del "km de equipo": un remolque usa el tacógrafo del tractor que lo lleva (pedido de Raúl del 5/12). */

const e = (p: Partial<Enganche> & Pick<Enganche, "id" | "tractor_id" | "desde" | "km_tractor_desde" | "km_equipo_desde">): Enganche => ({
  remolque_id: 100,
  hasta: null,
  km_tractor_hasta: null,
  ...p,
});

describe("contador de km de equipo", () => {
  it("un enganche abierto avanza lo que avanza el tacógrafo del tractor", () => {
    const enganches = [e({ id: 1, tractor_id: 1, desde: "2026-06-01", km_tractor_desde: 300_000, km_equipo_desde: 300_000 })];
    expect(kmDeEquipoHoy(enganches, () => 312_500)).toBe(312_500);
  });

  it("dos tractores seguidos: el contador no se corta, sigue donde quedó", () => {
    const enganches = [
      e({ id: 1, tractor_id: 1, desde: "2026-06-01", km_tractor_desde: 300_000, km_equipo_desde: 300_000, hasta: "2026-09-01", km_tractor_hasta: 320_000 }),
      // el segundo tractor tiene OTRO tacógrafo (80.000), pero el equipo arranca donde cerró el primero (320.000)
      e({ id: 2, tractor_id: 2, desde: "2026-09-01", km_tractor_desde: 80_000, km_equipo_desde: 320_000 }),
    ];
    const hoy = new Map([[2, 85_000]]);
    expect(kmDeEquipoHoy(enganches, (id) => hoy.get(id))).toBe(325_000);
  });

  it("la cubierta que pasa de un equipo a otro conserva sus km: se carga con el km del tractor de cada día", () => {
    const enganches = [
      e({ id: 1, tractor_id: 1, desde: "2026-06-01", km_tractor_desde: 300_000, km_equipo_desde: 300_000, hasta: "2026-09-01", km_tractor_hasta: 320_000 }),
      e({ id: 2, tractor_id: 2, desde: "2026-09-01", km_tractor_desde: 80_000, km_equipo_desde: 320_000 }),
    ];
    // Raúl escribe "km del tractor" y el servidor lo pasa al contador con el enganche de esa fecha.
    expect(kmDeEquipoDesdeTractor(enganches, "2026-07-10", 305_000)).toEqual({ km: 305_000, tractor_id: 1 });
    expect(kmDeEquipoDesdeTractor(enganches, "2026-10-01", 83_000)).toEqual({ km: 323_000, tractor_id: 2 });
    // y el camino de vuelta, para mostrarlo en pantalla
    expect(kmDeTractorDesdeEquipo(enganches, "2026-10-01", 323_000)).toEqual({ km: 83_000, tractor_id: 2 });
  });

  it("lo que ya se cargó con el km del tractor da bien: el primer enganche arranca con km_equipo = km_tractor", () => {
    const enganches = [e({ id: 1, tractor_id: 1, desde: "2026-03-01", km_tractor_desde: 250_000, km_equipo_desde: 250_000 })];
    // una cubierta puesta el 2026-03-01 a 250.000 y hoy con el tractor en 290.000 recorrió 40.000
    expect(kmDeEquipoHoy(enganches, () => 290_000) - 250_000).toBe(40_000);
  });

  it("sin enganche no suma: queda congelado, y sin ninguno vale 0", () => {
    const cerrado = [e({ id: 1, tractor_id: 1, desde: "2026-06-01", km_tractor_desde: 300_000, km_equipo_desde: 300_000, hasta: "2026-09-01", km_tractor_hasta: 320_000 })];
    expect(kmDeEquipoHoy(cerrado, () => 999_999)).toBe(320_000);
    expect(kmDeEquipoHoy([], () => 999_999)).toBe(0);
    // un día sin tractor no se puede cargar un km
    expect(kmDeEquipoDesdeTractor(cerrado, "2026-10-15", 1)).toBeNull();
  });

  it("si el odómetro del tractor retrocede (se corrigió), el contador no resta", () => {
    const enganches = [e({ id: 1, tractor_id: 1, desde: "2026-06-01", km_tractor_desde: 300_000, km_equipo_desde: 300_000 })];
    expect(kmDeEquipoHoy(enganches, () => 299_000)).toBe(300_000);
    const cerrado = [e({ id: 1, tractor_id: 1, desde: "2026-06-01", km_tractor_desde: 300_000, km_equipo_desde: 300_000, hasta: "2026-07-01", km_tractor_hasta: 290_000 })];
    expect(kmDeEquipoHoy(cerrado, () => undefined)).toBe(300_000);
  });

  it("si no se sabe el odómetro de hoy, el contador queda donde arrancó el enganche", () => {
    const enganches = [e({ id: 1, tractor_id: 1, desde: "2026-06-01", km_tractor_desde: 300_000, km_equipo_desde: 305_000 })];
    expect(kmDeEquipoHoy(enganches, () => undefined)).toBe(305_000);
  });
});

describe("planearEquipo", () => {
  const flota = new Map([
    [1, { id: 1, patente: "GTP 4383", clase: "camion" }],
    [2, { id: 2, patente: "GTP 4384", clase: "camion" }],
    [100, { id: 100, patente: "GBA 8757", clase: "remolque" }],
    [101, { id: 101, patente: "GBA 6633", clase: "remolque" }],
    [9, { id: 9, patente: "SVC 1", clase: "montacargas" }],
  ]);
  const estadoCon = (enganches: Enganche[]): EstadoDeEquipos => ({
    camion: (id) => flota.get(id),
    enganchesDe: (r) => enganches.filter((x) => x.remolque_id === r),
    abiertoDelTractor: (t) => enganches.find((x) => x.tractor_id === t && x.hasta == null),
  });
  const sin = { abierto_del_remolque: null, abierto_del_tractor: null };

  it("el primer enganche arranca con km de equipo = km del tractor", () => {
    const plan = planearEquipo(estadoCon([]), { remolque_id: 100, tractor_id: 1, fecha: "2026-12-01", km_tractor_nuevo: 310_000, visto: sin });
    expect(plan.cerrar).toEqual([]);
    expect(plan.abrir).toMatchObject({ remolque_id: 100, tractor_id: 1, desde: "2026-12-01", km_tractor_desde: 310_000, km_equipo_desde: 310_000 });
  });

  it("cambiar de tractor cierra el anterior con el km del tractor viejo y abre el nuevo desde donde quedó el equipo", () => {
    const abierto = e({ id: 5, tractor_id: 1, desde: "2026-06-01", km_tractor_desde: 300_000, km_equipo_desde: 300_000 });
    const plan = planearEquipo(estadoCon([abierto]), {
      remolque_id: 100,
      tractor_id: 2,
      fecha: "2026-12-01",
      km_tractor_viejo: 330_000,
      km_tractor_nuevo: 80_000,
      visto: { abierto_del_remolque: 5, abierto_del_tractor: null },
    });
    expect(plan.cerrar).toEqual([{ id: 5, hasta: "2026-12-01", km_tractor_hasta: 330_000 }]);
    expect(plan.abrir).toMatchObject({ tractor_id: 2, km_tractor_desde: 80_000, km_equipo_desde: 330_000 });
  });

  it("desenganchar cierra y no abre", () => {
    const abierto = e({ id: 5, tractor_id: 1, desde: "2026-06-01", km_tractor_desde: 300_000, km_equipo_desde: 300_000 });
    const plan = planearEquipo(estadoCon([abierto]), { remolque_id: 100, tractor_id: null, fecha: "2026-12-01", km_tractor_viejo: 330_000, visto: { abierto_del_remolque: 5, abierto_del_tractor: null } });
    expect(plan.cerrar).toHaveLength(1);
    expect(plan.abrir).toBeNull();
  });

  it("volver a enganchar después de un tiempo sin tractor sigue desde el último cierre", () => {
    const cerrado = e({ id: 5, tractor_id: 1, desde: "2026-06-01", km_tractor_desde: 300_000, km_equipo_desde: 300_000, hasta: "2026-08-01", km_tractor_hasta: 310_000 });
    const plan = planearEquipo(estadoCon([cerrado]), { remolque_id: 100, tractor_id: 2, fecha: "2026-09-01", km_tractor_nuevo: 50_000, visto: sin });
    expect(plan.abrir).toMatchObject({ km_equipo_desde: 310_000, km_tractor_desde: 50_000 });
  });

  it("si el tractor ya llevaba otro remolque, lo suelta ese mismo día y avisa", () => {
    const otro = e({ id: 7, remolque_id: 101, tractor_id: 1, desde: "2026-06-01", km_tractor_desde: 300_000, km_equipo_desde: 300_000 });
    const plan = planearEquipo(estadoCon([otro]), { remolque_id: 100, tractor_id: 1, fecha: "2026-12-01", km_tractor_nuevo: 330_000, visto: { abierto_del_remolque: null, abierto_del_tractor: 7 } });
    expect(plan.cerrar).toEqual([{ id: 7, hasta: "2026-12-01", km_tractor_hasta: 330_000 }]);
    expect(plan.avisos.join(" ")).toContain("GBA 6633");
  });

  const falla = (f: () => unknown, estado: number) => {
    try {
      f();
    } catch (x) {
      expect(x).toBeInstanceOf(ErrorDePlan);
      expect((x as ErrorDePlan).estado).toBe(estado);
      return;
    }
    throw new Error("tendría que haber fallado");
  };

  it("rechazos: no es remolque, tractor que no puede, mismo tractor, fecha mala, km mal, sin enganche para soltar", () => {
    const base = { remolque_id: 100, tractor_id: 1, fecha: "2026-12-01", km_tractor_nuevo: 1, visto: sin };
    falla(() => planearEquipo(estadoCon([]), { ...base, remolque_id: 1, tractor_id: 2 }), 400);
    falla(() => planearEquipo(estadoCon([]), { ...base, tractor_id: 100 }), 400);
    falla(() => planearEquipo(estadoCon([]), { ...base, tractor_id: 9 }), 400);
    falla(() => planearEquipo(estadoCon([]), { ...base, tractor_id: 777 }), 404);
    falla(() => planearEquipo(estadoCon([]), { ...base, fecha: "ayer" }), 400);
    falla(() => planearEquipo(estadoCon([]), { ...base, km_tractor_nuevo: -5 }), 400);
    falla(() => planearEquipo(estadoCon([]), { ...base, km_tractor_nuevo: undefined }), 400);
    falla(() => planearEquipo(estadoCon([]), { ...base, tractor_id: null }), 400);
    const abierto = e({ id: 5, tractor_id: 1, desde: "2026-06-01", km_tractor_desde: 300_000, km_equipo_desde: 300_000 });
    falla(() => planearEquipo(estadoCon([abierto]), { ...base, visto: { abierto_del_remolque: 5, abierto_del_tractor: 5 }, km_tractor_viejo: 1 }), 400);
    falla(() => planearEquipo(estadoCon([abierto]), { ...base, tractor_id: 2, visto: { abierto_del_remolque: 5, abierto_del_tractor: null } }), 400); // falta el km del viejo
    falla(() => planearEquipo(estadoCon([abierto]), { ...base, tractor_id: 2, fecha: "2026-05-01", km_tractor_viejo: 1, visto: { abierto_del_remolque: 5, abierto_del_tractor: null } }), 400);
  });

  it("409 si el enganche abierto ya no es el que el usuario vio", () => {
    const abierto = e({ id: 5, tractor_id: 1, desde: "2026-06-01", km_tractor_desde: 300_000, km_equipo_desde: 300_000 });
    falla(() => planearEquipo(estadoCon([abierto]), { remolque_id: 100, tractor_id: 2, fecha: "2026-12-01", km_tractor_viejo: 1, km_tractor_nuevo: 1, visto: sin }), 409);
  });

  it("avisa si el km del tractor que se suelta es menor al del enganche: el contador no resta", () => {
    const abierto = e({ id: 5, tractor_id: 1, desde: "2026-06-01", km_tractor_desde: 300_000, km_equipo_desde: 300_000 });
    const plan = planearEquipo(estadoCon([abierto]), { remolque_id: 100, tractor_id: null, fecha: "2026-12-01", km_tractor_viejo: 290_000, visto: { abierto_del_remolque: 5, abierto_del_tractor: null } });
    expect(plan.avisos.join(" ")).toMatch(/no resta/);
  });
});
