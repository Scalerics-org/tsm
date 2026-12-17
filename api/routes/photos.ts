import { leerFoto } from "../lib/archivo-foto";
import { bloqueoPorFacturacion } from "../../shared/bloqueo-facturacion";
import { Hono } from "hono";
import type { Env, Vars } from "../env";
import { ok, fail } from "../lib/response";
import { requireAuth } from "../middleware/auth";
import { ROLES, PHOTO_KIND, TRIP_STATUS, type PhotoKind } from "../../shared/domain";
import * as tripsRepo from "../repos/trips";
import * as photosRepo from "../repos/photos";
import { borrarObjeto, guardarOLimpiar } from "../lib/objetos-r2";

const photos = new Hono<{ Bindings: Env; Variables: Vars }>();
photos.use("*", requireAuth);

const VALID: PhotoKind[] = [PHOTO_KIND.CARGA, PHOTO_KIND.DESCARGA, PHOTO_KIND.DOCUMENTO];

// POST /api/photos — subida multipart (file, trip_id, kind)
photos.post("/", async (c) => {
  // Si R2 no está configurado, no bloqueamos el flujo: la foto se saltea
  // (para poder probar el circuito). Al habilitar R2, se guardan automáticamente.
  if (!c.env.FOTOS) return ok(c, { skipped: true, reason: "R2 no configurado" });
  const user = c.get("user");
  const form = await c.req.formData().catch(() => null);
  if (!form) return fail(c, "Se esperaba multipart/form-data", 400);

  const fileEntry = form.get("file");
  const tripId = Number(form.get("trip_id"));
  const kind = String(form.get("kind")) as PhotoKind;
  // Foto de una carga puntual (combinados). Sin esto, es del viaje entero.
  const segmentSid = form.get("segment_sid") ? String(form.get("segment_sid")) : null;

  if (!fileEntry || typeof fileEntry === "string") return fail(c, "Falta el archivo", 400);
  if (!tripId) return fail(c, "Falta trip_id", 400);
  if (!VALID.includes(kind)) return fail(c, "Tipo de foto inválido", 400);

  const trip = await tripsRepo.getTrip(c.env.DB, tripId);
  if (!trip) return fail(c, "Viaje no encontrado", 404);
  // A propósito NO se mira `bloqueoPorFacturacion` al sumar: la guarda de "foto" existe para que no se
  // saque el respaldo de lo facturado (borrar es irreversible). Agregar un respaldo no cambia ni un
  // kilo ni un cobro, y es justo lo que la oficina necesita cuando falta el remito de un viaje ya
  // facturado. La oficina puede subir en cualquier estado del viaje; el chofer, sólo a los suyos.
  if (user.role === ROLES.CHOFER && trip.driver_id !== user.driver_id) {
    return fail(c, "No podés subir fotos a este viaje", 403);
  }
  // Una foto colgada de una carga que no existe no la encuentra nadie después. La boleta de un
  // lugar de descarga es la excepción: ese lugar todavía no está guardado (se guarda al cerrar el
  // viaje), así que su id lo genera el celular y acá sólo se mira que tenga forma de id.
  if (segmentSid) {
    const esBoleta = kind === PHOTO_KIND.DESCARGA && /^[\w-]{8,64}$/.test(segmentSid);
    if (!esBoleta && !trip.segments.some((s) => s.sid === segmentSid)) {
      return fail(c, "La carga de esa foto no existe en el viaje", 400);
    }
  }

  // Por el contenido, no por lo que dice ser: ver `api/lib/archivo-foto.ts`.
  const foto = await leerFoto(fileEntry as unknown as File);
  if (!foto.ok) return fail(c, foto.motivo, 400);
  const key = `trips/${tripId}/${kind}-${Date.now()}.${foto.ext}`;
  await c.env.FOTOS.put(key, foto.bytes, { httpMetadata: { contentType: foto.tipo } });

  // Si el INSERT falla, el objeto recién subido se borra: sin fila no lo ve nadie.
  const id = await guardarOLimpiar(c.env.FOTOS, [key], "foto de viaje", () =>
    photosRepo.insertPhoto(c.env.DB, {
      trip_id: tripId,
      r2_key: key,
      kind,
      taken_at: new Date().toISOString().replace("T", " ").slice(0, 19),
      segment_sid: segmentSid,
    }),
  );
  return ok(c, { id, r2_key: key }, 201);
});

/**
 * DELETE /api/photos/:id — sacar una foto que salió mal.
 *
 * "Cuando pide foto tiene que tener la opción de agregar más de una. También eliminar y
 * sacar de nuevo la misma foto." Una foto movida o del papel equivocado no servía de nada y
 * no había forma de reemplazarla: la pantalla escondía la cámara apenas había una.
 *
 * El chofer sólo puede sacar las de SU viaje y mientras está en curso: una vez cerrado, la
 * evidencia ya se usó para dar el viaje por bueno. Después corrige la oficina.
 *
 * Se borra también el archivo de R2, no sólo el registro: si no, quedan pagando espacio
 * fotos que nadie puede ver.
 */
photos.delete("/:id", async (c) => {
  const user = c.get("user");
  const foto = await photosRepo.getPhoto(c.env.DB, Number(c.req.param("id")));
  if (!foto) return fail(c, "Esa foto ya no está", 404);

  // `getTripFacturable` y no `getTrip`: el segundo no trae `factura_numero`, así que con él
  // este freno no se podría ni escribir.
  const trip = await tripsRepo.getTripFacturable(c.env.DB, foto.trip_id);
  if (!trip) return fail(c, "Viaje no encontrado", 404);

  // Un viaje ya facturado no se toca, y ésta era la única corrección de oficina sin el freno.
  // Acá pesa más que en las otras: la foto es el remito, la evidencia de que ese viaje se
  // hizo, y el borrado se lleva el objeto de R2 — no hay forma de recuperarlo.
  const bloqueo = bloqueoPorFacturacion(trip, { tipo: "foto", sid: foto.segment_sid });
  if (bloqueo) return fail(c, bloqueo, 409);

  if (user.role === ROLES.CHOFER) {
    if (trip.driver_id !== user.driver_id) return fail(c, "No podés borrar fotos de este viaje", 403);
    if (trip.status !== TRIP_STATUS.EN_CURSO) {
      return fail(c, "El viaje ya está cerrado: pedile a la oficina que la saque", 409);
    }
  }

  await photosRepo.deletePhoto(c.env.DB, foto.id);
  // Ya no hay fila: si R2 falla, el objeto queda huérfano y la clave tiene que quedar en el log (no se traga).
  await borrarObjeto(c.env.FOTOS, foto.r2_key, "borrar foto de viaje");
  return ok(c, { deleted: true });
});

// GET /api/photos/<key...> — sirve la imagen desde R2 (requiere auth)
photos.get("/*", async (c) => {
  if (!c.env.FOTOS) return c.notFound();
  const url = new URL(c.req.url);
  const key = decodeURIComponent(url.pathname.replace(/^\/api\/photos\//, ""));
  if (!key) return fail(c, "Falta la key", 400);

  // El chofer sólo ve lo suyo. La oficina ve todo: es su trabajo mirar los remitos y las
  // boletas. Sin esto, con la sesión de un chofer se leían las fotos de los demás probando
  // claves, que encima son adivinables: `trips/<id>/carga-…`.
  const user = c.get("user");
  if (user.role === ROLES.CHOFER) {
    const dueno = await photosRepo.choferDeLaFoto(c.env.DB, key);
    if (!dueno || dueno.driver_id !== user.driver_id) {
      // Mismo "no existe" que una clave inventada: quién tiene qué foto tampoco se cuenta.
      return c.notFound();
    }
  }

  const obj = await c.env.FOTOS.get(key);
  if (!obj) return c.notFound();

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("Cache-Control", "private, max-age=3600");
  return new Response(obj.body, { headers });
});

export default photos;
