import { afterEach, describe, expect, it, vi } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { borrarObjeto, guardarOLimpiar } from "../api/lib/objetos-r2";

/**
 * SCAL-300: fotos huérfanas en R2. La subida a R2 y el INSERT son dos pasos (R2 no entra en el batch de D1); si el INSERT falla, el
 * objeto quedaba en el bucket sin fila. Y al borrar, un fallo de R2 se tragaba sin dejar ni la clave en el log.
 */

const SECRET = "test-secret-tsm";
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1]);

afterEach(() => vi.restoreAllMocks());

/** Un bucket de mentira que anota lo que se sube y se borra; `fallaBorrar` / `fallaPutNumero` lo hacen fallar. */
function bucket(opts: { fallaBorrar?: boolean; fallaPutNumero?: number } = {}) {
  const puestos: string[] = [];
  const borrados: string[] = [];
  const r2 = {
    put: async (k: string) => {
      if (opts.fallaPutNumero === puestos.length + 1) throw new Error("R2 caído al subir");
      puestos.push(k);
    },
    delete: async (k: string) => {
      if (opts.fallaBorrar) throw new Error("R2 caído al borrar");
      borrados.push(k);
    },
  } as unknown as R2Bucket;
  return { r2, puestos, borrados };
}

/** Una base de mentira: `falla` es la parte de un INSERT que tiene que romper. */
function fakeDB(role: string, opts: { falla?: string; foto?: Record<string, unknown> } = {}) {
  const viaje = {
    id: 1, template_id: null, provider_name: "P", origin: "A", remite: null, destination: "B", destinatario: null, driver_id: 1, truck_id: 1,
    cargo_type: "Varios", kilos: null, field_values: "{}", status: "EN_CURSO", started_at: "2026-12-01 07:00:00", finished_at: null, notes: null,
    created_at: "2026-12-01 07:00:00", segments: "[]", kilometros: null, edited_by: null, edited_at: null, factura_numero: null, facturado_at: null,
    facturado_by: null, driver_name: "C", truck_plate: "X 1",
  };
  const borradas: unknown[][] = [];
  const db = {
    prepare(sql: string) {
      const s = sql.toLowerCase();
      let binds: unknown[] = [];
      const stmt: any = {
        bind: (...b: unknown[]) => ((binds = b), stmt),
        first: async () => {
          if (s.includes("from users")) return { id: 2, role };
          if (s.includes("from trip_photos")) return opts.foto ?? null;
          if (s.includes("from trips")) return viaje;
          if (s.includes("from drivers")) return { id: 1, status: "activo", default_truck_id: 1 };
          if (s.includes("select camara_frio from trucks")) return { camara_frio: 1 };
          return null;
        },
        all: async () => ({ results: [] }),
        run: async () => {
          if (opts.falla && s.includes(opts.falla)) throw new Error("D1 se cayó en el INSERT");
          if (s.startsWith("delete from trip_photos")) borradas.push(binds);
          return { meta: { last_row_id: 7 } };
        },
      };
      return stmt;
    },
    batch: async () => [],
  } as unknown as D1Database;
  return { db, borradas };
}

const archivo = (n = "f.jpg") => new File([JPG], n, { type: "image/jpeg" });
async function pedir(url: string, method: string, role: string, env: object, body?: FormData) {
  const token = await signToken({ id: 2, name: "X", role, driver_id: 1, truck_id: 1, email: null } as never, SECRET);
  return app.request(url, { method, headers: { authorization: `Bearer ${token}` }, body }, { JWT_SECRET: SECRET, ...env } as never);
}

describe("los ayudantes", () => {
  it("borrarObjeto no tira si R2 falla, y deja la clave en el log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { r2 } = bucket({ fallaBorrar: true });
    await expect(borrarObjeto(r2, "trips/1/carga-123.jpg", "prueba")).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain("trips/1/carga-123.jpg");
  });

  it("guardarOLimpiar borra lo subido y vuelve a tirar el MISMO error si el guardado falla", async () => {
    const { r2, borrados } = bucket();
    const error = new Error("se cayó");
    await expect(guardarOLimpiar(r2, ["a.jpg", null, "b.jpg"], "x", async () => Promise.reject(error))).rejects.toBe(error);
    expect(borrados).toEqual(["a.jpg", "b.jpg"]);
  });

  it("y si el guardado sale bien no borra nada", async () => {
    const { r2, borrados } = bucket();
    await expect(guardarOLimpiar(r2, ["a.jpg"], "x", async () => 5)).resolves.toBe(5);
    expect(borrados).toEqual([]);
  });
});

describe("POST /api/photos", () => {
  it("si el INSERT falla, el objeto que ya se subió se borra", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { r2, puestos, borrados } = bucket();
    const { db } = fakeDB("encargado", { falla: "insert into trip_photos" });
    const fd = new FormData();
    fd.append("file", archivo());
    fd.append("trip_id", "1");
    fd.append("kind", "carga");
    const res = await pedir("/api/photos", "POST", "encargado", { DB: db, FOTOS: r2 }, fd);
    expect(res.status).toBe(500);
    expect(puestos).toHaveLength(1);
    expect(borrados).toEqual(puestos);
  });

  it("si todo sale bien no se borra nada", async () => {
    const { r2, puestos, borrados } = bucket();
    const { db } = fakeDB("encargado");
    const fd = new FormData();
    fd.append("file", archivo());
    fd.append("trip_id", "1");
    fd.append("kind", "carga");
    expect((await pedir("/api/photos", "POST", "encargado", { DB: db, FOTOS: r2 }, fd)).status).toBe(201);
    expect(puestos).toHaveLength(1);
    expect(borrados).toEqual([]);
  });
});

describe("DELETE /api/photos/:id", () => {
  const foto = { id: 9, trip_id: 1, r2_key: "trips/1/carga-999.jpg", kind: "carga", taken_at: "2026-12-01 08:00:00", segment_sid: null };

  it("borra la fila y el objeto", async () => {
    const { r2, borrados } = bucket();
    const { db, borradas } = fakeDB("encargado", { foto });
    const res = await pedir("/api/photos/9", "DELETE", "encargado", { DB: db, FOTOS: r2 });
    expect(res.status).toBe(200);
    expect(borradas).toHaveLength(1);
    expect(borrados).toEqual(["trips/1/carga-999.jpg"]);
  });

  it("si R2 falla al borrar, responde igual (la fila ya no está) y la clave queda en el log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { r2 } = bucket({ fallaBorrar: true });
    const { db, borradas } = fakeDB("encargado", { foto });
    const res = await pedir("/api/photos/9", "DELETE", "encargado", { DB: db, FOTOS: r2 });
    expect(res.status).toBe(200);
    expect(borradas).toHaveLength(1);
    expect(log.mock.calls.some((l) => String(l[0]).includes("trips/1/carga-999.jpg"))).toBe(true);
  });
});

describe("POST /api/fuel (tacógrafo + boleta)", () => {
  const surtida = (extra: Record<string, string> = {}) => {
    const fd = new FormData();
    fd.append("odometer_km", "100000");
    fd.append("liters", "200");
    fd.append("truck_id", "1");
    fd.append("file", archivo("tacografo.jpg"));
    fd.append("boleta", archivo("boleta.jpg"));
    for (const [k, v] of Object.entries(extra)) fd.append(k, v);
    return fd;
  };

  it("si el INSERT falla, se borran las dos fotos", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { r2, puestos, borrados } = bucket();
    const { db } = fakeDB("admin", { falla: "insert into fuel_logs" });
    const res = await pedir("/api/fuel", "POST", "admin", { DB: db, FOTOS: r2 }, surtida());
    expect(res.status).toBe(500);
    expect(puestos).toHaveLength(2);
    expect([...borrados].sort()).toEqual([...puestos].sort());
  });

  it("si falla la SEGUNDA foto, la primera ya subida se borra", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { r2, puestos, borrados } = bucket({ fallaPutNumero: 2 });
    const { db } = fakeDB("admin");
    const res = await pedir("/api/fuel", "POST", "admin", { DB: db, FOTOS: r2 }, surtida());
    expect(res.status).toBe(500);
    expect(puestos).toHaveLength(1);
    expect(borrados).toEqual(puestos);
  });

  it("una fecha inválida da 400 ANTES de subir nada", async () => {
    const { r2, puestos } = bucket();
    const { db } = fakeDB("admin");
    const res = await pedir("/api/fuel", "POST", "admin", { DB: db, FOTOS: r2 }, surtida({ fecha: "ayer" }));
    expect(res.status).toBe(400);
    expect(puestos).toEqual([]);
  });
});

describe("POST /api/frio (boleta de la cámara)", () => {
  it("si el INSERT falla, se borra la boleta", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { r2, puestos, borrados } = bucket();
    const { db } = fakeDB("admin", { falla: "insert into surtidas_frio" });
    const fd = new FormData();
    fd.append("liters", "50");
    fd.append("truck_id", "1");
    fd.append("boleta", archivo("boleta.jpg"));
    const res = await pedir("/api/frio", "POST", "admin", { DB: db, FOTOS: r2 }, fd);
    expect(res.status).toBe(500);
    expect(puestos).toHaveLength(1);
    expect(borrados).toEqual(puestos);
  });
});
