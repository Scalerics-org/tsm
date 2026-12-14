import { describe, expect, it, vi } from "vitest";
import {
  CLAVE_RECARGA,
  VENTANA_RECARGA_MS,
  importarConRecarga,
  recargarUnaVez,
  type EntornoDeRecarga,
} from "../src/lib/recarga-por-version";

function entornoFalso(inicial: Record<string, string> = {}, hora = 1_000_000) {
  const almacen = new Map(Object.entries(inicial));
  let ahora = hora;
  const entorno: EntornoDeRecarga & { avanzar: (ms: number) => void; almacen: Map<string, string> } = {
    ahora: () => ahora,
    leer: (c) => almacen.get(c) ?? null,
    guardar: (c, v) => void almacen.set(c, v),
    borrar: (c) => void almacen.delete(c),
    recargar: vi.fn(),
    avanzar: (ms) => {
      ahora += ms;
    },
    almacen,
  };
  return entorno;
}

describe("recargarUnaVez", () => {
  it("el primer fallo recarga y deja la marca", () => {
    const e = entornoFalso();
    expect(recargarUnaVez(e)).toBe(true);
    expect(e.recargar).toHaveBeenCalledTimes(1);
    expect(e.almacen.get(CLAVE_RECARGA)).toBe("1000000");
  });

  it("un segundo fallo dentro de la ventana no recarga", () => {
    const e = entornoFalso();
    recargarUnaVez(e);
    e.avanzar(VENTANA_RECARGA_MS - 1);
    expect(recargarUnaVez(e)).toBe(false);
    expect(e.recargar).toHaveBeenCalledTimes(1);
  });

  it("pasada la ventana vuelve a poder recargar", () => {
    const e = entornoFalso();
    recargarUnaVez(e);
    e.avanzar(VENTANA_RECARGA_MS);
    expect(recargarUnaVez(e)).toBe(true);
    expect(e.recargar).toHaveBeenCalledTimes(2);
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

  it("si sale bien limpia la marca de una recarga anterior", async () => {
    const e = entornoFalso({ [CLAVE_RECARGA]: "1000000" });
    await importarConRecarga(() => Promise.resolve({ default: 1 }), e);
    expect(e.almacen.has(CLAVE_RECARGA)).toBe(false);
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

  it("el segundo fallo dentro de la ventana no recarga y propaga el error", async () => {
    const e = entornoFalso({ [CLAVE_RECARGA]: "1000000" });
    await expect(importarConRecarga(() => Promise.reject(new Error("chunk")), e)).rejects.toThrow("chunk");
    expect(e.recargar).not.toHaveBeenCalled();
  });
});
