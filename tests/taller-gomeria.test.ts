import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { posiciones } from "../shared/taller/disposicion";
import type { CubiertaBaja } from "../shared/taller/movimientos";
import type { Cubierta, CubiertaEnStock, Vehiculo } from "../shared/taller/tipos";
import { VEHICULOS } from "../src/features/taller/datos";
import { MODELOS } from "../src/features/taller/base";
import { nombreYMedida } from "../src/features/taller/datos-extra";
import { contarGomeria, filasDeGomeria, listaDeGomeria } from "../src/features/taller/gomeria";
import { ListaDeRecorrido, recorridoEnVehiculo } from "../src/features/taller/RecorridoDeCubierta";

/** Gomería: la lista única de cubiertas (puestas, en stock y bajas), su búsqueda, sus filtros y lo que se ve. */

const rol = vi.hoisted(() => ({ ve: true }));
vi.mock("../src/lib/auth", () => ({ usePuedeCargarTaller: () => true, usePuedeVerPrecios: () => rol.ve, usePuedeEditarPrecios: () => rol.ve }));

const estado = vi.hoisted(() => ({ flota: [] as unknown[], stock: [] as unknown[], bajas: [] as unknown[] }));
vi.mock("../src/features/taller/FlotaReal", () => ({ useFlota: () => ({ choferes: [], choferesConId: [], flota: estado.flota }) }));
vi.mock("../src/features/taller/servicio", async (original) => ({ ...(await original<typeof import("../src/features/taller/servicio")>()), useFlotaConLoCargado: (f: unknown[]) => f }));
vi.mock("../src/features/taller/cubiertas-api", () => ({
  useCubiertas: () => ({ error: null, modelos: [], cubiertas: [] }),
  useStock: () => estado.stock,
  useBajas: () => estado.bajas,
}));

import { GomeriaPage } from "../src/features/taller/GomeriaPage";

const base = VEHICULOS.find((v) => v.tipo === "camion" && v.disposicion);
if (!base?.disposicion) throw new Error("hace falta un camión con dibujo en los datos de ejemplo");
const lugares = posiciones(base.disposicion);

const puesta = (numero: number, codigo: string | undefined, kmPrevios: number, uid: string): Cubierta => ({
  uid,
  numero,
  codigo,
  modeloId: "1",
  fecha: "2026-01-01",
  kmInicial: base.km,
  kmPrevios,
  obs: "",
  anteriores: [],
  historial: [],
  balanceos: [],
});

/** Una verde, una roja y una amarilla (según la clase de la posición), todas en «GTP 4325». */
function flotaDePrueba(): Vehiculo[] {
  const ambar = (i: number) => (lugares[i].clase === "resto" ? 120_000 : 160_000);
  const v = {
    ...base,
    patente: "GTP 4325",
    cubiertas: [puesta(lugares[0].numero, "TSM 01", 10_000, "p1"), puesta(lugares[1].numero, "TSM 02", 200_000, "p2"), puesta(lugares[2].numero, undefined, ambar(2), "p3")],
  } as Vehiculo;
  const otro = { ...base, patente: "GBA 8757", cubiertas: [puesta(lugares[0].numero, "ABC 9", 50_000, "p4")] } as Vehiculo;
  return [v, otro];
}

const enStock = (uid: string, codigo: string, estadoDeStock: "nueva" | "usada"): CubiertaEnStock => ({ uid, codigo, modeloId: "1", estado: estadoDeStock, obs: "", historial: [], balanceos: [], kmPrevios: 0 });
const deBaja = (uid: string, codigo: string): CubiertaBaja => ({ uid, codigo, modeloId: "1", fecha: "2026-11-05", patente: "GTP 4325", posicion: 4, km: 120_000, motivo: "Desgaste", obs: "", historial: [], balanceos: [], kmPrevios: 0 });

const filas = () => filasDeGomeria(flotaDePrueba(), [enStock("s1", "TSM 07", "nueva"), enStock("s2", "TSM 08", "usada")], [deBaja("b1", "TSM 30")]);
const codigos = (lista: ReturnType<typeof filas>) => lista.map((f) => f.codigo ?? "—");

beforeEach(() => {
  rol.ve = true;
  estado.flota = flotaDePrueba();
  estado.stock = [enStock("s1", "TSM 07", "nueva"), enStock("s2", "TSM 08", "usada")];
  estado.bajas = [deBaja("b1", "TSM 30")];
});

describe("la lista única", () => {
  it("junta las puestas, el stock y las bajas, con las puestas primero por matrícula y posición", () => {
    const lista = filas();
    expect(lista.map((f) => f.lugar)).toEqual(["puesta", "puesta", "puesta", "puesta", "stock", "stock", "baja"]);
    expect(codigos(lista).slice(0, 4)).toEqual(["ABC 9", "TSM 01", "TSM 02", "—"]);
    expect(lista[0].patente).toBe("GBA 8757");
  });

  it("el total de km incluye los km que ya traía y el color sale del desgaste", () => {
    const lista = filas();
    const t1 = lista.find((f) => f.codigo === "TSM 01");
    const t2 = lista.find((f) => f.codigo === "TSM 02");
    expect(t1?.totalKm).toBe(10_000);
    expect(t1?.color).toBe("verde");
    expect(t2?.totalKm).toBe(200_000);
    expect(t2?.color).toBe("rojo");
    expect(lista.find((f) => f.lugar === "puesta" && f.codigo === undefined)?.color).toBe("ambar");
  });
});

describe("la búsqueda", () => {
  const lista = filas();
  it("por código, con la misma normalización que Stock: «TSM 01», «tsm1» y «01» encuentran la misma", () => {
    for (const q of ["TSM 01", "tsm1", "01"]) expect(codigos(listaDeGomeria(lista, "todas", q))).toContain("TSM 01");
    expect(codigos(listaDeGomeria(lista, "todas", "tsm1"))).toEqual(["TSM 01"]);
  });

  it("encuentra cubiertas en stock y bajas por su código", () => {
    expect(listaDeGomeria(lista, "todas", "TSM 07").map((f) => f.lugar)).toEqual(["stock"]);
    expect(listaDeGomeria(lista, "todas", "tsm30").map((f) => f.lugar)).toEqual(["baja"]);
  });

  it("por matrícula: «4325» trae las puestas de GTP 4325 (y la baja que salió de ahí), no las del otro camión", () => {
    const r = listaDeGomeria(lista, "todas", "4325");
    expect(r.every((f) => f.patente === "GTP 4325")).toBe(true);
    expect(r.filter((f) => f.lugar === "puesta")).toHaveLength(3);
    expect(r.filter((f) => f.lugar === "baja")).toHaveLength(1);
    expect(listaDeGomeria(lista, "todas", "gtp-4325")).toHaveLength(4);
  });

  it("sin nada que coincida devuelve una lista vacía", () => {
    expect(listaDeGomeria(lista, "todas", "zzz999")).toEqual([]);
  });
});

describe("los filtros", () => {
  const lista = filas();
  it("cuentan cada grupo", () => {
    expect(contarGomeria(lista)).toEqual({ todas: 7, puestas: 4, stock: 2, bajas: 1, por_cambiar: 2 });
  });

  it("cada botón trae lo suyo", () => {
    expect(listaDeGomeria(lista, "puestas", "")).toHaveLength(4);
    expect(listaDeGomeria(lista, "stock", "")).toHaveLength(2);
    expect(listaDeGomeria(lista, "bajas", "")).toHaveLength(1);
  });

  it("«Por cambiar» son las puestas en rojo y amarillo, de la más gastada a la menos", () => {
    const r = listaDeGomeria(lista, "por_cambiar", "");
    expect(r.map((f) => f.color)).toEqual(["rojo", "ambar"]);
    expect(r[0].totalKm).toBeGreaterThan(r[1].totalKm);
  });

  it("«Por cambiar»: el rojo va antes que el amarillo aunque tenga menos km (los umbrales cambian según el eje)", () => {
    const resto = lugares.find((l) => l.clase === "resto");
    const traccion = lugares.find((l) => l.clase === "traccion");
    if (!resto || !traccion) throw new Error("hace falta un camión con ejes de tracción y de los otros");
    const v = { ...base, patente: "GTP 1", cubiertas: [puesta(traccion.numero, "AMARILLA", 160_000, "t1"), puesta(resto.numero, "ROJA", 141_000, "r1")] } as Vehiculo;
    const r = listaDeGomeria(filasDeGomeria([v], [], []), "por_cambiar", "");
    expect(r.map((f) => [f.codigo, f.color])).toEqual([
      ["ROJA", "rojo"],
      ["AMARILLA", "ambar"],
    ]);
    expect(r[0].totalKm).toBeLessThan(r[1].totalKm);
  });

  it("el filtro y la búsqueda se combinan", () => {
    expect(listaDeGomeria(lista, "puestas", "tsm 07")).toEqual([]);
    expect(codigos(listaDeGomeria(lista, "por_cambiar", "4325"))).toEqual(["TSM 02", "—"]);
  });
});

const pagina = (url = "/panel/taller/gomeria") => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [url] }, createElement(GomeriaPage)));

describe("lo que se ve", () => {
  it("con datos: dónde está cada una, los conteos de los botones y el link a la ficha", () => {
    const html = pagina();
    expect(html).toContain("Todas (7)");
    expect(html).toContain("Puestas (4)");
    expect(html).toContain("En stock (2)");
    expect(html).toContain("Bajas (1)");
    expect(html).toContain("Por cambiar (2)");
    expect(html).toContain("posición");
    expect(html).toContain('href="/panel/taller/GTP-4325"');
    expect(html).toContain("En stock (nueva)");
    expect(html).toContain("En stock (usada)");
    expect(html).toContain("Baja: Desgaste · 05/11/2026");
    expect(html).toContain('data-color-de-gomeria="rojo"');
    expect(html).toContain("Sin código");
  });

  it("la búsqueda de la URL (?q=) filtra la lista", () => {
    const html = pagina("/panel/taller/gomeria?q=tsm07");
    expect(html).toContain("TSM 07");
    expect(html).not.toContain("TSM 08");
    expect(html).not.toContain("TSM 30");
  });

  it("sin ninguna cubierta dice que todavía no hay; sin coincidencias dice que ninguna coincide", () => {
    estado.flota = [];
    estado.stock = [];
    estado.bajas = [];
    expect(pagina()).toContain("Todavía no hay cubiertas cargadas.");
    estado.flota = flotaDePrueba();
    expect(pagina("/panel/taller/gomeria?q=zzz999")).toContain("Ninguna cubierta coincide.");
  });

  it("no hay ningún botón de mover, editar ni dar de baja", () => {
    const html = pagina();
    for (const texto of ["Editar", "Eliminar", "Sacar", "Mover", "Dar de baja", "+ Agregar"]) expect(html).not.toContain(texto);
  });
});

describe("modelo sin medida cargada", () => {
  it("nombreYMedida pone « · medida» sólo si la medida existe", () => {
    expect(nombreYMedida("Onix HO788", "295/80 R22.5")).toBe("Onix HO788 · 295/80 R22.5");
    expect(nombreYMedida("Onix HO788", "")).toBe("Onix HO788");
    expect(nombreYMedida("Onix HO788", undefined)).toBe("Onix HO788");
  });

  it("la tarjeta de Gomería no deja un «·» suelto", () => {
    MODELOS["sm"] = { id: "sm", nombre: "Onix HO788", medida: "" };
    estado.flota = [];
    estado.bajas = [];
    estado.stock = [{ ...enStock("s9", "TSM 99", "nueva"), modeloId: "sm" }];
    const html = pagina();
    delete MODELOS["sm"];
    expect(html).toContain("Onix HO788");
    expect(html).not.toMatch(/Onix HO788\s*(<[^>]*>\s*)*·/);
  });
});

describe("el recorrido abierto desde Gomería", () => {
  const vehiculo = flotaDePrueba()[0];
  const recorrido = recorridoEnVehiculo(vehiculo, vehiculo.cubiertas[0]);
  const ver = (precio?: number) => renderToStaticMarkup(createElement(ListaDeRecorrido, { recorrido, precioUsd: precio }));

  it("quien ve precios, lo ve", () => {
    expect(ver(300)).toContain("data-costo-por-km");
  });

  it("el encargado no ve ningún precio", () => {
    rol.ve = false;
    const html = ver(300);
    expect(html).not.toContain("data-costo-por-km");
    expect(html).not.toMatch(/US\$/);
  });
});
