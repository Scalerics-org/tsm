import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import type { Insumo } from "../shared/taller/insumos";
import { AYUDA_DEL_MODELO, EditarNombreDeInsumo } from "../src/features/taller/EditarNombreDeInsumo";
import { modeloCoincide } from "../src/features/taller/buscar-insumos";
import { baseReal } from "./helpers/d1-real";

/** «Editar nombre» (SCAL-313): el PATCH con un modelo con barra (el equivalente), el tope de 80 y la pantalla. */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { admin: 0, encargado: 0, mecanico: 0, lector: 0 };
type Rol = "admin" | "encargado" | "mecanico" | "lector";

async function api(method: string, url: string, rol: Rol, json?: unknown) {
  const token = await signToken({ id: ids[rol], name: rol, role: rol, driver_id: null, truck_id: null, email: null } as any, SECRET);
  const res = await app.request(
    `/api${url}`,
    { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: json === undefined || method === "GET" ? undefined : JSON.stringify(json) },
    { DB: base.db, JWT_SECRET: SECRET } as any,
  );
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}
const usuario = async (email: string, role: string) => (await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, 'x', ?, ?)").bind(email, role, role).run()).meta.last_row_id as number;
const lista = async () => (await api("GET", "/taller/insumos", "mecanico")).body.data as any[];

beforeAll(async () => {
  base = await baseReal();
  ids.admin = await usuario("a@nom.test", "admin");
  ids.encargado = await usuario("e@nom.test", "encargado");
  ids.mecanico = await usuario("m@nom.test", "mecanico");
  ids.lector = await usuario("l@nom.test", "lector");
}, 240_000);
afterAll(async () => {
  await base?.cerrar();
});

describe("PATCH /taller/insumos/:id con el nombre", () => {
  it("guarda un modelo con barra (el equivalente) y se lo encuentra después por el código nuevo", async () => {
    const f = (await api("POST", "/taller/insumos", "mecanico", { tipo: "aceite_motor", marca: "Mann", modelo: "B9532" })).body.data;
    await api("POST", `/taller/insumos/${f.id}/movimientos`, "mecanico", { tipo: "compra", cantidad: 3, fecha: "2026-12-01" });
    const r = await api("PATCH", `/taller/insumos/${f.id}`, "mecanico", { marca: "Mann", modelo: "B9532 / 953250" });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ modelo: "B9532 / 953250", marca: "Mann", existencia: 3, activo: true });
    const guardado = (await lista()).find((i) => i.id === f.id);
    expect(guardado.modelo).toBe("B9532 / 953250");
    expect(modeloCoincide(guardado, "953250")).toBe(true);
    expect(modeloCoincide(guardado, "b 9532")).toBe(true);
  });

  it("cambiar el nombre no toca el stock, el precio ni el estado", async () => {
    const f = (await api("POST", "/taller/insumos", "admin", { tipo: "aire_exterior", marca: "", modelo: "N-1", precio_usd: 12.5 })).body.data;
    await api("PATCH", `/taller/insumos/${f.id}`, "mecanico", { modelo: "N-1 / N-2" });
    const despues = (await lista()).find((i) => i.id === f.id);
    expect(despues).toMatchObject({ modelo: "N-1 / N-2", activo: true, precio_usd: 12.5 });
  });

  it("el encargado puede editar el nombre y no ve precios en la respuesta", async () => {
    const f = (await api("POST", "/taller/insumos", "admin", { tipo: "cabina", marca: "", modelo: "N-ENC", precio_usd: 9 })).body.data;
    const r = await api("PATCH", `/taller/insumos/${f.id}`, "encargado", { modelo: "N-ENC / X" });
    expect(r.status).toBe(200);
    expect(r.body.data.modelo).toBe("N-ENC / X");
    expect(r.body.data).not.toHaveProperty("precio_usd");
  });

  it("el lector no puede", async () => {
    const f = (await api("POST", "/taller/insumos", "mecanico", { tipo: "caja", marca: "", modelo: "N-LEC" })).body.data;
    expect((await api("PATCH", `/taller/insumos/${f.id}`, "lector", { modelo: "otro" })).status).toBe(403);
    expect((await lista()).find((i) => i.id === f.id).modelo).toBe("N-LEC");
  });

  it("tope de 80 caracteres y modelo obligatorio", async () => {
    const f = (await api("POST", "/taller/insumos", "mecanico", { tipo: "diferencial", marca: "", modelo: "N-TOPE" })).body.data;
    expect((await api("PATCH", `/taller/insumos/${f.id}`, "mecanico", { modelo: "x".repeat(80) })).status).toBe(200);
    expect((await api("PATCH", `/taller/insumos/${f.id}`, "mecanico", { modelo: "x".repeat(81) })).status).toBe(400);
    expect((await api("PATCH", `/taller/insumos/${f.id}`, "mecanico", { modelo: "ok", marca: "m".repeat(81) })).status).toBe(400);
    expect((await api("PATCH", `/taller/insumos/${f.id}`, "mecanico", { modelo: "   " })).status).toBe(400);
  });
});

describe("la pantalla de Editar nombre", () => {
  const insumo: Insumo = { id: 1, clase: "filtro", tipo: "aire_motor", marca: "Mann", modelo: "B9532", unidad: "u", activo: true, existencia: 1 };
  it("trae marca y modelo con el tope de 80 y la ayuda de la barra", () => {
    const html = renderToStaticMarkup(createElement(EditarNombreDeInsumo, { insumo, onListo: () => {} }));
    expect(html).toContain('maxLength="80"');
    expect(html).toContain('value="B9532"');
    expect(html).toContain("B9532 / 953250");
    expect(AYUDA_DEL_MODELO).toContain("después de una barra");
    expect(html).toContain("data-guardar-nombre");
  });
});
