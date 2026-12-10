import { describe, expect, it } from "vitest";
import { bateriasDelVehiculo, marcaDeLaFlota, textoDeGarantia, type DatosDeBaterias, type PuestaDeLaBase } from "../src/features/taller/baterias-vista";

const HOY = "2026-12-10";
const puesta = (p: Partial<PuestaDeLaBase>): PuestaDeLaBase => ({
  id: 1, bateria_id: 1, truck_id: 7, posicion: 1, desde: "2026-01-01", hasta: null, donde: "", mecanico_id: null, mecanico_texto: null, mecanico_nombre: null,
  driver_id: null, chofer_texto: null, chofer_nombre: null, destino_salida: null, motivo: "", ...p,
});
const datos = (extra: Partial<DatosDeBaterias> = {}): DatosDeBaterias => ({
  modelos: [{ id: 1, marca: "Moura", modelo: "M180", amperes: 180, garantia_meses: 18, activo: 1 }],
  baterias: [{ id: 1, modelo_id: 1, codigo: "B1", fecha_compra: "2025-06-10", proveedor: "", estado: "puesta", obs: "", version: 2 }],
  puestas: [puesta({})],
  vehiculos: [{ id: 7, plate: "BAT 7", clase: "camion", baterias_cantidad: null }, { id: 8, plate: "REM 8", clase: "remolque", baterias_cantidad: null }],
  ...extra,
});
const fmt = (iso: string) => iso.split("-").reverse().join("/");

describe("las baterías de un vehículo, para la pantalla", () => {
  it("un camión tiene 2 posiciones, una ocupada y una vacía; un remolque 0", () => {
    const b = bateriasDelVehiculo(datos(), 7, HOY);
    expect(b.cantidad).toBe(2);
    expect(b.posiciones.map((p) => p.puesta != null)).toEqual([true, false]);
    expect(bateriasDelVehiculo(datos(), 8, HOY)).toMatchObject({ cantidad: 0, posiciones: [], peor: null });
  });

  it("la garantía cuenta desde la compra: a 2 meses justos del vencimiento ya marca ámbar; vencida, rojo", () => {
    expect(bateriasDelVehiculo(datos(), 7, "2026-10-09").peor).toBe("verde");
    expect(marcaDeLaFlota(datos(), 7, "2026-10-09")).toBeNull();
    expect(marcaDeLaFlota(datos(), 7, "2026-10-10")).toBe("ambar");
    expect(marcaDeLaFlota(datos(), 7, "2026-12-10")).toBe("ambar");
    expect(marcaDeLaFlota(datos(), 7, "2026-12-11")).toBe("rojo");
  });

  it("sin fecha de compra cuenta desde la colocación", () => {
    const d = datos({ baterias: [{ id: 1, modelo_id: 1, codigo: null, fecha_compra: null, proveedor: "", estado: "puesta", obs: "", version: 2 }] });
    expect(bateriasDelVehiculo(d, 7, HOY).posiciones[0].garantia).toMatchObject({ desde: "2026-01-01", vence: "2027-07-01", estado: "verde" });
  });

  it("lo cerrado va a la historia, lo más reciente primero, y no marca nada", () => {
    const d = datos({
      puestas: [
        puesta({ id: 1, hasta: "2026-03-01", destino_salida: "stock" }),
        puesta({ id: 2, hasta: "2026-09-01", destino_salida: "baja", motivo: "se rompió en garantía" }),
      ],
    });
    const b = bateriasDelVehiculo(d, 7, "2027-06-01");
    expect(b.historia.map((h) => h.id)).toEqual([2, 1]);
    expect(b.peor).toBeNull();
    expect(marcaDeLaFlota(d, 7, "2027-06-01")).toBeNull();
  });

  it("las frases: en garantía, por vencer (con los días) y vencida", () => {
    const g = (hoy: string) => bateriasDelVehiculo(datos(), 7, hoy).posiciones[0].garantia!;
    expect(textoDeGarantia(g("2026-08-01"), "2026-08-01", fmt)).toBe("En garantía hasta el 10/12/2026");
    expect(textoDeGarantia(g("2026-11-20"), "2026-11-20", fmt)).toBe("La garantía vence el 10/12/2026 (faltan 20 días)");
    expect(textoDeGarantia(g("2026-12-10"), "2026-12-10", fmt)).toBe("La garantía vence hoy (10/12/2026)");
    expect(textoDeGarantia(g("2026-12-11"), "2026-12-11", fmt)).toBe("Garantía vencida el 10/12/2026 (hace 1 día)");
  });
});
