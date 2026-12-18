import { describe, it, expect } from "vitest";
import { app } from "../api/app";
import { signToken } from "../api/lib/crypto";
import { mecanicoPuede, LO_QUE_MIRA_EL_MECANICO, LO_PROPIO_DEL_MECANICO } from "../api/lib/permisos-mecanico";
import { LO_QUE_MIRA_EL_LECTOR } from "../api/lib/permisos-lector";
import { ROLES } from "@shared/domain";

/**
 * Qué puede pedirle al servidor el rol "mecánico" (Raúl): todo lo que ve el lector (viajes, km y consumo, sólo para mirar), más el
 * Taller (donde escribe cubiertas), Choferes y los avisos de vencimientos. Decisión del 30/11, después de la reunión con Raúl.
 *
 * Igual que con el lector, lo que se prueba es el servidor y no la pantalla: las direcciones se escriben a mano y varias
 * rutas no llevan `requireRole`. La lista blanca vive en `api/lib/permisos-mecanico.ts`.
 */

const SECRET = "test-secret-tsm";

const CHOFER_COMPLETO = {
  id: 5,
  name: "Pérez",
  status: "activo",
  default_truck_id: 3,
  phone: "099123456",
  document: "1.234.567-8",
  license: "B-998877",
  license_number: "B-998877",
  license_expiry: "2026-12-10",
  venc_permiso_puerto: "2026-12-15",
  venc_carnet_salud: null,
  default_truck_plate: "GTP 4321",
  viaje_en_curso: 77,
  pin_hash: "x",
};

const CAMION = {
  id: 3,
  plate: "GTP 4321",
  brand: "Scania",
  model: "R450",
  year: 2021,
  type: "TRACTOR",
  capacity_kg: 30000,
  odometer_km: 182450,
  avg_km_litro: 2.4,
  status: "disponible",
  venc_soa: "2026-12-20",
  venc_permiso_puerto: null,
  venc_applus: null,
  venc_sticker: null,
};

// El rol se relee de la base en cada pedido: el fake devuelve el mismo rol con el que se firmó el token.
function fakeDB(role: string) {
  return {
    prepare(sql: string) {
      const q = sql.toLowerCase();
      const stmt = {
        bind: () => stmt,
        first: async () => (q.includes("from users") ? { id: 2, role } : null),
        all: async () => ({
          results: q.includes("from drivers") ? [CHOFER_COMPLETO] : q.includes("from trucks") ? [CAMION] : [],
        }),
        run: async () => ({ meta: { last_row_id: 1, changes: 1 } }),
      };
      return stmt;
    },
    batch: async () => [],
  } as unknown as D1Database;
}

async function pedir(method: string, url: string, role: string, body: unknown = {}) {
  const token = await signToken(
    { id: 2, name: "Raúl", role, driver_id: null, truck_id: null, email: null } as any,
    SECRET,
  );
  const res = await app.request(
    url,
    {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(body),
    },
    { DB: fakeDB(role), JWT_SECRET: SECRET } as any,
  );
  const texto = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(texto);
  } catch {
    /* la foto sin R2 no es JSON */
  }
  return { status: res.status, body: json };
}

describe("el mecánico ve todo lo que ve el lector, más el Taller, Choferes y los vencimientos", () => {
  it.each([
    ["GET", "/api/auth/me"],
    ["GET", "/api/trucks"],
    ["GET", "/api/drivers"],
    ["GET", "/api/reports/vencimientos"],
    // Viajes, kilómetros y consumo, sólo para mirar (decisión del 30/11, después de la reunión con Raúl).
    ["GET", "/api/trips"],
    ["GET", "/api/trips/7"],
    ["GET", "/api/trips/clientes"],
    ["GET", "/api/trips/facturas"],
    ["GET", "/api/providers"],
    ["GET", "/api/templates"],
    ["GET", "/api/reports/consumo"],
    ["GET", "/api/reports/trips.csv"],
    ["GET", "/api/reports/trips.csv?planilla=otra"],
    // La ficha del camión: km, consumo, viajes, surtidas, y lo que muestra (tacógrafo, cámara de frío, fotos).
    ["GET", "/api/reports/truck/3"],
    ["GET", "/api/reports/truck/3?month=2026-09"],
    ["GET", "/api/lecturas?truck_id=3"],
    ["GET", "/api/frio?truck_id=3"],
    ["GET", "/api/photos/odometro/3/abc.jpg"],
    ["GET", "/api/photos/frio/3/abc.jpg"],
    ["GET", "/api/photos/trips/7/carga-abc.jpg"],
    // Los avisos en su celular, como el lector.
    ["GET", "/api/push/estado"],
  ])("%s %s no lo frena el rol", async (method, url) => {
    expect((await pedir(method, url, ROLES.MECANICO)).status, `${method} ${url}`).not.toBe(403);
  });

  it("todo lo que el lector puede pedir, el mecánico también (la lista se compone, no se copia)", () => {
    for (const p of LO_QUE_MIRA_EL_LECTOR) expect(LO_QUE_MIRA_EL_MECANICO, `${p.metodo} ${p.ruta}`).toContain(p);
  });
});

describe("lo que el lector no ve, el mecánico tampoco", () => {
  it.each([
    // La planilla para facturar (el Excel con el Nro Fac.), la facturación, la plata.
    ["GET", "/api/reports/trips.csv?planilla=facturar"],
    ["POST", "/api/facturacion/marcar"],
    ["POST", "/api/facturacion/marcar-pago"],
    ["GET", "/api/facturacion/resumen"],
    // Los demás reportes: Resumen, Control (alertas), cobros, Excel de combustible.
    ["GET", "/api/reports/summary"],
    ["GET", "/api/reports/alerts"],
    ["GET", "/api/reports/pending-billing"],
    // Usuarios y datos de la oficina.
    ["GET", "/api/users"],
    ["POST", "/api/users"],
    ["PUT", "/api/users/1"],
    ["POST", "/api/templates"],
    ["PUT", "/api/templates/1"],
    ["GET", "/api/libreta"],
    ["GET", "/api/fuel"],
    ["GET", "/api/trucks/options"],
  ])("%s %s da 403", async (method, url) => {
    expect((await pedir(method, url, ROLES.MECANICO)).status, `${method} ${url}`).toBe(403);
  });
});

describe("el mecánico no toca nada fuera del Taller", () => {
  it.each([
    // Camiones y choferes: nada de crear, editar, borrar ni cambiar el tipo de vehículo.
    ["POST", "/api/trucks"],
    ["PUT", "/api/trucks/3/disposicion"],
    ["PATCH", "/api/trucks/3"],
    ["PUT", "/api/trucks/3"],
    ["DELETE", "/api/trucks/3"],
    ["POST", "/api/drivers"],
    ["PATCH", "/api/drivers/5"],
    ["DELETE", "/api/drivers/5"],
    // Lecturas, frío y surtidas: se miran, no se escriben.
    ["POST", "/api/lecturas"],
    ["PATCH", "/api/lecturas/1"],
    ["DELETE", "/api/lecturas/1"],
    ["POST", "/api/frio"],
    ["PUT", "/api/frio/horas"],
    ["PATCH", "/api/fuel/1"],
    ["DELETE", "/api/fuel/1"],
    // Viajes: se miran, no se tocan.
    ["POST", "/api/trips"],
    ["PUT", "/api/trips/7"],
    ["POST", "/api/trips/1/cancel"],
    ["POST", "/api/trips/1/finish"],
    ["DELETE", "/api/trips/1"],
    ["DELETE", "/api/photos/1"],
    ["POST", "/api/photos"],
    ["POST", "/api/providers"],
    ["POST", "/api/drivers/5/pin"],
  ])("%s %s da 403", async (method, url) => {
    const r = await pedir(method, url, ROLES.MECANICO);
    expect(r.status, `${method} ${url}`).toBe(403);
  });

  it("el mensaje le dice qué sí hace", async () => {
    const r = await pedir("POST", "/api/trips", ROLES.MECANICO);
    expect(r.body.error).toContain("mecánico");
  });
});
describe("la lista de choferes del mecánico viene recortada", () => {
  it("recibe nombre, estado, camión y vencimientos: ni PIN, ni teléfono, ni documento, ni número de licencia, ni viaje", async () => {
    const r = await pedir("GET", "/api/drivers", ROLES.MECANICO);
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual([
      {
        id: 5,
        name: "Pérez",
        status: "activo",
        default_truck_id: 3,
        default_truck_plate: "GTP 4321",
        license_expiry: "2026-12-10",
        venc_permiso_puerto: "2026-12-15",
        venc_carnet_salud: null,
      },
    ]);
    expect(JSON.stringify(r.body)).not.toMatch(/pin|1\.234\.567|099123456|B-998877/);
  });

  it("la lista de camiones del mecánico trae km, rendimiento y vencimientos, igual que la del lector", async () => {
    const r = await pedir("GET", "/api/trucks", ROLES.MECANICO);
    expect(r.status).toBe(200);
    expect(r.body.data[0]).toMatchObject({ plate: "GTP 4321", odometer_km: 182450, avg_km_litro: 2.4, venc_soa: "2026-12-20" });
  });
  it("el encargado sigue recibiendo la lista de camiones entera, con el rendimiento", async () => {
    const r = await pedir("GET", "/api/trucks", ROLES.ENCARGADO);
    expect(r.body.data[0].avg_km_litro).toBe(2.4);
  });

  it("los avisos de vencimientos: el mecánico y la oficina sí, el lector no", async () => {
    const m = await pedir("GET", "/api/reports/vencimientos", ROLES.MECANICO);
    expect(m.status).toBe(200);
    expect(Array.isArray(m.body.data.avisos)).toBe(true);
    expect((await pedir("GET", "/api/reports/vencimientos", ROLES.ADMIN)).status).toBe(200);
    expect((await pedir("GET", "/api/reports/vencimientos", ROLES.ENCARGADO)).status).toBe(200);
    expect((await pedir("GET", "/api/reports/vencimientos", ROLES.LECTOR)).status).toBe(403);
  });

  it("el encargado recibe la fila entera, igual que antes", async () => {
    const r = await pedir("GET", "/api/drivers", ROLES.ENCARGADO);
    expect(r.body.data[0]).toMatchObject({ document: "1.234.567-8", phone: "099123456" });
  });

  it("el lector la sigue recibiendo sin el camión", async () => {
    const r = await pedir("GET", "/api/drivers", ROLES.LECTOR);
    expect(r.body.data).toEqual([{ id: 5, name: "Pérez", status: "activo" }]);
  });
});

describe("la lista blanca del mecánico", () => {
  it("las escrituras fuera de las del lector (su celular) son sólo las del Taller (cubiertas, services, insumos y mecánicos)", () => {
    const delLector = new Set(LO_QUE_MIRA_EL_LECTOR);
    for (const p of LO_QUE_MIRA_EL_MECANICO) {
      if (p.metodo !== "GET" && !delLector.has(p)) expect(p.ruta.source, `${p.metodo} ${p.ruta}`).toMatch(/^\^\\\/api\\\/taller\\\//);
    }
  });

  it("no se deja engañar por prefijos ni por sufijos", () => {
    expect(mecanicoPuede("GET", "/api/trucks/options")).toBe(false);
    expect(mecanicoPuede("GET", "/api/trucks/")).toBe(false);
    expect(mecanicoPuede("GET", "/api/reports/truck/3/otra-cosa")).toBe(false);
    expect(mecanicoPuede("GET", "/api/reports/truck/abc")).toBe(false);
    expect(mecanicoPuede("GET", "/api/taller/cubiertas/3/otra-cosa")).toBe(false);
  });

  it("lo propio del mecánico, más allá del lector, es exactamente: los vencimientos y las ESCRITURAS de las cubiertas y los services del Taller (los GET del Taller los trae el lector)", () => {
    expect(LO_PROPIO_DEL_MECANICO.map((p) => `${p.metodo} ${p.ruta.source}`)).toEqual([
      "GET ^\\/api\\/reports\\/vencimientos$",
      "POST ^\\/api\\/taller\\/modelos$",
      "PATCH ^\\/api\\/taller\\/modelos\\/\\d+$",
      "POST ^\\/api\\/taller\\/cubiertas\\/compras$",
      "POST ^\\/api\\/taller\\/cubiertas\\/varias$",
      "POST ^\\/api\\/taller\\/cubiertas\\/poner$",
      "POST ^\\/api\\/taller\\/cubiertas\\/mover$",
      "POST ^\\/api\\/taller\\/cubiertas\\/sacar$",
      "POST ^\\/api\\/taller\\/cubiertas\\/baja$",
      "POST ^\\/api\\/taller\\/cubiertas\\/rotar$",
      "POST ^\\/api\\/taller\\/cubiertas\\/\\d+\\/balanceos$",
      "PATCH ^\\/api\\/taller\\/cubiertas\\/\\d+$",
      "DELETE ^\\/api\\/taller\\/cubiertas\\/\\d+$",
      "PATCH ^\\/api\\/taller\\/cubiertas\\/\\d+\\/tramos\\/\\d+$",
      "DELETE ^\\/api\\/taller\\/cubiertas\\/\\d+\\/carga$",
      "POST ^\\/api\\/taller\\/equipos\\/enganchar$",
      "POST ^\\/api\\/taller\\/equipos\\/desenganchar$",
      "POST ^\\/api\\/taller\\/baterias\\/modelos$",
      "POST ^\\/api\\/taller\\/baterias$",
      "POST ^\\/api\\/taller\\/baterias\\/poner$",
      "POST ^\\/api\\/taller\\/baterias\\/ya-puesta$",
      "POST ^\\/api\\/taller\\/baterias\\/sacar$",
      "POST ^\\/api\\/taller\\/baterias\\/baja$",
      "POST ^\\/api\\/taller\\/baterias\\/cantidad$",
      "POST ^\\/api\\/taller\\/repuestos$",
      "POST ^\\/api\\/taller\\/repuestos\\/movimiento$",
      "POST ^\\/api\\/taller\\/repuestos\\/editar$",
      "POST ^\\/api\\/taller\\/mecanicos$",
      "PATCH ^\\/api\\/taller\\/mecanicos\\/\\d+$",
      "POST ^\\/api\\/taller\\/insumos$",
      "PATCH ^\\/api\\/taller\\/insumos\\/\\d+$",
      "POST ^\\/api\\/taller\\/insumos\\/\\d+\\/movimientos$",
      "POST ^\\/api\\/taller\\/insumos\\/\\d+\\/pasar$",
      "PUT ^\\/api\\/taller\\/camiones\\/\\d+\\/insumos$",
      "PUT ^\\/api\\/taller\\/insumos\\/\\d+\\/camiones$",
      "POST ^\\/api\\/taller\\/services$",
      "PATCH ^\\/api\\/taller\\/services\\/\\d+$",
      "DELETE ^\\/api\\/taller\\/services\\/\\d+$",
    ]);
  });

  it("no puede cambiar el tipo de vehículo ni el intervalo de service de un camión, ni tocar nada fuera del Taller", () => {
    expect(mecanicoPuede("PUT", "/api/trucks/3/disposicion")).toBe(false);
    expect(mecanicoPuede("PUT", "/api/trucks/3/intervalo-service")).toBe(false);
    expect(mecanicoPuede("PUT", "/api/taller/cubiertas/3")).toBe(false);
    expect(mecanicoPuede("DELETE", "/api/taller/cubiertas")).toBe(false);
    expect(mecanicoPuede("POST", "/api/taller/cubiertas/3/otra-cosa")).toBe(false);
    expect(mecanicoPuede("POST", "/api/taller/services")).toBe(true);
    // Lo que el Taller NO expone: borrar un insumo o un mecánico, o tocar un service que no sea uno solo.
    expect(mecanicoPuede("DELETE", "/api/taller/insumos/3")).toBe(false);
    expect(mecanicoPuede("DELETE", "/api/taller/mecanicos/3")).toBe(false);
    expect(mecanicoPuede("DELETE", "/api/taller/services")).toBe(false);
    expect(mecanicoPuede("PUT", "/api/taller/services/3")).toBe(false);
    expect(mecanicoPuede("GET", "/api/taller/services/3/otra-cosa")).toBe(false);
  });
  it("acepta el método en minúsculas pero no otro método", () => {
    expect(mecanicoPuede("get", "/api/trucks")).toBe(true);
    expect(mecanicoPuede("POST", "/api/trucks")).toBe(false);
  });
});

describe("los demás roles no cambiaron", () => {
  it("el encargado y el admin siguen entrando a los viajes", async () => {
    expect((await pedir("GET", "/api/trips", ROLES.ENCARGADO)).status).not.toBe(403);
    expect((await pedir("GET", "/api/trips", ROLES.ADMIN)).status).not.toBe(403);
  });

  it("la pantalla de usuarios acepta el rol mecánico y sigue rechazando los inventados", async () => {
    const bueno = await pedir("PUT", "/api/users/9", ROLES.ADMIN, { role: ROLES.MECANICO });
    expect(bueno.status).not.toBe(400);
    const malo = await pedir("PUT", "/api/users/9", ROLES.ADMIN, { role: "contador" });
    expect(malo.status).toBe(400);
  });
});
