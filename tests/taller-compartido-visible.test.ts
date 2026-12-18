import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Insumo } from "../shared/taller/insumos";
import { camionesDelModelo, patenteConUso } from "../src/features/taller/asignar-modelo";
import { StockConsumibles } from "../src/features/taller/StockConsumibles";

/** El modelo compartido (caja y diferencial) se ve en los dos grupos y cuenta los camiones de los dos tipos (SCAL-314). */

vi.mock("../src/lib/auth", () => ({ usePuedeCargarTaller: () => true, usePuedeVerPrecios: () => false, usePuedeEditarPrecios: () => false }));
vi.mock("../src/features/taller/FlotaReal", () => ({
  useFlota: () => ({ choferes: [], choferesConId: [], flota: [{ id: 1, patente: "GTP 4238" }, { id: 2, patente: "GTP 4382" }, { id: 3, patente: "GTP 4325" }] }),
}));
const datos = vi.hoisted(() => ({ insumos: [] as Insumo[], asignaciones: [] as { truck_id: number; tipo: string; insumo_id: number }[] }));
vi.mock("../src/features/taller/services-api", async (importarOriginal) => {
  const original = await importarOriginal<typeof import("../src/features/taller/services-api")>();
  return { ...original, useServices: () => ({ listo: true, error: null, services: [], insumos: datos.insumos, mecanicos: [], asignaciones: datos.asignaciones }) };
});

const insumo = (id: number, o: Partial<Insumo>): Insumo => ({ id, clase: "filtro", tipo: "caja", marca: "Mann", modelo: "W9023/1", unidad: "u", activo: true, existencia: 14, ...o });
const pantalla = () => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ["/panel/taller/stock"] }, createElement(StockConsumibles, { clase: "filtro" })));

beforeEach(() => {
  datos.insumos = [insumo(9, { tipos_extra: ["diferencial"] }), insumo(11, { tipo: "diferencial", modelo: "OTRO-DIF", tipos_extra: [] })];
  datos.asignaciones = [
    { truck_id: 1, tipo: "caja", insumo_id: 9 },
    { truck_id: 1, tipo: "diferencial", insumo_id: 9 },
    { truck_id: 2, tipo: "diferencial", insumo_id: 9 },
  ];
});

describe("camionesDelModelo y patenteConUso", () => {
  it("cuenta cada camión una sola vez, con todos sus tipos", () => {
    expect(camionesDelModelo(9, datos.asignaciones)).toEqual([
      { truck_id: 1, tipos: ["caja", "diferencial"] },
      { truck_id: 2, tipos: ["diferencial"] },
    ]);
    expect(camionesDelModelo(99, datos.asignaciones)).toEqual([]);
  });
  it("dice para qué lo usa cada uno sólo si el modelo sirve para más de un tipo", () => {
    expect(patenteConUso("GTP 4382", ["diferencial"], { tipos_extra: ["diferencial"] })).toBe("GTP 4382 (diferencial)");
    expect(patenteConUso("GTP 4238", ["caja", "diferencial"], { tipos_extra: ["diferencial"] })).toBe("GTP 4238 (caja y diferencial)");
    expect(patenteConUso("GTP 4238", ["caja"], { tipos_extra: [] })).toBe("GTP 4238");
  });
});

describe("Stock → Filtros con un modelo compartido", () => {
  it("el W9023/1 sale en Caja con todas sus acciones y en Diferencial como «el mismo», sin repetir acciones", () => {
    const html = pantalla();
    expect(html).toContain('data-insumo="9"');
    expect(html.match(/data-insumo="9"/g)).toHaveLength(1);
    expect(html).toContain('data-insumo-compartido="9"');
    expect(html).toContain("Es el mismo de Filtro de caja: mismo stock");
    expect(html).toContain("Ver en Filtro de caja");
    // En el grupo de Diferencial, la fila compartida no trae compra / corregir.
    const compartida = html.slice(html.indexOf('data-insumo-compartido="9"'));
    const hastaElSiguiente = compartida.slice(0, compartida.indexOf("</li>"));
    expect(hastaElSiguiente).not.toContain("data-accion");
  });

  it("«Lo usan N» cuenta los camiones de todos los tipos, sin repetir, diciendo para qué", () => {
    const html = pantalla();
    expect(html).toContain("Lo usan 2: GTP 4238 (caja y diferencial), GTP 4382 (diferencial)");
  });

  it("un modelo que no se comparte no tiene fila compartida ni «También sirve para»", () => {
    datos.insumos = [insumo(11, { tipo: "diferencial", modelo: "SOLO-DIF" })];
    const html = pantalla();
    expect(html).not.toContain("data-insumo-compartido");
    expect(html).not.toContain("data-tipos-extra");
  });
});
