import { beforeEach, describe, expect, it } from "vitest";
import { guardarService, marcarPasado, servicesDeLaMaqueta, volverALosDatosDeEjemplo } from "../src/features/taller/servicio";
import type { Service, Vehiculo } from "@shared/taller/tipos";

/**
 * Los services que Raúl cargó en la maqueta viven en el navegador. Pasarlos al sistema no los borra: se marcan como pasados, y lo de la
 * maqueta sólo se limpia cuando ya no queda ninguno por pasar o cuando la persona elige descartarlo.
 */

const camion = { patente: "GTP 4371" } as Vehiculo;
const service = (id: string, km: number): Service => ({ id, tipos: ["A"], fecha: "2026-11-20", km, chofer: "Pedro", mecanico: "Raúl", obs: "", items: [] });

beforeEach(() => volverALosDatosDeEjemplo());

describe("pasar los services de la maqueta al sistema", () => {
  it("al pasar uno, los demás siguen ahí (no se borra nada solo)", () => {
    guardarService(camion, service("a", 100_000));
    guardarService(camion, service("b", 110_000));
    marcarPasado("a");
    expect(servicesDeLaMaqueta("GTP 4371").map((s) => s.id).sort()).toEqual(["a", "b"]);
  });

  it("cuando se pasó el último, recién ahí se limpia lo de la maqueta", () => {
    guardarService(camion, service("a", 100_000));
    guardarService(camion, service("b", 110_000));
    marcarPasado("a");
    marcarPasado("b");
    expect(servicesDeLaMaqueta("GTP 4371")).toEqual([]);
  });

  it("descartar borra todo lo de la maqueta, pasado o no", () => {
    guardarService(camion, service("a", 100_000));
    volverALosDatosDeEjemplo();
    expect(servicesDeLaMaqueta("GTP 4371")).toEqual([]);
  });
});
