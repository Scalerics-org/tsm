import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { periodoDeHoy } from "../api/lib/periodo";
import { ROLES } from "@shared/domain";
import { kmEstimados } from "@shared/distancias";
import { baseReal } from "./helpers/d1-real";

/**
 * SCAL-324, tarea 5 (hallazgo 11). SOLO DIAGNÓSTICO: no cambia código de producción.
 *
 * Un viaje sin km, de una plantilla con `km_fijos`, se cuenta por dos caminos:
 *   - al CERRAR (`api/routes/trips.ts`, POST /trips/:id/finish): `km_fijos ?? estimado` → guarda los km fijos.
 *   - en la AUDITORÍA de km del mes (`api/routes/lecturas.ts`, GET /lecturas/auditoria, pantalla Control): a un viaje con
 *     `kilometros` NULL le pone `kmEstimadosDelViaje`, SIN mirar los km fijos de su plantilla.
 * Un viaje cerrado ya tiene `kilometros` guardado, así que los dos caminos sólo se separan mientras el viaje sigue EN CURSO
 * (o si se cerró antes de que la plantilla tuviera km fijos). Este test deja escrito qué da cada uno.
 */

const SECRET = "test-secret-tsm";
const KM_FIJOS = 45;
let base: Awaited<ReturnType<typeof baseReal>>;
const ids = { camion: 0, chofer: 0, oficina: 0, conCiudades: 0, sinCiudades: 0 };

async function pedir(token: string, url: string, init: { method?: string; json?: unknown } = {}) {
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  if (init.json !== undefined) headers["content-type"] = "application/json";
  const res = await app.request(
    url,
    { method: init.method ?? "GET", headers, body: init.json !== undefined ? JSON.stringify(init.json) : undefined },
    { DB: base.db, JWT_SECRET: SECRET } as any,
    { waitUntil: () => {}, passThroughOnException: () => {} } as any,
  );
  return { status: res.status, body: (await res.json()) as any };
}

const tokenOficina = () =>
  signToken({ id: ids.oficina, name: "Oficina", role: ROLES.ADMIN, driver_id: null, truck_id: null, email: null } as any, SECRET);
const tokenChofer = () =>
  signToken({ id: ids.chofer, name: "Chofer", role: ROLES.CHOFER, driver_id: ids.chofer, truck_id: ids.camion, email: null } as any, SECRET);

const plantilla = async (nombre: string, origen: string, destino: string) =>
  (
    await base.db
      .prepare(
        "INSERT INTO trip_templates (provider_id, name, origin, remite, cargo_type, dest_options, fields, active, km_fijos) VALUES ((SELECT id FROM providers WHERE name = 'Cliente km fijos'), ?, ?, '', 'Carga', ?, '[]', 1, ?)",
      )
      .bind(nombre, origen, JSON.stringify([{ destino, destinatario: "X" }]), KM_FIJOS)
      .run()
  ).meta.last_row_id as number;

const salir = async (templateId: number, origen: string, destino: string) => {
  const r = await pedir(await tokenChofer(), "/api/trips", {
    method: "POST",
    json: { template_id: templateId, origin: origen, destino, destinatario: "X", truck_id: ids.camion, field_values: {} },
  });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.data.id as number;
};
const cerrar = async (id: number) => {
  const r = await pedir(await tokenChofer(), `/api/trips/${id}/finish`, { method: "POST", json: { field_values: {} } });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
};
const kmGuardados = async (id: number) =>
  (await base.db.prepare("SELECT kilometros FROM trips WHERE id = ?").bind(id).first<{ kilometros: number | null }>())?.kilometros;
/** Lo que la auditoría del mes (pantalla Control) le cuenta al camión. */
const auditoria = async () => {
  const r = await pedir(await tokenOficina(), `/api/lecturas/auditoria?mes=${periodoDeHoy()}`);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return (r.body.data.camiones as any[]).find((c) => c.truck_id === ids.camion).auditoria;
};
const borrarViajes = () => base.db.prepare("DELETE FROM trips").run();

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-10T15:00:00Z"));
  base = await baseReal();
  ids.camion = (
    await base.db
      .prepare(
        "INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES ('KMF 0001', '', '', 0, 'Tractor', 0, 0, 0, 'disponible', 'camion')",
      )
      .run()
  ).meta.last_row_id as number;
  ids.chofer = (
    await base.db
      .prepare(
        "INSERT INTO drivers (name, document, license_number, license_category, license_expiry, phone, status, default_truck_id) VALUES ('Chofer Km', 'KMF1', '', '', '', '', 'activo', ?)",
      )
      .bind(ids.camion)
      .run()
  ).meta.last_row_id as number;
  ids.oficina = (
    await base.db.prepare("INSERT INTO users (email, password_hash, name, role) VALUES ('kmf@prueba.test', 'x', 'Oficina', 'admin')").run()
  ).meta.last_row_id as number;
  // La foto del mes cierra la ventana de la auditoría: se la pone a fin de mes para que los viajes de la prueba queden adentro.
  await base.db
    .prepare("INSERT INTO lecturas_odometro (truck_id, periodo, kilometraje, tomada_at) VALUES (?, ?, 1000, '2026-12-31 20:00:00')")
    .bind(ids.camion, periodoDeHoy())
    .run();
  await base.db.prepare("INSERT INTO providers (name) VALUES ('Cliente km fijos')").run();
  // Una plantilla entre ciudades que la app conoce, y otra como las de la zafra (lugares que la app no conoce).
  ids.conCiudades = await plantilla("Artigas-Montevideo fijo", "Artigas", "Montevideo");
  ids.sinCiudades = await plantilla("B.Brum-SAMAN T.G fijo", "B. Brum", "Saman T.G");
}, 180_000);

afterAll(async () => {
  vi.useRealTimers();
  await base?.cerrar();
});

describe("km fijos: cierre contra auditoría (sólo diagnóstico)", () => {
  const estimadoArtigasMontevideo = kmEstimados("Artigas", "Montevideo") as number;

  it("la estimación por ciudades de Artigas → Montevideo es otro número que los km fijos", () => {
    expect(estimadoArtigasMontevideo).toBeGreaterThan(0);
    expect(estimadoArtigasMontevideo).not.toBe(KM_FIJOS);
  });

  it("entre ciudades conocidas: EN CURSO la auditoría cuenta la estimación; al cerrar se guardan y cuentan los km fijos", async () => {
    await borrarViajes();
    const id = await salir(ids.conCiudades, "Artigas", "Montevideo");
    expect(await kmGuardados(id)).toBeNull();

    const enCurso = await auditoria();
    expect(enCurso.km_cargados).toBe(estimadoArtigasMontevideo); // camino de lecturas.ts: ignora km_fijos
    expect(enCurso.viajes_estimados).toBe(1);

    await cerrar(id);
    expect(await kmGuardados(id)).toBe(KM_FIJOS); // camino de trips.ts: km_fijos ?? estimado
    const cerrado = await auditoria();
    expect(cerrado.km_cargados).toBe(KM_FIJOS);
    expect(cerrado.viajes_estimados).toBe(0);
  });

  it("entre lugares que la app no conoce (la zafra): EN CURSO la auditoría lo cuenta como viaje sin km; al cerrar, 45", async () => {
    await borrarViajes();
    const id = await salir(ids.sinCiudades, "B. Brum", "Saman T.G");
    const enCurso = await auditoria();
    expect(enCurso.km_cargados).toBe(0);
    expect(enCurso.viajes_sin_km).toBe(1);

    await cerrar(id);
    expect(await kmGuardados(id)).toBe(KM_FIJOS);
    const cerrado = await auditoria();
    expect(cerrado.km_cargados).toBe(KM_FIJOS);
    expect(cerrado.viajes_sin_km).toBe(0);
  });
});
