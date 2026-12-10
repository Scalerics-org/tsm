import { describe, it, expect } from "vitest";
import { planearService, tiposValidos, type ContextoDeService } from "../shared/taller/services-plan";
import { ErrorDePlan } from "../shared/taller/cubiertas-plan";
import { PIEZA, SECCION } from "../shared/taller/tipos-de-service";
import { TIPOS_DE_INSUMO, cantidadEscrita, existenciaDe, insumoQueCorresponde, tipoDeLaPieza, type Insumo } from "../shared/taller/insumos";

/**
 * El planificador de services y las cuentas de los insumos: lo que el celular manda (tipos, ítems, fecha, km) contra lo que
 * la base sabe, y lo que sale de ahí para escribir (el service, sus ítems y lo que sale del stock).
 */

const insumo = (p: Partial<Insumo> & Pick<Insumo, "id" | "clase" | "tipo">): Insumo => ({
  marca: "",
  modelo: `M${p.id}`,
  unidad: p.clase === "filtro" ? "u" : "L",
  activo: true,
  existencia: 0,
  ...p,
});

const ctx = (extra: Partial<ContextoDeService> = {}): ContextoDeService => ({
  camion: { id: 7, odometro: 200_000 },
  insumos: new Map([
    [1, { id: 1, clase: "filtro", unidad: "u" }],
    [2, { id: 2, clase: "aceite", unidad: "L" }],
    [3, { id: 3, clase: "filtro", unidad: "u" }],
  ]),
  mecanicos: new Set([5]),
  choferes: new Set([9]),
  hoy: "2026-12-03",
  ...extra,
});

const base = { truck_id: 7, fecha: "2026-12-01", km: 198_500, tipos: ["A"] };
const mal = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    expect(e).toBeInstanceOf(ErrorDePlan);
    return e as ErrorDePlan;
  }
  throw new Error("tenía que fallar");
};

describe("tiposValidos", () => {
  it("sin repetir y en el orden del catálogo; 'otro' de la maqueta no es un tipo", () => {
    expect(tiposValidos(["R", "A", "A", "otro", "D"])).toEqual(["A", "D", "R"]);
    expect(tiposValidos(undefined)).toEqual([]);
    expect(tiposValidos([])).toEqual([]);
  });
  it("un tipo que no existe es 400", () => {
    expect(mal(() => tiposValidos(["Z"])).estado).toBe(400);
    expect(mal(() => tiposValidos("A")).estado).toBe(400);
  });
});

describe("planearService", () => {
  it("guarda el km y la fecha que se escribieron, no el odómetro", () => {
    const p = planearService(base, ctx());
    expect(p.fila).toMatchObject({ truck_id: 7, fecha: "2026-12-01", km: 198_500, tipos: "A", es_carga_inicial: 0 });
    expect(p.avisos).toEqual([]);
  });

  it("un service sin tipo pero con un ítem suelto vale (un arreglo suelto)", () => {
    const p = planearService({ ...base, tipos: [], items: [{ seccion: "Motor", pieza: "Alternador", accion: "reparado" }] }, ctx());
    expect(p.fila.tipos).toBe("");
    expect(p.items).toHaveLength(1);
  });

  it("sin tipo y sin ítems no hay nada que guardar", () => {
    expect(mal(() => planearService({ ...base, tipos: [], items: [] }, ctx())).estado).toBe(400);
  });

  it("un filtro de cabina fuera del service: queda marcado fuera del tipo y descuenta el insumo elegido", () => {
    const p = planearService(
      {
        ...base,
        items: [
          { seccion: SECCION.filtros, pieza: PIEZA.filtroAceite, accion: "nuevo", insumo_id: 1 },
          { seccion: SECCION.filtros, pieza: PIEZA.filtroCabina, accion: "nuevo", insumo_id: 3, fuera_del_tipo: true },
        ],
      },
      ctx(),
    );
    expect(p.items.map((i) => i.fuera_del_tipo)).toEqual([0, 1]);
    expect(p.usos).toEqual([
      { insumo_id: 1, cantidad: -1, fecha: "2026-12-01", obs: PIEZA.filtroAceite, truck_id: 7 },
      { insumo_id: 3, cantidad: -1, fecha: "2026-12-01", obs: PIEZA.filtroCabina, truck_id: 7 },
    ]);
  });

  it("el aceite pide los litros; con la cantidad (también con coma) descuenta esa cantidad", () => {
    const item = { seccion: SECCION.liquidos, pieza: PIEZA.aceiteMotor, accion: "nuevo", insumo_id: 2 };
    expect(mal(() => planearService({ ...base, items: [item] }, ctx())).message).toMatch(/litros/);
    expect(planearService({ ...base, items: [{ ...item, cantidad: "38,5" }] }, ctx()).usos[0].cantidad).toBe(-38.5);
    expect(mal(() => planearService({ ...base, items: [{ ...item, cantidad: -3 }] }, ctx())).estado).toBe(400);
  });

  it("un ítem sin insumo no descuenta nada", () => {
    const p = planearService({ ...base, items: [{ seccion: SECCION.filtros, pieza: PIEZA.filtroAire, accion: "nuevo" }] }, ctx());
    expect(p.usos).toEqual([]);
  });

  it("un insumo que no existe, o de otra clase que la pieza, es 400", () => {
    const item = { seccion: SECCION.filtros, pieza: PIEZA.filtroAire, accion: "nuevo" };
    expect(mal(() => planearService({ ...base, items: [{ ...item, insumo_id: 99 }] }, ctx())).estado).toBe(400);
    expect(mal(() => planearService({ ...base, items: [{ ...item, insumo_id: 2, cantidad: 2 }] }, ctx())).message).toMatch(/no se hace con ese insumo/);
  });

  it("la carga inicial no descuenta stock (los ítems conservan su insumo)", () => {
    const p = planearService(
      { ...base, es_carga_inicial: true, items: [{ seccion: SECCION.filtros, pieza: PIEZA.filtroAceite, accion: "nuevo", insumo_id: 1 }] },
      ctx(),
    );
    expect(p.fila.es_carga_inicial).toBe(1);
    expect(p.usos).toEqual([]);
    expect(p.items[0].insumo_id).toBe(1);
  });

  it("mecánico: de la lista, escrito a mano o en blanco; uno que no está en la lista es 400", () => {
    expect(planearService({ ...base, mecanico_id: 5 }, ctx()).fila).toMatchObject({ mecanico_id: 5, mecanico_texto: null });
    expect(planearService({ ...base, mecanico_texto: "  Nelson " }, ctx()).fila).toMatchObject({ mecanico_id: null, mecanico_texto: "Nelson" });
    expect(planearService(base, ctx()).fila).toMatchObject({ mecanico_id: null, mecanico_texto: null });
    expect(mal(() => planearService({ ...base, mecanico_id: 6 }, ctx())).estado).toBe(400);
  });

  it("chofer: de la lista o a mano", () => {
    expect(planearService({ ...base, driver_id: 9 }, ctx()).fila.driver_id).toBe(9);
    expect(planearService({ ...base, chofer_texto: "Juan" }, ctx()).fila.chofer_texto).toBe("Juan");
    expect(mal(() => planearService({ ...base, driver_id: 10 }, ctx())).estado).toBe(400);
  });

  it("el camión tiene que existir (404), la fecha ser un día y el km un número", () => {
    expect(mal(() => planearService(base, ctx({ camion: undefined }))).estado).toBe(404);
    expect(mal(() => planearService({ ...base, fecha: "2026-02-30" }, ctx())).estado).toBe(400);
    expect(mal(() => planearService({ ...base, fecha: undefined }, ctx())).estado).toBe(400);
    expect(mal(() => planearService({ ...base, km: "198500" }, ctx())).estado).toBe(400);
    expect(mal(() => planearService({ ...base, km: -1 }, ctx())).estado).toBe(400);
    expect(mal(() => planearService({ ...base, truck_id: undefined }, ctx())).estado).toBe(400);
  });

  it("un km menor que el del último service AVISA y no frena; uno mayor, o un service más viejo, no avisa", () => {
    const ultimo = { fecha: "2026-11-01", km: 199_000 };
    const p = planearService(base, ctx({ ultimo }));
    expect(p.fila.km).toBe(198_500);
    expect(p.avisos).toHaveLength(1);
    expect(p.avisos[0]).toMatch(/menor que el del último service/);
    expect(planearService({ ...base, km: 199_001 }, ctx({ ultimo })).avisos).toEqual([]);
    expect(planearService({ ...base, fecha: "2026-10-01" }, ctx({ ultimo })).avisos).toEqual([]);
  });

  it("una fecha posterior a hoy avisa y no frena", () => {
    const p = planearService({ ...base, fecha: "2026-12-20" }, ctx());
    expect(p.avisos[0]).toMatch(/posterior a hoy/);
  });

  it("un ítem sin sección o pieza, o con una acción rara, es 400; la posición sale del lugar", () => {
    expect(mal(() => planearService({ ...base, items: [{ seccion: "Motor", accion: "nuevo" }] }, ctx())).estado).toBe(400);
    expect(mal(() => planearService({ ...base, items: [{ seccion: "Motor", pieza: "X", accion: "roto" }] }, ctx())).estado).toBe(400);
    const p = planearService({ ...base, items: [{ seccion: "Frenos y rodaje, por rueda", sujeto: "Rueda 4", pieza: "Zapatas / cintas", accion: "nuevo", medida: "18 mm" }] }, ctx());
    expect(p.items[0]).toMatchObject({ posicion: 4, medida: "18 mm" });
  });
});

describe("insumos", () => {
  it("la pieza dice el tipo de insumo; una cubierta o una zapata no gastan insumo", () => {
    expect(tipoDeLaPieza(PIEZA.filtroCabina)?.id).toBe("cabina");
    expect(tipoDeLaPieza(PIEZA.liquidoCaja)?.id).toBe("aceite_caja");
    expect(tipoDeLaPieza(PIEZA.liquidoDiferencial)?.id).toBe("aceite_diferencial");
    // La pieza vieja (los services ya guardados) no gasta ningún tipo nuevo.
    expect(tipoDeLaPieza(PIEZA.liquidoCajaDiferencial)).toBeUndefined();
    expect(tipoDeLaPieza("Zapatas / cintas")).toBeUndefined();
  });

  it("la existencia es la suma de los movimientos y puede quedar negativa", () => {
    expect(existenciaDe([10, -1, -2.5])).toBe(6.5);
    expect(existenciaDe([1, -3])).toBe(-2);
    expect(existenciaDe([])).toBe(0);
  });

  it("la cantidad escrita acepta coma y rechaza lo que no es un número mayor que cero", () => {
    expect(cantidadEscrita("12,5")).toBe(12.5);
    expect(cantidadEscrita(3)).toBe(3);
    expect(cantidadEscrita(0)).toBeUndefined();
    expect(cantidadEscrita("abc")).toBeUndefined();
    expect(cantidadEscrita(undefined)).toBeUndefined();
  });

  describe("el insumo que le corresponde a cada camión", () => {
    const insumos = [
      insumo({ id: 1, clase: "filtro", tipo: "aceite_motor" }),
      insumo({ id: 2, clase: "filtro", tipo: "aceite_motor" }),
      insumo({ id: 3, clase: "filtro", tipo: "cabina" }),
      insumo({ id: 4, clase: "aceite", tipo: "motor" }),
      insumo({ id: 5, clase: "aceite", tipo: "aceite_caja" }),
      insumo({ id: 6, clase: "aceite", tipo: "aceite_caja" }),
      insumo({ id: 7, clase: "aceite", tipo: "aceite_diferencial" }),
      insumo({ id: 8, clase: "aceite", tipo: "aceite_diferencial" }),
    ];
    it("el asignado a ese camión", () => {
      expect(insumoQueCorresponde(PIEZA.filtroAceite, { aceite_motor: 2 }, insumos)?.id).toBe(2);
    });
    it("sin asignar y con varios modelos de ese tipo no se adivina", () => {
      expect(insumoQueCorresponde(PIEZA.filtroAceite, {}, insumos)).toBeUndefined();
      expect(insumoQueCorresponde(PIEZA.liquidoCaja, {}, insumos)).toBeUndefined();
    });
    it("un camión puede usar un aceite de caja y OTRO de diferencial a la vez (cada uno con su tipo)", () => {
      const asignacion = { aceite_caja: 6, aceite_diferencial: 8 };
      expect(insumoQueCorresponde(PIEZA.liquidoCaja, asignacion, insumos)?.id).toBe(6);
      expect(insumoQueCorresponde(PIEZA.liquidoDiferencial, asignacion, insumos)?.id).toBe(8);
      // Un insumo del diferencial no se sugiere para la caja aunque esté asignado a ese tipo.
      expect(insumoQueCorresponde(PIEZA.liquidoCaja, { aceite_caja: 8 }, insumos)).toBeUndefined();
    });
    it("los tipos de aceite no chocan con los de filtro de caja y de diferencial (la clave de camion_insumos es camión + tipo)", () => {
      const ids = TIPOS_DE_INSUMO.map((t) => t.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toContain("caja");
      expect(ids).toContain("aceite_caja");
      expect(ids).not.toContain("caja_diferencial");
    });
    it("si de ese tipo hay UN solo insumo activo (el aceite de motor de toda la flota) es ese", () => {
      expect(insumoQueCorresponde(PIEZA.aceiteMotor, {}, insumos)?.id).toBe(4);
      expect(insumoQueCorresponde(PIEZA.filtroCabina, {}, insumos)?.id).toBe(3);
    });
    it("uno dado de baja no se sugiere, ni asignado", () => {
      const conBaja = insumos.map((i) => (i.id === 2 ? { ...i, activo: false } : i));
      expect(insumoQueCorresponde(PIEZA.filtroAceite, { aceite_motor: 2 }, conBaja)?.id).toBe(1);
    });
    it("una pieza que no gasta insumo no tiene", () => {
      expect(insumoQueCorresponde("Alternador", {}, insumos)).toBeUndefined();
    });
  });
});
