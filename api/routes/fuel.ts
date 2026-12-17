import { leerFoto, type FotoLeida } from "../lib/archivo-foto";
import { Hono } from "hono";
import type { Env, Vars } from "../env";
import { ok, fail } from "../lib/response";
import { requireAuth, requireRole } from "../middleware/auth";
import { ROLES, avisoSurtida, esFechaValida, fuelFeedback, kmInicialTacografo, litrosTotales } from "../../shared/domain";
import { notificarOficina } from "../lib/avisos";
import { LITROS_MAX_POR_CARGA } from "../../shared/litros";
import * as repo from "../repos/fuel";
import { camionDelChofer } from "../lib/camion-del-chofer";
import { guardarOLimpiar } from "../lib/objetos-r2";

const fuel = new Hono<{ Bindings: Env; Variables: Vars }>();
fuel.use("*", requireAuth);

// GET /api/fuel?truck=..  — surtidas (chofer ve las de su camión)
fuel.get("/", async (c) => {
  const user = c.get("user");
  const q = c.req.query();
  const truckId =
    user.role === ROLES.CHOFER
      ? ((await camionDelChofer(c, user)) ?? -1)
      : q.truck
        ? Number(q.truck)
        : undefined;
  return ok(c, await repo.listFuelLogs(c.env.DB, { truckId, from: q.from, to: q.to }));
});

/**
 * GET /api/fuel/recientes — las últimas surtidas del camión, con la hora del servidor.
 *
 * Es de sólo lectura y no dispara nada (ni avisos ni cuentas). La usa la app cuando una surtida
 * termina en "sin respuesta": antes de dejar que el chofer la vuelva a mandar, mira si ya quedó
 * guardada. La hora va del servidor porque el reloj del celular puede estar corrido.
 */
fuel.get("/recientes", async (c) => {
  const user = c.get("user");
  const truckId =
    user.role === ROLES.CHOFER ? await camionDelChofer(c, user) : c.req.query("truck") ? Number(c.req.query("truck")) : null;
  const ahora = new Date().toISOString().replace("T", " ").slice(0, 19);
  if (!truckId) return ok(c, { ahora, surtidas: [] });
  return ok(c, { ahora, surtidas: await repo.listRecentFuelLogs(c.env.DB, truckId) });
});

/**
 * GET /api/fuel/inicial — con qué km arranca el tacógrafo en la pantalla de surtida.
 *
 * Se resuelve acá y no en la pantalla porque el odómetro del camión vive en `trucks` y el
 * chofer no puede leer esa tabla. Además el camión sale del viaje en curso, igual que en el
 * resto de la ruta: la surtida tiene que ir a la cadena del camión que de verdad cargó.
 */
fuel.get("/inicial", async (c) => {
  const user = c.get("user");
  const truckId =
    user.role === ROLES.CHOFER
      ? await camionDelChofer(c, user)
      : c.req.query("truck")
        ? Number(c.req.query("truck"))
        : null;
  if (!truckId) return ok(c, kmInicialTacografo([], { km: 0, at: null }));

  const logs = await repo.listFuelLogs(c.env.DB, { truckId });
  return ok(c, kmInicialTacografo(logs, await repo.truckOdometer(c.env.DB, truckId)));
});

// POST /api/fuel — registrar una surtida (multipart con foto del tacógrafo)
fuel.post("/", async (c) => {
  const user = c.get("user");
  const form = await c.req.formData().catch(() => null);
  if (!form) return fail(c, "Se esperaba multipart/form-data", 400);

  const odometer = Number(form.get("odometer_km"));
  // Los dos tanques llegan por separado y el total se suma acá. La pantalla vieja mandaba
  // sólo `liters`, así que se acepta igual: el desglose queda en null.
  const t1 = numeroOpcional(form.get("liters_tanque1"));
  const t2 = numeroOpcional(form.get("liters_tanque2"));
  const porTanque = litrosTotales(t1, t2);
  const liters = porTanque ?? Number(form.get("liters"));
  if (!odometer || !liters) return fail(c, "Odómetro y litros son obligatorios", 400);
  const tanqueDeMas = tanqueImposible(t1, t2);
  if (tanqueDeMas) return fail(c, tanqueDeMas, 400);

  const truckId =
    user.role === ROLES.CHOFER
      ? await camionDelChofer(c, user)
      : form.get("truck_id")
        ? Number(form.get("truck_id"))
        : null;
  if (!truckId) return fail(c, "Falta el camión", 400);

  // Antes de subir nada: un 400 por la fecha después de subir las fotos las dejaba huérfanas en el bucket.
  // La fecha sólo la puede poner la oficina, y sólo cuando está cargando una surtida
  // atrasada. El chofer surte y registra en el momento: si pudiera elegir el día, el
  // consumo del mes pasaría a depender de lo que tipeó parado en el surtidor.
  const fechaPedida = String(form.get("fecha") ?? "");
  const esOficina = user.role === ROLES.ENCARGADO || user.role === ROLES.ADMIN;
  if (fechaPedida && (!esOficina || !esFechaValida(fechaPedida))) {
    return fail(c, esOficina ? "La fecha va como 2026-08-21" : "No podés elegir la fecha de la surtida", 400);
  }
  // Dos fotos: el tacógrafo (de donde salen los km) y la boleta de gasoil (de donde
  // salen los litros). Cada una respalda un número distinto del consumo.
  //
  // Se validan las dos ANTES de subir ninguna —por el contenido, ver `api/lib/archivo-foto.ts`—:
  // si la segunda no sirve, no queda la primera suelta en el bucket sin surtida que la use.
  const leer = async (campo: string): Promise<FotoLeida | null> => {
    const file = form.get(campo);
    if (!file || typeof file === "string" || !c.env.FOTOS) return null;
    return leerFoto(file as unknown as File);
  };
  const tacografo = await leer("file");
  const boleta = await leer("boleta");
  for (const f of [tacografo, boleta]) if (f && !f.ok) return fail(c, f.motivo, 400);

  // Lo que ya se subió, para borrarlo si algo falla después (la segunda foto o el INSERT): sin fila, nadie lo ve.
  const subidas: string[] = [];
  const subir = async (foto: FotoLeida | null, sufijo: string): Promise<string | null> => {
    if (!foto || !foto.ok || !c.env.FOTOS) return null;
    const key = `fuel/${truckId}/${sufijo}-${Date.now()}.${foto.ext}`;
    await c.env.FOTOS.put(key, foto.bytes, { httpMetadata: { contentType: foto.tipo } });
    subidas.push(key);
    return key;
  };
  let r2Key: string | null = null;
  let r2KeyBoleta: string | null = null;

  const isFull = form.get("is_full") !== "false";


  const id = await guardarOLimpiar(c.env.FOTOS, subidas, "surtida", async () => {
    r2Key = await subir(tacografo, "tacografo");
    r2KeyBoleta = await subir(boleta, "boleta");
    return repo.createFuelLog(c.env.DB, {
      truck_id: truckId,
      driver_id: user.driver_id,
      trip_id: form.get("trip_id") ? Number(form.get("trip_id")) : null,
      odometer_km: odometer,
      liters,
      liters_tanque1: t1,
      liters_tanque2: t2,
      is_full: isFull,
      r2_key: r2Key,
      r2_key_boleta: r2KeyBoleta,
      fecha: fechaPedida || null,
    });
  });

  // Feedback de consumo (tramo cerrado al llenar + acumulado mensual).
  const logs = await repo.listFuelLogs(c.env.DB, { truckId });
  const feedback = fuelFeedback(
    logs.map((l) => ({
      odometer_km: l.odometer_km,
      liters: l.liters,
      is_full: !!l.is_full,
      logged_at: l.logged_at,
    })),
    { odometer_km: odometer, liters, is_full: isFull, logged_at: new Date().toISOString().slice(0, 10) },
  );

  // Aviso al celular de la oficina, igual que con el viaje cerrado. El gasoil es el gasto
  // grande del camión y hoy se enteran cuando abren la app.
  // `waitUntil` y no `await`: la surtida ya está guardada y el chofer está parado en el
  // surtidor esperando la respuesta; que el push tarde o falle no es asunto suyo.
  const guardada = logs.find((l) => l.id === id);
  if (guardada) {
    c.executionCtx.waitUntil(
      notificarOficina(
        c.env,
        avisoSurtida(guardada, { driver_name: guardada.driver_name, truck_plate: guardada.truck_plate }, feedback),
      ).catch(() => {}),
    );
  }

  return ok(c, { id, r2_key: r2Key, r2_key_boleta: r2KeyBoleta, feedback }, 201);
});

/**
 * Un tanque no carga mil litros: si llega un número así, es un tipeo sin la coma (29044 por
 * 290,44). "Nunca he cargado 500 mil" — Rodrigo, 21/9. La pantalla ya pone la coma sola; esto
 * frena lo que llegue por otro lado.
 */
function tanqueImposible(t1: number | null, t2: number | null): string | null {
  for (const t of [t1, t2]) {
    if (t != null && t > LITROS_MAX_POR_CARGA) {
      return `${t.toLocaleString("es-UY")} litros en un tanque no puede ser: revisá la coma (ej. 290,44).`;
    }
  }
  return null;
}

/** Un campo numérico que puede no venir. `null` = no lo mandaron; distinto de un 0 escrito. */
function numeroOpcional(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * PUT /api/fuel/:id — la oficina corrige una surtida.
 *
 * "Al igual gas oil desde oficina, corregir litros y km." Es lo que pidió el cliente para
 * arreglar un tipeo del surtidor. Las fotos NO se tocan: son la evidencia de lo que pasó, y
 * si se pudieran cambiar dejarían de servir para eso.
 *
 * Corregir los km de una surtida vieja recalcula el consumo de ese mes y de todos los
 * siguientes, porque la cadena de odómetro es acumulativa. Por eso queda quién lo hizo.
 */
fuel.put("/:id", requireRole(ROLES.ENCARGADO, ROLES.ADMIN), async (c) => {
  const id = Number(c.req.param("id"));
  const previa = await repo.getFuelLog(c.env.DB, id);
  if (!previa) return fail(c, "Surtida no encontrada", 404);

  const b = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return fail(c, "Faltan datos", 400);

  const odometer = Number(b.odometer_km);
  if (!Number.isFinite(odometer) || odometer <= 0) return fail(c, "El odómetro tiene que ser un número mayor que cero", 400);

  const t1 = numeroOpcional(b.liters_tanque1);
  const t2 = numeroOpcional(b.liters_tanque2);
  const porTanque = litrosTotales(t1, t2);
  const liters = porTanque ?? Number(b.liters);
  const tanqueDeMas = tanqueImposible(t1, t2);
  if (tanqueDeMas) return fail(c, tanqueDeMas, 400);
  if (!Number.isFinite(liters) || liters <= 0) return fail(c, "Los litros tienen que ser un número mayor que cero", 400);

  // "Lo mismo de las fechas en el gas oil": la surtida que se cargó con la fecha equivocada
  // se corrige acá. Mover el día cambia el orden de la cadena de consumo, que desde el
  // arreglo del odómetro se recorre por fecha y no por kilometraje.
  const fecha = b.fecha === undefined || b.fecha === null || b.fecha === "" ? null : String(b.fecha);
  if (fecha !== null && !esFechaValida(fecha)) return fail(c, "La fecha va como 2026-08-21", 400);

  await repo.updateFuelLog(
    c.env.DB,
    id,
    {
      odometer_km: odometer,
      liters,
      liters_tanque1: t1,
      liters_tanque2: t2,
      is_full: b.is_full === undefined ? !!previa.is_full : !!b.is_full,
      fecha: fecha ?? null,
    },
    { userId: c.get("user").id, when: new Date().toISOString().replace("T", " ").slice(0, 19) },
  );
  return ok(c, await repo.getFuelLog(c.env.DB, id));
});

/**
 * PUT /api/fuel/:id/verificado — la oficina tilda que ya chequeó la boleta.
 *
 * Va aparte del PUT que corrige la surtida a propósito. Verificar no cambia ningún número:
 * si fuera el mismo endpoint, tildar una fila la marcaría como "corregida" y quedaría
 * registrado un cambio que nadie hizo. Y al revés, corregir una surtida BORRA su verificación
 * —eso lo hace `updateFuelLog`—, porque la marca dice que alguien miró la boleta contra esos
 * números y con otros números ya no respalda nada.
 *
 * Sólo oficina: es el control sobre lo que carga el chofer.
 */
fuel.put("/:id/verificado", requireRole(ROLES.ENCARGADO, ROLES.ADMIN), async (c) => {
  const id = Number(c.req.param("id"));
  if (!(await repo.getFuelLog(c.env.DB, id))) return fail(c, "Surtida no encontrada", 404);

  const b = (await c.req.json().catch(() => null)) as { verificado?: unknown } | null;
  // Sin cuerpo se entiende que la están tildando: es la acción que se pide el 99% de las veces.
  const marcar = b?.verificado === undefined ? true : !!b.verificado;

  await repo.setVerificado(
    c.env.DB,
    id,
    marcar ? { userId: c.get("user").id, when: new Date().toISOString().replace("T", " ").slice(0, 19) } : null,
  );
  return ok(c, await repo.getFuelLog(c.env.DB, id));
});

// DELETE /api/fuel/:id — sacar una surtida cargada por error.
fuel.delete("/:id", requireRole(ROLES.ENCARGADO, ROLES.ADMIN), async (c) => {
  const truckId = await repo.deleteFuelLog(c.env.DB, Number(c.req.param("id")));
  if (truckId == null) return fail(c, "Surtida no encontrada", 404);
  return ok(c, { deleted: true });
});

export default fuel;
