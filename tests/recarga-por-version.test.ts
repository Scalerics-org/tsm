import { describe, expect, it, vi } from "vitest";
import { CLAVE_RECARGA, importarConRecarga, recargarUnaVez, type EntornoDeRecarga } from "../src/lib/recarga-por-version";

/**
 * SCAL-286 / SCAL-298: recargar UNA vez por versión (no por tiempo) cuando una pantalla diferida no carga, y nunca sin señal.
 */

function entornoFalso(opciones: { version?: string | null; enLinea?: boolean; inicial?: Record<string, string> } = {}) {
  const almacen = new Map(Object.entries(opciones.inicial ?? {}));
  const entorno: EntornoDeRecarga & { almacen: Map<string, string>; version: () => string | null; cambiarVersion: (v: string) => void } = {
    leer: (c) => almacen.get(c) ?? null,
    guardar: (c, v) => void almacen.set(c, v),
    recargar: vi.fn(),
    enLinea: () => opciones.enLinea ?? true,
    version: () => (opciones.version === undefined ? "index-AAA.js" : opciones.version),
    cambiarVersion: (v) => void (entorno.version = () => v),
    almacen,
  };
  return entorno;
}

describe("recargarUnaVez", () => {
  it("el primer fallo recarga y deja la versión en la marca", () => {
    const e = entornoFalso();
    expect(recargarUnaVez(e)).toBe(true);
    expect(e.recargar).toHaveBeenCalledTimes(1);
    expect(e.almacen.get(CLAVE_RECARGA)).toBe("index-AAA.js");
  });

  it("el segundo fallo de la MISMA versión no recarga, pase el tiempo que pase (nada de bucles con poca señal)", () => {
    vi.useFakeTimers();
    try {
      const e = entornoFalso();
      recargarUnaVez(e);
      for (const ms of [1_000, 11_000, 60_000, 3_600_000]) {
        vi.advanceTimersByTime(ms);
        expect(recargarUnaVez(e)).toBe(false);
      }
      expect(e.recargar).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("después de un deploy nuevo (otra versión) vuelve a poder recargar, una vez", () => {
    const e = entornoFalso();
    recargarUnaVez(e);
    e.cambiarVersion("index-BBB.js");
    expect(recargarUnaVez(e)).toBe(true);
    expect(recargarUnaVez(e)).toBe(false);
    expect(e.recargar).toHaveBeenCalledTimes(2);
    expect(e.almacen.get(CLAVE_RECARGA)).toBe("index-BBB.js");
  });

  it("sin señal no recarga ni deja marca", () => {
    const e = entornoFalso({ enLinea: false });
    expect(recargarUnaVez(e)).toBe(false);
    expect(e.recargar).not.toHaveBeenCalled();
    expect(e.almacen.size).toBe(0);
  });

  it("en desarrollo (sin versión) recarga una vez por sesión", () => {
    const e = entornoFalso({ version: null });
    expect(recargarUnaVez(e)).toBe(true);
    expect(recargarUnaVez(e)).toBe(false);
  });

  it("sin almacenamiento no recarga (no se podría garantizar una sola vez)", () => {
    const e = entornoFalso();
    e.leer = () => {
      throw new Error("bloqueado");
    };
    expect(recargarUnaVez(e)).toBe(false);
    expect(e.recargar).not.toHaveBeenCalled();
  });
});

describe("importarConRecarga", () => {
  it("si el import sale bien devuelve el módulo y no toca nada", async () => {
    const e = entornoFalso();
    await expect(importarConRecarga(() => Promise.resolve({ default: 1 }), e)).resolves.toEqual({ default: 1 });
    expect(e.recargar).not.toHaveBeenCalled();
    expect(e.almacen.size).toBe(0);
  });

  it("el primer fallo recarga y la promesa queda pendiente", async () => {
    const e = entornoFalso();
    let resuelta = false;
    void importarConRecarga(() => Promise.reject(new Error("chunk")), e).then(
      () => (resuelta = true),
      () => (resuelta = true),
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(e.recargar).toHaveBeenCalledTimes(1);
    expect(resuelta).toBe(false);
  });

  it("el segundo fallo de la misma versión propaga el error y no recarga", async () => {
    const e = entornoFalso({ inicial: { [CLAVE_RECARGA]: "index-AAA.js" } });
    await expect(importarConRecarga(() => Promise.reject(new Error("chunk")), e)).rejects.toThrow("chunk");
    expect(e.recargar).not.toHaveBeenCalled();
  });

  it("con la app abierta y sin señal, el fallo no recarga: propaga el error para que se vea el aviso", async () => {
    const e = entornoFalso({ enLinea: false });
    await expect(importarConRecarga(() => Promise.reject(new Error("Failed to fetch")), e)).rejects.toThrow("Failed to fetch");
    expect(e.recargar).not.toHaveBeenCalled();
  });
});
