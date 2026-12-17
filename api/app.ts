import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import type { Env, Vars } from "./env";
import { fail } from "./lib/response";
import { requireAuth } from "./middleware/auth";
import auth from "./routes/auth";
import trips from "./routes/trips";
import photos from "./routes/photos";
import push from "./routes/push";
import providers from "./routes/providers";
import templates from "./routes/templates";
import libreta from "./routes/libreta";
import departamentos from "./routes/departamentos";
import fuel from "./routes/fuel";
import drivers from "./routes/drivers";
import trucks from "./routes/trucks";
import users from "./routes/users";
import reports from "./routes/reports";
import lecturas from "./routes/lecturas";
import facturacion from "./routes/facturacion";
import camaraFrio from "./routes/camara-frio";
import tallerCubiertas from "./routes/taller-cubiertas";
import tallerBaterias from "./routes/taller-baterias";
import tallerRepuestos from "./routes/taller-repuestos";
import tallerEquipos from "./routes/taller-equipos";
import tallerServices from "./routes/taller-services";

export const app = new Hono<{ Bindings: Env; Variables: Vars }>().basePath("/api");

/**
 * Cabeceras de seguridad en todas las respuestas de la API.
 *
 * Las páginas las llevan por `public/_headers`, que se aplica a los archivos estáticos; pero ese
 * archivo NO se aplica a lo que responde el Worker —lo dice la documentación de Cloudflare—, y
 * `run_worker_first` manda /api/* al Worker. Así que acá van aparte.
 *
 * La que más importa es `nosniff`: /api/photos sirve archivos que subió un usuario, y sin ella
 * un navegador podía "adivinar" que uno era HTML y ejecutarlo.
 */
app.use("*", secureHeaders({ xFrameOptions: "DENY" }));

// `ambiente` prende la franja de PRUEBA en la app. Sólo el valor exacto "prueba" cuenta: cualquier otra cosa
// (o la variable ausente, que es lo que pasa en producción) es producción.
app.get("/health", (c) =>
  c.json({ success: true, data: { status: "ok", ambiente: c.env?.AMBIENTE === "prueba" ? "prueba" : "produccion" } }),
);

app.route("/auth", auth);
app.route("/trips", trips);
app.route("/photos", photos);
app.route("/push", push);
app.route("/providers", providers);
app.route("/templates", templates);
app.route("/libreta", libreta);
app.route("/departamentos", departamentos);
app.route("/fuel", fuel);
app.route("/drivers", drivers);
app.route("/trucks", trucks);
app.route("/users", users);
app.route("/reports", reports);
app.route("/lecturas", lecturas);
app.route("/facturacion", facturacion);
app.route("/frio", camaraFrio);
// UN solo requireAuth para todo el Taller. Antes cada una de las 5 sub-apps tenía el suyo y hono los copia todos a /taller/*: cinco verificaciones
// de JWT y cinco SELECT de users por pedido (SCAL-299). Los permisos por ruta (requireRole) siguen en cada sub-app.
app.use("/taller/*", requireAuth);
app.route("/taller", tallerCubiertas);
app.route("/taller", tallerEquipos);
app.route("/taller", tallerBaterias);
app.route("/taller", tallerRepuestos);
app.route("/taller", tallerServices);

app.notFound((c) => fail(c, "Recurso no encontrado", 404));
app.onError((err, c) => {
  console.error("API error:", err);
  return fail(c, "Error interno del servidor", 500);
});
