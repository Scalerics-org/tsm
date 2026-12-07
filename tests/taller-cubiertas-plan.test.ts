import { describe, expect, it } from "vitest";
import { conRecorrido, kmRecorridosDeCubierta, normalizarCodigo, type FilaDeCubierta, type FilaDeTramo } from "../shared/taller/cubiertas-db";
import {
  ErrorDePlan,
  estadoDesdeFilas,
  planearCompra,
  planearMovimiento,
  planearPoner,
  planearRotacion,
  type CamionParaPlanear,
} from "../shared/taller/cubiertas-plan";
import { codigosDeRango } from "../shared/taller/stock-cubiertas";
import { disposicionDeCamion } from "../shared/taller/flota-real";

/**
 * Las cuentas de las cubiertas guardadas en la base (migración 0062): qué se escribe para cada intención, sin D1 de por medio.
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

const camiones: CamionParaPlanear[] = [
  { id: 1, odometro: 50_000, posiciones: 10 },
  { id: 2, odometro: 80_000, posiciones: 10 },
  { id: 3, odometro: 0, posiciones: 0 },
];

// A en el camión 1 pos 1; B en el camión 1 pos 2; C en el camión 2 pos 1; S en stock; X de baja.
const A = fila({ id: 10, codigo: "A-1", truck_id: 1, posicion: 1, km_inicial: 40_000 });
const B = fila({ id: 11, codigo: "B-1", truck_id: 1, posicion: 2, km_inicial: 42_000 });
const C = fila({ id: 12, codigo: "C-1", truck_id: 2, posicion: 1, km_inicial: 70_000 });
const S = fila({ id: 13, codigo: "S-1", estado: "stock_nueva", truck_id: null, posicion: null, km_inicial: null, fecha_colocacion: null });
const X = fila({ id: 14, estado: "baja", truck_id: null, posicion: null, km_inicial: null, motivo_baja: "fin_de_vida" });
const estado = () => estadoDesdeFilas([A, B, C, S, X], camiones);
const visto = (c: FilaDeCubierta) => ({ id: c.id, version: c.version });

function error(f: () => unknown): ErrorDePlan {
  try {
    f();
  } catch (e) {
    if (e instanceof ErrorDePlan) return e;
    throw e;
  }
  throw new Error("tenía que fallar");
}

describe("kmRecorridosDeCubierta", () => {
  const tramo = (p: Partial<FilaDeTramo>): FilaDeTramo => ({ id: 1, cubierta_id: 1, truck_id: 1, posicion: 1, desde: "2026-01-01", km_desde: 1000, hasta: null, km_hasta: null, ...p });

  it("suma los tramos cerrados (cada uno contra su camión) y el abierto contra el odómetro de hoy", () => {
    const tramos = [
      tramo({ id: 1, truck_id: 1, km_desde: 1000, hasta: "2026-03-01", km_hasta: 11_000 }),
      tramo({ id: 2, truck_id: null, posicion: null, desde: "2026-03-01", km_desde: null, hasta: "2026-04-01", km_hasta: null }),
      tramo({ id: 3, truck_id: 2, km_desde: 70_000, desde: "2026-04-01" }),
    ];
    expect(kmRecorridosDeCubierta(tramos, (id) => (id === 2 ? 75_500 : undefined))).toBe(10_000 + 5_500);
  });

  it("el odómetro corregido para abajo no da km negativos", () => {
    expect(kmRecorridosDeCubierta([tramo({ km_desde: 9_000 })], () => 8_000)).toBe(0);
  });

  it("un tramo abierto de un camión sin odómetro conocido no suma", () => {
    expect(kmRecorridosDeCubierta([tramo({})], () => undefined)).toBe(0);
  });

  it("conRecorrido pone el color sólo a las que están colocadas", () => {
    const t = [tramo({ cubierta_id: 10, km_desde: 40_000 })];
    expect(conRecorrido(A, t, [], () => 50_000).km_recorridos).toBe(10_000);
    expect(conRecorrido(A, t, [], () => 50_000).color).toBe("verde");
    expect(conRecorrido(S, [], [], () => 0).color).toBe("verde");
  });
});

describe("normalizarCodigo y rangos", () => {
  it("el código vacío es null: una cubierta sin número no choca con otra", () => {
    expect(normalizarCodigo("  ")).toBeNull();
    expect(normalizarCodigo(" N-5 ")).toBe("N 5");
    expect(normalizarCodigo(undefined)).toBeNull();
  });

  it("un rango de 1001 a 1040 son 40 códigos", () => {
    const r = codigosDeRango("1001", "1040");
    expect("codigos" in r && r.codigos.length).toBe(40);
    expect("codigos" in r && r.codigos[0]).toBe("TSM 1001");
    expect("codigos" in r && r.codigos[39]).toBe("TSM 1040");
  });

  it("conserva los ceros de adelante y el prefijo", () => {
    expect(codigosDeRango("0098", "0101", "N-")).toEqual({ codigos: ["N 0098", "N 0099", "N 0100", "N 0101"] });
  });

  it("con el prefijo TSM (con o sin espacio) los códigos salen en la forma de mostrar: TSM 01…", () => {
    const esperado = { codigos: ["TSM 01", "TSM 02", "TSM 03", "TSM 04", "TSM 05"] };
    expect(codigosDeRango("01", "05", "TSM")).toEqual(esperado);
    expect(codigosDeRango("01", "05", "TSM ")).toEqual(esperado);
    expect(codigosDeRango("01", "05", "tsm-")).toEqual(esperado);
    const veinticuatro = { codigos: ["TSM 24", "TSM 25", "TSM 26", "TSM 27"] };
    expect(codigosDeRango("24", "27")).toEqual(veinticuatro); // sin prefijo: el TSM está implícito
    expect(codigosDeRango("24", "27", "TSM")).toEqual(veinticuatro);
    expect(codigosDeRango("24", "27", "N-")).toEqual({ codigos: ["N 24", "N 25", "N 26", "N 27"] });
    expect(codigosDeRango("8", "11", "TSM")).toEqual({ codigos: ["TSM 8", "TSM 9", "TSM 10", "TSM 11"] });
  });

  it("una compra con TSM 01 y tsm1 adentro es un repetido (400)", () => {
    expect(error(() => planearCompra({ modelo_id: 1, fecha: "2026-12-05", codigos: ["TSM 01", "tsm1"] })).estado).toBe(400);
  });

  it("rechaza lo que no es un rango", () => {
    expect(codigosDeRango("a", "5")).toHaveProperty("error");
    expect(codigosDeRango("10", "5")).toHaveProperty("error");
    expect(codigosDeRango("1", "500")).toHaveProperty("error");
  });
});

describe("disposicionDeCamion", () => {
  it("la que eligió la oficina gana sobre el texto, y sin elegir se deduce del texto", () => {
    expect(disposicionDeCamion({ type: "TRACTOR DOBLE EJE", clase: "camion", disposicion_taller: "camion-chico" }).id).toBe("camion-chico");
    expect(disposicionDeCamion({ type: "TRACTOR DOBLE EJE", clase: "camion", disposicion_taller: null }).id).toBe("tractor");
    expect(disposicionDeCamion({ type: "TRACTOR DOBLE EJE", clase: "camion", disposicion_taller: "no-existe" }).id).toBe("tractor");
  });
});

describe("planearCompra", () => {
  it("una cubierta por código, y las sin código quedan con null", () => {
    const r = planearCompra({ modelo_id: 2, fecha: "2026-12-05", proveedor: " Michelin ", codigos: ["1001", "", "1003"] });
    expect(r.map((c) => c.codigo)).toEqual(["TSM 1001", null, "TSM 1003"]);
    expect(r[0]).toMatchObject({ modelo_id: 2, estado: "stock_nueva", proveedor: "Michelin", comprada_el: "2026-12-05" });
  });

  it("rechaza un código repetido en la misma compra, sin distinguir mayúsculas", () => {
    expect(error(() => planearCompra({ modelo_id: 1, fecha: "2026-12-05", codigos: ["N-1", "n-1"] })).estado).toBe(400);
  });

  it("rechaza una compra vacía, sin modelo o con la fecha mal", () => {
    expect(error(() => planearCompra({ modelo_id: 1, fecha: "2026-12-05", codigos: [] })).estado).toBe(400);
    expect(error(() => planearCompra({ modelo_id: NaN, fecha: "2026-12-05", codigos: [""] })).estado).toBe(400);
    expect(error(() => planearCompra({ modelo_id: 1, fecha: "5/12/2026", codigos: [""] })).estado).toBe(400);
  });
});

describe("planearPoner", () => {
  it("pone una del stock en una posición vacía: cierra su tramo de stock y abre el del camión", () => {
    const p = planearPoner(estado(), { truck_id: 1, posicion: 5, fecha: "2026-12-10", km: 50_000, cubierta: visto(S) });
    expect(p.vacias).toEqual([{ truck_id: 1, posicion: 5 }]);
    expect(p.cambios).toHaveLength(1);
    expect(p.cambios[0]).toMatchObject({
      id: 13,
      version: 1,
      final: { estado: "en_uso", truck_id: 1, posicion: 5, km_inicial: 50_000 },
      cerrar: { hasta: "2026-12-10", km_hasta: null },
      abrir: { truck_id: 1, posicion: 5, desde: "2026-12-10", km_desde: 50_000 },
    });
  });

  it("la carga inicial: una cubierta nueva (con o sin código) directo en la posición", () => {
    const p = planearPoner(estado(), { truck_id: 2, posicion: 4, fecha: "2026-12-10", km: 80_000, nueva: { modelo_id: 3, codigo: " " } });
    expect(p.cambios[0]).toMatchObject({ id: null, nueva: { modelo_id: 3, codigo: null }, cerrar: null });
  });

  it("una posición ocupada es 409; una que no existe en su disposición, 400; un montacargas no lleva cubiertas", () => {
    expect(error(() => planearPoner(estado(), { truck_id: 1, posicion: 1, fecha: "2026-12-10", km: 1, cubierta: visto(S) })).estado).toBe(409);
    expect(error(() => planearPoner(estado(), { truck_id: 1, posicion: 11, fecha: "2026-12-10", km: 1, cubierta: visto(S) })).estado).toBe(400);
    expect(error(() => planearPoner(estado(), { truck_id: 3, posicion: 1, fecha: "2026-12-10", km: 1, cubierta: visto(S) })).estado).toBe(400);
  });

  it("una cubierta que ya no está en el stock, o con otra versión, es 409", () => {
    expect(error(() => planearPoner(estado(), { truck_id: 1, posicion: 5, fecha: "2026-12-10", km: 1, cubierta: { id: 13, version: 7 } })).estado).toBe(409);
    expect(error(() => planearPoner(estado(), { truck_id: 1, posicion: 5, fecha: "2026-12-10", km: 1, cubierta: visto(C) })).estado).toBe(409);
  });

  it("rechaza un km negativo", () => {
    expect(error(() => planearPoner(estado(), { truck_id: 1, posicion: 5, fecha: "2026-12-10", km: -1, cubierta: visto(S) })).estado).toBe(400);
  });
});

describe("planearMovimiento", () => {
  const base = { fecha: "2026-12-10", km: 50_000 };

  it("sacar a stock usada: cierra el tramo con los km del camión y abre uno en el stock", () => {
    const p = planearMovimiento(estado(), { ...base, cubierta: visto(A), destino: { tipo: "stock" } });
    expect(p.cambios).toEqual([
      {
        id: 10,
        version: 1,
        final: expect.objectContaining({ estado: "stock_usada", truck_id: null, posicion: null }),
        cerrar: { hasta: "2026-12-10", km_hasta: 50_000, motivo: "Cambio para guardarla en el stock de usadas" },
        abrir: { truck_id: null, posicion: null, desde: "2026-12-10", km_desde: null },
      },
    ]);
  });

  it("el recorrido queda escrito con lo que pasó y la nota del usuario, con la patente cuando hay otro camión", () => {
    const conPatentes = estadoDesdeFilas([A, B, C, S, X], [{ ...camiones[0], patente: "GTP 4321" }, { ...camiones[1], patente: "GTP 4400" }, camiones[2]]);
    const p = planearMovimiento(conPatentes, {
      ...base,
      obs: "se gastó el borde",
      cubierta: visto(A),
      destino: { tipo: "mover", truck_id: 2, posicion: 1, ocupante: visto(C), ocupada: "intercambio" },
    });
    expect(p.cambios.find((c) => c.id === 10)!.cerrar!.motivo).toBe("Movida a la posición 1 de GTP 4400 · se gastó el borde");
    expect(p.cambios.find((c) => c.id === 12)!.cerrar!.motivo).toBe("Pasó a la posición 1 de GTP 4321 · se gastó el borde");
  });

  it("dar de baja: queda el motivo y no se abre ningún tramo", () => {
    const p = planearMovimiento(estado(), { ...base, cubierta: visto(A), destino: { tipo: "baja", motivo: "objeto" } });
    expect(p.cambios[0].final).toMatchObject({ estado: "baja", motivo_baja: "objeto", fecha_baja: "2026-12-10" });
    expect(p.cambios[0].abrir).toBeNull();
  });

  it("una baja sin motivo válido es 400; una cubierta ya dada de baja, 409", () => {
    expect(error(() => planearMovimiento(estado(), { ...base, cubierta: visto(A), destino: { tipo: "baja", motivo: "nada" as never } })).estado).toBe(400);
    expect(error(() => planearMovimiento(estado(), { ...base, cubierta: visto(X), destino: { tipo: "stock" } })).estado).toBe(409);
  });

  it("mover a una posición libre del mismo camión usa el km que escribió el usuario y exige que siga libre", () => {
    const p = planearMovimiento(estado(), { ...base, cubierta: visto(A), destino: { tipo: "mover", truck_id: 1, posicion: 7, ocupante: null } });
    expect(p.vacias).toEqual([{ truck_id: 1, posicion: 7 }]);
    expect(p.cambios[0]).toMatchObject({ final: { estado: "en_uso", truck_id: 1, posicion: 7, km_inicial: 50_000 }, abrir: { km_desde: 50_000 } });
  });

  it("mover a otro camión toma el odómetro de ESE camión para el tramo nuevo", () => {
    const p = planearMovimiento(estado(), { ...base, cubierta: visto(A), destino: { tipo: "mover", truck_id: 2, posicion: 7, ocupante: null } });
    expect(p.cambios[0]).toMatchObject({ cerrar: { km_hasta: 50_000 }, final: { truck_id: 2, km_inicial: 80_000 }, abrir: { km_desde: 80_000 } });
  });

  it("intercambio entre camiones: cada una cierra contra su tacógrafo y abre en el lugar de la otra", () => {
    const p = planearMovimiento(estado(), { ...base, cubierta: visto(A), destino: { tipo: "mover", truck_id: 2, posicion: 1, ocupante: visto(C), ocupada: "intercambio" } });
    expect(p.vacias).toEqual([]);
    const a = p.cambios.find((c) => c.id === 10)!;
    const c = p.cambios.find((x) => x.id === 12)!;
    expect(a).toMatchObject({ cerrar: { km_hasta: 50_000 }, final: { truck_id: 2, posicion: 1, km_inicial: 80_000 } });
    expect(c).toMatchObject({ cerrar: { km_hasta: 80_000 }, final: { truck_id: 1, posicion: 1, km_inicial: 50_000 } });
    expect(p.cambios).toHaveLength(2);
  });

  it("si el destino está ocupado, la que estaba puede ir a stock o a baja", () => {
    const aStock = planearMovimiento(estado(), { ...base, cubierta: visto(A), destino: { tipo: "mover", truck_id: 1, posicion: 2, ocupante: visto(B), ocupada: "stock" } });
    expect(aStock.cambios.find((c) => c.id === 11)!.final.estado).toBe("stock_usada");
    const aBaja = planearMovimiento(estado(), { ...base, cubierta: visto(A), destino: { tipo: "mover", truck_id: 1, posicion: 2, ocupante: visto(B), ocupada: { baja: "fin_de_vida" } } });
    expect(aBaja.cambios.find((c) => c.id === 11)!.final).toMatchObject({ estado: "baja", motivo_baja: "fin_de_vida" });
  });

  it("dos personas mueven la misma cubierta: la segunda, con la versión vieja, recibe 409", () => {
    const filas = [A, B, C, S, X];
    const primera = planearMovimiento(estadoDesdeFilas(filas, camiones), { ...base, cubierta: visto(A), destino: { tipo: "stock" } });
    expect(primera.cambios[0].version).toBe(1);
    // La base ya aplicó la primera: la cubierta A subió a la versión 2.
    const despues = estadoDesdeFilas([{ ...A, version: 2, estado: "stock_usada", truck_id: null, posicion: null }, B, C, S, X], camiones);
    const e = error(() => planearMovimiento(despues, { ...base, cubierta: visto(A), destino: { tipo: "baja", motivo: "fin_de_vida" } }));
    expect(e.estado).toBe(409);
    expect(e.message).toMatch(/recargá/);
  });

  it("si mientras tanto alguien puso otra en el destino, o lo ocupó, es 409", () => {
    expect(error(() => planearMovimiento(estado(), { ...base, cubierta: visto(A), destino: { tipo: "mover", truck_id: 1, posicion: 2, ocupante: null } })).estado).toBe(409);
    expect(error(() => planearMovimiento(estado(), { ...base, cubierta: visto(A), destino: { tipo: "mover", truck_id: 1, posicion: 7, ocupante: visto(B) } })).estado).toBe(409);
    expect(error(() => planearMovimiento(estado(), { ...base, cubierta: visto(A), destino: { tipo: "mover", truck_id: 1, posicion: 2, ocupante: { id: 11, version: 9 } } })).estado).toBe(409);
  });

  it("no mueve a la misma posición, ni a una que no existe, ni a un montacargas", () => {
    expect(error(() => planearMovimiento(estado(), { ...base, cubierta: visto(A), destino: { tipo: "mover", truck_id: 1, posicion: 1, ocupante: visto(A) } })).estado).toBe(400);
    expect(error(() => planearMovimiento(estado(), { ...base, cubierta: visto(A), destino: { tipo: "mover", truck_id: 1, posicion: 99, ocupante: null } })).estado).toBe(400);
    expect(error(() => planearMovimiento(estado(), { ...base, cubierta: visto(A), destino: { tipo: "mover", truck_id: 3, posicion: 1, ocupante: null } })).estado).toBe(400);
  });

  it("un km menor al de colocación avisa pero no frena (el odómetro no es monótono)", () => {
    const p = planearMovimiento(estado(), { ...base, km: 100, cubierta: visto(A), destino: { tipo: "stock" } });
    expect(p.avisos).toHaveLength(1);
    expect(p.avisos[0]).toMatch(/menor/);
  });

  it("un km negativo o que no es número es 400", () => {
    expect(error(() => planearMovimiento(estado(), { ...base, km: -5, cubierta: visto(A), destino: { tipo: "stock" } })).estado).toBe(400);
    expect(error(() => planearMovimiento(estado(), { ...base, km: Number.NaN, cubierta: visto(A), destino: { tipo: "stock" } })).estado).toBe(400);
  });

  it("al sacar una se puede poner otra del stock en su lugar, en el mismo plan", () => {
    const p = planearMovimiento(estado(), { ...base, cubierta: visto(A), destino: { tipo: "stock" }, reemplazo: { tipo: "stock", cubierta: visto(S) } });
    expect(p.cambios.map((c) => c.id)).toEqual([10, 13]);
    expect(p.cambios[1]).toMatchObject({ final: { estado: "en_uso", truck_id: 1, posicion: 1, km_inicial: 50_000 } });
  });

  it("o una cargada a mano; y con intercambio no queda lugar libre para reemplazar", () => {
    const manual = planearMovimiento(estado(), { ...base, cubierta: visto(A), destino: { tipo: "baja", motivo: "fin_de_vida" }, reemplazo: { tipo: "manual", modelo_id: 2, codigo: "M-9" } });
    expect(manual.cambios[1]).toMatchObject({ id: null, nueva: { modelo_id: 2, codigo: "M 9" } });
    const swap = planearMovimiento(estado(), {
      ...base,
      cubierta: visto(A),
      destino: { tipo: "mover", truck_id: 1, posicion: 2, ocupante: visto(B), ocupada: "intercambio" },
      reemplazo: { tipo: "stock", cubierta: visto(S) },
    });
    expect(swap.cambios).toHaveLength(2);
  });

  it("una del stock sólo se puede dar de baja (no moverla ni 'sacarla' del stock)", () => {
    expect(error(() => planearMovimiento(estado(), { ...base, cubierta: visto(S), destino: { tipo: "stock" } })).estado).toBe(400);
    expect(planearMovimiento(estado(), { ...base, cubierta: visto(S), destino: { tipo: "baja", motivo: "otro" } }).cambios[0].final.estado).toBe("baja");
  });
});

describe("planearRotacion", () => {
  it("intercambia dos cubiertas del mismo camión", () => {
    const p = planearRotacion(estado(), { truck_id: 1, a: visto(A), b: visto(B), fecha: "2026-12-10", km: 50_000 });
    expect(p.cambios.find((c) => c.id === 10)!.final).toMatchObject({ truck_id: 1, posicion: 2 });
    expect(p.cambios.find((c) => c.id === 11)!.final).toMatchObject({ truck_id: 1, posicion: 1 });
  });

  it("rechaza dos de camiones distintos y la misma dos veces", () => {
    expect(error(() => planearRotacion(estado(), { truck_id: 1, a: visto(A), b: visto(C), fecha: "2026-12-10", km: 1 })).estado).toBe(409);
    expect(error(() => planearRotacion(estado(), { truck_id: 1, a: visto(A), b: visto(A), fecha: "2026-12-10", km: 1 })).estado).toBe(400);
  });
});
