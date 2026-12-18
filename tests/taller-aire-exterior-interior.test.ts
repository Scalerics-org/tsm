import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { COMPONENTES_DE_LA_PIEZA } from "../shared/taller/componentes";
import { TIPOS_DE_INSUMO, tipoDeInsumo, tipoDeLaPieza, tiposDeLaClase, tiposParaElegir, type Insumo } from "../shared/taller/insumos";
import { PIEZA, SECCION, TIPOS_DE_SERVICE } from "../shared/taller/tipos-de-service";
import { modeloQueUsaDelMismoTipo } from "../src/features/taller/asignar-modelo";
import { baseReal } from "./helpers/d1-real";

/** Filtro de aire exterior e interior, filtro de agua y el tipo viejo (SCAL-314). */

describe("los tipos de insumo", () => {
  it("hay dos filtros de aire, cada uno con su pieza, y el viejo queda como legado", () => {
    expect(tipoDeInsumo("aire_exterior")).toMatchObject({ clase: "filtro", pieza: PIEZA.filtroAireExterior, nombre: "Filtro de aire exterior" });
    expect(tipoDeInsumo("aire_interior")).toMatchObject({ clase: "filtro", pieza: PIEZA.filtroAireInterior, nombre: "Filtro de aire interior" });
    expect(tipoDeInsumo("aire_motor")).toMatchObject({ legado: true, pieza: PIEZA.filtroAire });
    expect(tiposParaElegir("filtro").map((t) => t.id)).not.toContain("aire_motor");
    expect(tiposDeLaClase("filtro").map((t) => t.id)).toContain("aire_motor");
  });

  it("el filtro de agua no se mezcla con el líquido refrigerante (id «agua», de la clase aceite)", () => {
    expect(tipoDeInsumo("filtro_agua")).toMatchObject({ clase: "filtro", nombre: "Filtro de agua", pieza: PIEZA.filtroAgua, unidad: "u" });
    expect(tipoDeInsumo("agua")).toMatchObject({ clase: "aceite", pieza: PIEZA.aguaMotor });
    const ids = TIPOS_DE_INSUMO.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    const piezas = TIPOS_DE_INSUMO.map((t) => t.pieza);
    expect(new Set(piezas).size).toBe(piezas.length);
  });

  it("la pieza vieja sigue resolviendo a su tipo (los services viejos se ven y se editan)", () => {
    expect(tipoDeLaPieza(PIEZA.filtroAire)?.id).toBe("aire_motor");
  });

  it("los services de motor A y C traen las dos piezas de aire y no la vieja", () => {
    for (const codigo of ["A", "C"]) {
      const piezas = TIPOS_DE_SERVICE.find((t) => t.codigo === codigo)!.items.map((i) => i.pieza);
      expect(piezas).toContain(PIEZA.filtroAireExterior);
      expect(piezas).toContain(PIEZA.filtroAireInterior);
      expect(piezas).not.toContain(PIEZA.filtroAire);
    }
  });

  it("las piezas nuevas cuentan como componente del motor (y la vieja también)", () => {
    for (const p of [PIEZA.filtroAireExterior, PIEZA.filtroAireInterior, PIEZA.filtroAgua, PIEZA.filtroAire]) expect(COMPONENTES_DE_LA_PIEZA[p]).toEqual(["motor"]);
  });
});

describe("«Matrículas que lo usan»: el aviso de «cambian de modelo»", () => {
  const insumo = (id: number, tipo: string): Insumo => ({ id, clase: "filtro", tipo, marca: "", modelo: `M${id}`, unidad: "u", activo: true, existencia: 1 });
  const insumos = [insumo(23, "aire_exterior"), insumo(30, "aire_exterior"), insumo(17, "aire_interior")];
  const asignaciones = [
    { truck_id: 1, tipo: "aire_exterior", insumo_id: 23 },
    { truck_id: 1, tipo: "aire_interior", insumo_id: 17 },
  ];
  it("un exterior no pisa al interior del mismo camión", () => {
    expect(modeloQueUsaDelMismoTipo(1, insumos[1], asignaciones, insumos)?.id).toBe(23); // sí pisa al otro exterior
    expect(modeloQueUsaDelMismoTipo(1, insumo(99, "aire_interior"), asignaciones, insumos)?.id).toBe(17);
  });
  it("sin otro modelo del mismo tipo no hay aviso", () => {
    expect(modeloQueUsaDelMismoTipo(2, insumos[1], asignaciones, insumos)).toBeUndefined();
    expect(modeloQueUsaDelMismoTipo(1, insumos[0], asignaciones, insumos)).toBeUndefined();
    // El camión 1 tiene el 17 como interior: al elegir un modelo exterior nuevo no se avisa por el interior.
    expect(modeloQueUsaDelMismoTipo(1, insumo(50, "aire_exterior"), [{ truck_id: 1, tipo: "aire_interior", insumo_id: 17 }], insumos)).toBeUndefined();
  });
});

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { t1: 0, t2: 0, mecanico: 0 };

async function api(method: string, url: string, json?: unknown) {
  const token = await signToken({ id: ids.mecanico, name: "m", role: "mecanico", driver_id: null, truck_id: null, email: null } as any, SECRET);
  const res = await app.request(
    `/api${url}`,
    { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: json === undefined || method === "GET" ? undefined : JSON.stringify(json) },
    { DB: base.db, JWT_SECRET: SECRET } as any,
  );
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}
const camion = async (plate: string) =>
  (await base.db.prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, 'CAMION CHICO', 0, 10000, 0, 'disponible', 'camion')").bind(plate).run()).meta.last_row_id as number;
const crear = async (tipo: string, modelo: string) => (await api("POST", "/taller/insumos", { tipo, marca: "", modelo })).body.data as Insumo;
const compra = (id: number, cantidad: number) => api("POST", `/taller/insumos/${id}/movimientos`, { tipo: "compra", cantidad, fecha: "2026-12-01" });
const existencia = async (id: number) => ((await api("GET", "/taller/insumos")).body.data as any[]).find((i) => i.id === id).existencia as number;
const asignacionesDe = async (truck: number) => ((await api("GET", "/taller/asignaciones")).body.data as any[]).filter((a) => a.truck_id === truck).map((a) => [a.tipo, a.insumo_id]).sort();

beforeAll(async () => {
  base = await baseReal();
  ids.t1 = await camion("AIR 0001");
  ids.t2 = await camion("AIR 0002");
  ids.mecanico = (await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES ('m@air.test', 'x', 'm', 'mecanico')").run()).meta.last_row_id as number;
}, 240_000);
afterAll(async () => {
  await base?.cerrar();
});

describe("modelos de aire y de agua por la API", () => {
  it("un modelo nuevo no se puede crear con el tipo viejo, pero sí exterior, interior y filtro de agua", async () => {
    expect((await api("POST", "/taller/insumos", { tipo: "aire_motor", marca: "", modelo: "NUEVO" })).status).toBe(400);
    for (const tipo of ["aire_exterior", "aire_interior", "filtro_agua"]) expect((await api("POST", "/taller/insumos", { tipo, marca: "", modelo: `X-${tipo}` })).status).toBe(201);
  });

  it("asignar un exterior y un interior a la misma matrícula no se pisan, en cualquier orden", async () => {
    const ext = await crear("aire_exterior", "P953210");
    const int = await crear("aire_interior", "P636521");
    expect((await api("PUT", `/taller/insumos/${ext.id}/camiones`, { truck_ids: [ids.t1] })).body.data.cambiaron).toEqual([]);
    const r = await api("PUT", `/taller/insumos/${int.id}/camiones`, { truck_ids: [ids.t1] });
    expect(r.body.data.cambiaron).toEqual([]);
    expect(await asignacionesDe(ids.t1)).toEqual([["aire_exterior", ext.id], ["aire_interior", int.id]].sort());
    // Otro exterior para el mismo camión sí reemplaza al exterior, y deja el interior.
    const ext2 = await crear("aire_exterior", "P953211");
    const r2 = await api("PUT", `/taller/insumos/${ext2.id}/camiones`, { truck_ids: [ids.t1] });
    expect(r2.body.data.cambiaron).toEqual([{ truck_id: ids.t1, antes: ext.id }]);
    expect(await asignacionesDe(ids.t1)).toEqual([["aire_exterior", ext2.id], ["aire_interior", int.id]].sort());
  });

  it("un service con las dos piezas de aire y el filtro de agua descuenta cada uno de su stock", async () => {
    const ext = await crear("aire_exterior", "S-EXT");
    const int = await crear("aire_interior", "S-INT");
    const agua = await crear("filtro_agua", "S-AGUA");
    for (const i of [ext, int, agua]) await compra(i.id, 5);
    const item = (pieza: string, insumo_id: number) => ({ seccion: SECCION.filtros, pieza, accion: "nuevo", insumo_id, cantidad: 1 });
    const s = await api("POST", "/taller/services", {
      truck_id: ids.t2,
      fecha: "2026-12-04",
      km: 10000,
      tipos: ["A"],
      items: [item(PIEZA.filtroAireExterior, ext.id), item(PIEZA.filtroAireInterior, int.id), item(PIEZA.filtroAgua, agua.id)],
    });
    expect(s.status).toBe(201);
    expect(await existencia(ext.id)).toBe(4);
    expect(await existencia(int.id)).toBe(4);
    expect(await existencia(agua.id)).toBe(4);
  });

  it("lo viejo no se rompe: un modelo del tipo viejo se ve, se edita y un service con la pieza vieja se guarda", async () => {
    const legado = (await base.db.prepare("INSERT INTO insumos (clase, tipo, marca, modelo, unidad, activo) VALUES ('filtro', 'aire_motor', 'Mann', 'VIEJO-1', 'u', 1)").run()).meta.last_row_id as number;
    await compra(legado, 3);
    expect(((await api("GET", "/taller/insumos")).body.data as any[]).find((i) => i.id === legado)).toMatchObject({ tipo: "aire_motor", existencia: 3 });
    expect((await api("PATCH", `/taller/insumos/${legado}`, { modelo: "VIEJO-1 / VIEJO-2" })).status).toBe(200);
    const s = await api("POST", "/taller/services", {
      truck_id: ids.t2,
      fecha: "2026-12-05",
      km: 10100,
      tipos: ["A"],
      items: [{ seccion: SECCION.filtros, pieza: PIEZA.filtroAire, accion: "nuevo", insumo_id: legado, cantidad: 1 }],
    });
    expect(s.status).toBe(201);
    expect(await existencia(legado)).toBe(2);
    const detalle = await api("GET", `/taller/services/${s.body.data.id}`);
    expect(detalle.body.data.items[0]).toMatchObject({ pieza: PIEZA.filtroAire, insumo_id: legado });
  });
});
