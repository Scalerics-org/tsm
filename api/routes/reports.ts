import { fotoQueFalta, leFaltaCarga } from "../lib/fotos-faltantes";
import { surtidasARevisar, surtidasParaLaFicha, consumoPorSurtida } from "../lib/surtidas-a-revisar";
import { viajesAFacturar } from "../lib/resumen-cliente";
import { Hono } from "hono";
import type { Env, Vars } from "../env";
import { ok, fail } from "../lib/response";
import { requireAuth, requireRole } from "../middleware/auth";
import {
  ROLES,
  TRIP_STATUS,
  monthlyConsumption,
  consumoMensualParaMostrar,
  type PendienteCobro,
  type Trip, destinoVisible, origenVisible } from "../../shared/domain";
import { listTrips, listTripsFacturables } from "../repos/trips";
import { columnasDeCampos, encabezado, filasDeViaje, resumenParaElCliente, planillaParaFacturar, soloLoPendiente } from "../lib/export-viajes";
import { csvResponse } from "../lib/csv";
import { consumoDelCamion, consumoMensualDelCamion } from "../lib/consumo-camiones";
import { verificarMeses } from "../../shared/verificacion-mensual";
import { tramosDelPeriodo, tramosDeLaVentana, ventanaDeFotos, kmVacios, vaciosDelPeriodo, paraVacios, esBusquedaDeCarga } from "../../shared/vacios";
import { periodoAnterior } from "../../shared/domain";
import { listaDeFacturas } from "../../shared/facturacion-por-cliente";
import { getLectura } from "../repos/lecturas";
import { esMes, mesDe, rangoDelMes } from "../../shared/periodo-mes";
import { resumenCliente } from "../lib/resumen-cliente";
import { listTemplates } from "../repos/templates";
import { listFuelLogs } from "../repos/fuel";
import { listSurtidasFrioDesde } from "../repos/camara-frio";
import { DIAS_REPETIDAS_VIGENTES, repetidasVigentes, surtidasRepetidas } from "../../shared/surtidas-repetidas";
import { soloCamiones } from "../../shared/clase-vehiculo";
import { listTrucks, listCamiones, getTruck } from "../repos/trucks";
import { listDrivers, getDriver } from "../repos/drivers";
import { tripPhotoStatus } from "../repos/photos";
import { DIAS_PARA_AVISAR, avisosDeVencimientos, hoyEnUruguay } from "../../shared/vencimientos";

const reports = new Hono<{ Bindings: Env; Variables: Vars }>();

/**
 * Los documentos vencidos o por vencer, para el Resumen: "SOA del GTP 4382 vence en 12 días".
 *
 * Sólo AVISA: nada de esto frena una salida ni una ruta. Lo ven la oficina y el mecánico (que mira los vencimientos de
 * camiones y choferes); el lector no, y la ruta no está en su lista blanca. Un pedido aparte y no parte del resumen: si esto
 * falla, el Resumen sigue cargando.
 *
 * Está DECLARADA ANTES del `reports.use("*")` de abajo, con su propio `requireAuth` y `requireRole` (sin el lector), a propósito: Hono corre
 * los manejadores en el orden en que se registran y esta ruta contesta sin llamar a `next()`, así que ese `use` —que cierra
 * todo el router al mecánico— no la alcanza. Así el mecánico entra SÓLO por acá y no se abre ninguna otra ruta de reportes
 * (`/truck/:id`, `/consumo`, el resumen...). Si alguien mueve esta ruta debajo del `use`, el mecánico recibe 403 y el test
 * `permisos-mecanico` lo avisa. La lista blanca de `requireAuth` es la segunda llave.
 */
reports.get("/vencimientos", requireAuth, requireRole(ROLES.ENCARGADO, ROLES.ADMIN, ROLES.MECANICO), async (c) => {
  const [camiones, choferes] = await Promise.all([listTrucks(c.env.DB), listDrivers(c.env.DB)]);
  const hoy = hoyEnUruguay();
  return ok(c, { hoy, dias_para_avisar: DIAS_PARA_AVISAR, avisos: avisosDeVencimientos({ camiones, choferes }, hoy) });
});

/**
 * El lector entra acá por DOS puertas: `trips.csv`, el Excel de la lista que está mirando, y
 * `consumo`, el rendimiento por camión. El resto de los reportes —el resumen, las alertas, los
 * pendientes de cobro, el Excel de combustible— no los alcanza, porque `requireAuth` corre antes
 * que este `requireRole` y su lista blanca sólo tiene esas dos rutas. Está nombrado acá para que
 * el permiso no parezca un descuido al leer el archivo.
 */
// El mecánico entra igual que el lector (ve la ficha del camión, el consumo y el Excel común); lo que no se le abre lo cierra la
// lista blanca de `requireAuth`, no este `requireRole` (ver `permisos-mecanico.ts`).
reports.use("*", requireAuth, requireRole(ROLES.ENCARGADO, ROLES.ADMIN, ROLES.LECTOR, ROLES.MECANICO));

function roundTo(n: number, d = 1): number {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

// ── Resumen: totales, por camión, por cliente ──
reports.get("/summary", async (c) => {
  const q = c.req.query();
  const range = { from: q.from, to: q.to };
  const [trucks, trips, fuel, allFuel, todosLosViajes] = await Promise.all([
    // Sólo camiones: un remolque no tiene km, litros ni viajes que resumir.
    listCamiones(c.env.DB),
    listTrips(c.env.DB, { from: range.from, to: range.to }),
    listFuelLogs(c.env.DB, { from: range.from, to: range.to }),
    listFuelLogs(c.env.DB, {}),
    // Los vacíos se calculan sobre TODOS los viajes y se filtran después (`vaciosDelPeriodo`):
    // con los del rango solos se pierde el tramo del borde de mes.
    listTrips(c.env.DB, {}),
  ]);

  const vaciosDelCamion = (truckId: number) => {
    const v = vaciosDelPeriodo(
      todosLosViajes
        .filter((x) => x.truck_id === truckId && x.status !== TRIP_STATUS.CANCELADO)
        .map(paraVacios),
      range.from,
      range.to,
    );
    return {
      km_retorno: Math.round(v.km_retorno),
      km_reposicion: Math.round(v.km_reposicion),
      tramos_vacios: v.tramos,
      vacios_sin_km: v.sin_km,
    };
  };

  const byTruck = trucks.map((t) => {
    const tTrips = trips.filter((x) => x.truck_id === t.id);
    // Con TODAS las surtidas del camión, no con `fuel` que ya viene recortado por el período.
    // La línea de base tiene que salir de ANTES del rango: recortando primero, el arranque del
    // período quedaba sin contra qué medirse. Es el mismo corte de mes que reportó el cliente,
    // y por eso esta tarjeta y la de consumo mensual decían cosas distintas del mismo camión
    // (10.816 km / 2,74 acá contra 11.197 / 2,77 abajo).
    const fs = consumoDelCamion(
      allFuel.filter((x) => x.truck_id === t.id),
      range.from,
      range.to,
    );
    return {
      truck_id: t.id,
      plate: t.plate,
      trips: tTrips.length,
      completed: tTrips.filter((x) => x.status === TRIP_STATUS.COMPLETADO).length,
      // Sin los cancelados, igual que en la ficha del camión: un viaje que no se hizo no cargó.
      tons: roundTo(
        tTrips.filter((x) => x.status !== TRIP_STATUS.CANCELADO).reduce((s, x) => s + (x.kilos_carga ?? 0), 0),
      ),
      km: fs.km,
      liters: fs.liters,
      consumption_kml: fs.consumption_kml,
      // "No veo bien dónde quedó el resumen, identificado por camión." Estaba repartido entre
      // la ficha de cada camión y la letra chica de Control; acá queda en la tabla de todos.
      ...vaciosDelCamion(t.id),
    };
  });

  // Por cliente (proveedor)
  const provMap = new Map<string, { trips: number; completed: number; tons: number }>();
  for (const t of trips) {
    const p = provMap.get(t.provider_name) ?? { trips: 0, completed: 0, tons: 0 };
    p.trips += 1;
    if (t.status === TRIP_STATUS.COMPLETADO) p.completed += 1;
    // Un viaje cancelado no llevó nada. La tabla de al lado, "Por camión", ya los descontaba:
    // el mismo período mostraba dos totales de kilos distintos según qué tabla se mirara.
    if (t.status !== TRIP_STATUS.CANCELADO) p.tons += t.kilos_carga ?? 0;
    provMap.set(t.provider_name, p);
  }
  const byProvider = [...provMap.entries()]
    .map(([name, v]) => ({ name, trips: v.trips, completed: v.completed, tons: roundTo(v.tons) }))
    .sort((a, b) => b.trips - a.trips);

  const monthlyByTruck = trucks
    .map((t) => {
      const surtidas = allFuel.filter((f) => f.truck_id === t.id);
      // La verificación mensual del gasoil (Rodrigo, 22/9): los mismos km y litros de cada mes,
      // más si se fueron del rango habitual de ESTE camión. Sólo acá: el lector no ve el Resumen.
      const ver = verificarMeses(
        surtidas.map((f) => ({
          id: f.id,
          odometer_km: f.odometer_km,
          liters: f.liters,
          is_full: !!f.is_full,
          logged_at: f.logged_at,
        })),
      );
      return {
        truck_id: t.id,
        plate: t.plate,
        rango: { mediana: ver.mediana === null ? null : roundTo(ver.mediana, 2), tramos: ver.tramos },
        months: consumoMensualDelCamion(surtidas).map((m) => ({
          ...m,
          verificacion: ver.meses.find((v) => v.month === m.month) ?? null,
        })),
      };
    })
    .filter((t) => t.months.length > 0);

  return ok(c, {
    totals: {
      trips: trips.length,
      en_curso: trips.filter((x) => x.status === TRIP_STATUS.EN_CURSO).length,
      completados: trips.filter((x) => x.status === TRIP_STATUS.COMPLETADO).length,
      surtidas: fuel.length,
    },
    byTruck,
    byProvider,
    monthlyByTruck,
  });
});

// ── Consumo por camión: la pantalla del "solo mirar" ──
// Sólo el rendimiento. No trae kilos por cliente, cobros ni facturación, que es lo que hace que
// el lector no pueda pedir `/summary`. Lo pueden pedir encargado, admin y lector; el lector
// entra porque `permisos-lector.ts` lo nombra.
reports.get("/consumo", async (c) => {
  const q = c.req.query();
  const [trucks, allFuel] = await Promise.all([listCamiones(c.env.DB), listFuelLogs(c.env.DB, {})]);

  // Un camión sin una sola surtida no tiene nada que medir: queda afuera en vez de llenar la
  // pantalla de filas en blanco.
  const camiones = trucks.flatMap((t) => {
    const surtidas = allFuel.filter((f) => f.truck_id === t.id);
    if (surtidas.length === 0) return [];
    return [
      {
        plate: t.plate,
        expected_kml: t.avg_km_litro,
        ...consumoDelCamion(surtidas, q.from, q.to),
        months: consumoMensualDelCamion(surtidas),
      },
    ];
  });

  return ok(c, { camiones });
});

// ── Alertas de control ──
reports.get("/alerts", async (c) => {
  const now = Date.now();
  const desdeRepetidas = new Date(now - DIAS_REPETIDAS_VIGENTES * 86_400_000).toISOString().slice(0, 10);
  const [trips, photoStatus, drivers, vehiculos, allFuel, frioReciente] = await Promise.all([
    listTrips(c.env.DB, { status: TRIP_STATUS.EN_CURSO }),
    tripPhotoStatus(c.env.DB, { status: TRIP_STATUS.COMPLETADO }),
    listDrivers(c.env.DB),
    // TODOS los vehículos: los remolques también tienen SOA y sticker que vencen.
    listTrucks(c.env.DB),
    listFuelLogs(c.env.DB, {}),
    listSurtidasFrioDesde(c.env.DB, desdeRepetidas),
  ]);

  const OVERDUE_HOURS = 24;
  const overdue = trips
    .map((t) => {
      const started = Date.parse(t.started_at.replace(" ", "T") + "Z") || now;
      const hours = Math.floor((now - started) / 3_600_000);
      return { ...t, hours };
    })
    .filter((t) => t.hours >= OVERDUE_HOURS)
    .map((t) => ({
      id: t.id,
      provider_name: t.provider_name,
      origin: origenVisible(t),
      // Un internacional en curso todavía no tiene destino (se pide al cerrar): sin esto Control
      // mostraba "Salto → " con la flecha colgando.
      destination: destinoVisible(t),
      driver_name: t.driver_name,
      truck_plate: t.truck_plate,
      hours: t.hours,
    }));

  // Sólo las fotos que se le tenían que pedir: no a un viaje vacío, ni a una plantilla que no
  // pide foto, ni a un viaje cargado desde oficina, ni sin R2. Ver `api/lib/fotos-faltantes.ts`.
  const conR2 = !!c.env.FOTOS;
  const missingPhotos = photoStatus
    .map((p) => ({ ...p, missing: fotoQueFalta(p, conR2) ?? "" }))
    .filter((p) => p.missing)
    .map((p) => ({
      id: p.id,
      provider_name: p.provider_name,
      origin: origenVisible(p),
      destination: destinoVisible(p),
      driver_name: p.driver_name,
      missing: p.missing,
    }));

  // Un solo criterio para todos los vencimientos: el mismo del Resumen (`/vencimientos`), con el mismo
  // umbral (`DIAS_PARA_AVISAR`) y la misma cuenta de días de Uruguay. Control tenía la suya, a 60 días y
  // con `Date.now()` en UTC: el mismo chofer podía figurar "por vencer" en una pantalla y no en la otra.
  const vencimientos = avisosDeVencimientos({ camiones: vehiculos, choferes: drivers }, hoyEnUruguay());
  // Todo lo demás de Control mide ruta (rendimiento, surtidas repetidas): sólo camiones.
  const trucks = soloCamiones(vehiculos);
  // `expiringLicenses` se sigue mandando, con la misma cuenta, para una pestaña de Control abierta antes
  // del deploy: leería `undefined.length` y se rompería. Ya no la usa la pantalla nueva.
  const expiringLicenses = vencimientos
    .filter((v) => v.de === "chofer" && v.documento === "Libreta de conducir")
    .map((v) => ({ driver_id: v.id, name: v.quien, license_expiry: v.fecha, days: v.dias }));

  // 15% POR DEBAJO del rendimiento esperado. En km/L más es mejor, así que la comparación
  // va al revés que cuando esto se medía en L/100 km: rendir menos es la señal de problema.
  const ANOMALY = 0.85;
  const fuelAnomalies = trucks
    .map((t) => {
      const months = monthlyConsumption(
        allFuel
          .filter((f) => f.truck_id === t.id)
          .map((f) => ({ odometer_km: f.odometer_km, liters: f.liters, is_full: !!f.is_full, logged_at: f.logged_at })),
      );
      const lastClosed = months.find((m) => m.closed && m.kml != null);
      if (!lastClosed || lastClosed.kml == null || t.avg_km_litro <= 0) return null;
      const rindeMenos = lastClosed.kml < t.avg_km_litro * ANOMALY;
      return rindeMenos
        ? {
            truck_id: t.id,
            plate: t.plate,
            month: lastClosed.month,
            expected: t.avg_km_litro,
            actual: roundTo(lastClosed.kml, 2),
            // Negativo: cuánto por debajo del esperado quedó.
            pct: Math.round((lastClosed.kml / t.avg_km_litro - 1) * 100),
          }
        : null;
    })
    .filter(Boolean);

  // Surtidas que parecen la misma cargada dos veces (gasoil y cámara de frío). Sólo avisa: la oficina
  // decide cuál sobra, con la boleta en la mano. Ver `shared/surtidas-repetidas.ts`.
  const placa = new Map(trucks.map((t) => [t.id, t.plate]));
  const ahoraD = new Date(now);
  const repetida = (tipo: "gasoil" | "frio") => (p: ReturnType<typeof surtidasRepetidas>[number]) => ({
    tipo,
    truck_id: p.segunda.truck_id,
    plate: placa.get(p.segunda.truck_id) ?? "",
    liters: p.segunda.liters,
    odometer_km: p.segunda.odometer_km ?? null,
    primera: { id: p.primera.id, logged_at: p.primera.logged_at },
    segunda: { id: p.segunda.id, logged_at: p.segunda.logged_at },
    minutos: p.minutos,
  });
  const surtidasRepetidasAviso = [
    ...repetidasVigentes(surtidasRepetidas(allFuel), ahoraD).map(repetida("gasoil")),
    ...repetidasVigentes(surtidasRepetidas(frioReciente), ahoraD).map(repetida("frio")),
  ].sort((a, b) => b.segunda.logged_at.localeCompare(a.segunda.logged_at));

  return ok(c, { overdue, missingPhotos, expiringLicenses, vencimientos, fuelAnomalies, surtidasRepetidas: surtidasRepetidasAviso });
});

// ── Ficha por camión ──
reports.get("/truck/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const truck = await getTruck(c.env.DB, id);
  if (!truck) return fail(c, "Camión no encontrado", 404);
  // ?mes=2026-09 filtra viajes, vacíos y kilos a ese mes (los días son los de siempre: el día UTC de la fecha
  // guardada, igual que el Resumen). Sin `mes`, o con cualquier otra cosa, es todo el historial como antes.
  const mes = esMes(c.req.query("mes")) ? (c.req.query("mes") as string) : null;
  // ?por=fotos (desde Control): la ventana de foto a foto del tacógrafo, la MISMA cuenta de la tarjeta "Kilómetros
  // sin justificar" (`/lecturas/auditoria`), en vez del mes calendario del Resumen. Cuentan distinto a propósito:
  // acá el tramo del borde (del último viaje antes de la foto previa al primero de adentro) no entra.
  const porFotos = mes != null && c.req.query("por") === "fotos";
  const [fotoPrevia, fotoDelMes] = porFotos
    ? await Promise.all([
        getLectura(c.env.DB, id, periodoAnterior(mes as string)),
        getLectura(c.env.DB, id, mes as string),
      ])
    : [null, null];
  const ventana = porFotos ? ventanaDeFotos(mes as string, fotoPrevia?.tomada_at, fotoDelMes?.tomada_at) : null;
  const rango = mes && !porFotos ? rangoDelMes(mes) : null;
  const enPeriodo = (t: { started_at: string }) => {
    if (ventana) return t.started_at >= ventana.desde && t.started_at <= ventana.hasta;
    const dia = t.started_at.slice(0, 10);
    return !rango || (dia >= rango.desde && dia <= rango.hasta);
  };
  const [trips, fuel] = await Promise.all([
    listTrips(c.env.DB, { truckId: id }),
    listFuelLogs(c.env.DB, { truckId: id }),
  ]);
  // La ficha muestra lo mismo que el Resumen: el mes abierto con la cuenta del chofer.
  const monthly = consumoMensualParaMostrar(
    fuel.map((f) => ({ odometer_km: f.odometer_km, liters: f.liters, is_full: !!f.is_full, logged_at: f.logged_at })),
    hoyEnUruguay(),
  ).map((m) => ({
    month: m.month,
    km: Math.round(m.km),
    liters: Math.round(m.liters),
    kml: m.kml != null ? roundTo(m.kml, 2) : null,
    closed: m.closed,
    en_curso: m.en_curso,
  }));
  // Los tramos vacíos, deducidos de la seguidilla de viajes de ESTE camión. Se calculan
  // sobre todos sus viajes y no sobre los 20 que se muestran: el hueco entre dos viajes
  // necesita a los dos, y recortar la lista primero inventaría vacíos donde no los hay.
  //
  // SIN LOS CANCELADOS. Un viaje cancelado no se hizo, así que el camión nunca estuvo en
  // ese destino: dejarlo adentro parte la cadena en dos y aparecen tramos que no existieron.
  // Lo encontró el cliente probando: arrancó tres viajes, los canceló, y le quedaron
  // figurando como vacíos en la ficha. Control ya los filtraba; esta pantalla no.
  const hechos = trips.filter((t) => t.status !== TRIP_STATUS.CANCELADO);
  // Con un mes elegido cada tramo cuenta en el mes en que arranca el viaje siguiente (cuando el camión fue a buscar
  // la carga), y se calcula sobre TODOS los viajes del camión: el tramo del borde necesita al último del mes anterior.
  const vacios = ventana
    ? tramosDeLaVentana(hechos.map(paraVacios), ventana)
    : tramosDelPeriodo(hechos.map(paraVacios), rango?.desde, rango?.hasta);
  const delPeriodo = trips.filter(enPeriodo);
  const hechosDelPeriodo = hechos.filter(enPeriodo);

  // El aviso de litros se calcula con TODAS las surtidas y con la misma función que Control
  // (`surtidasARevisar`). Antes lo recalculaba la pantalla con las 20 que le llegaban: con más
  // de 20, la mediana salía de otra muestra y las dos pantallas marcaban surtidas distintas.
  const aRevisar = surtidasARevisar(fuel);
  const marcadas = new Set(aRevisar.sospechosas.map((s) => s.id));

  return ok(c, {
    truck,
    // Con un mes se ven todos los de ese mes (hasta 100); sin mes, los 20 últimos como siempre.
    trips: delPeriodo.slice(0, rango || ventana ? 100 : 20),
    viajes_total: delPeriodo.length,
    // Los meses en que el camión tuvo viajes, del más nuevo al más viejo: lo que ofrece el selector.
    meses: [...new Set(trips.map((t) => mesDe(t.started_at)))].sort().reverse(),
    periodo: {
      mes,
      por: porFotos ? "fotos" : "calendario",
      desde: ventana?.desde ?? rango?.desde ?? null,
      hasta: ventana?.hasta ?? rango?.hasta ?? null,
      // Con la ventana de fotos, si falta alguna de las dos el borde es el del mes (lo mismo que hace Control).
      foto_previa: fotoPrevia?.tomada_at ?? null,
      foto_del_mes: fotoDelMes?.tomada_at ?? null,
    },
    monthly,
    fuel: surtidasParaLaFicha(fuel, marcadas),
    surtidas_a_revisar: Object.fromEntries(aRevisar.sospechosas.map((s) => [s.id, s.motivo])),
    // El km/L de cada llenado, con TODAS las surtidas (el primer tramo de la lista necesita la
    // anterior, que puede no venir entre las 20).
    consumo_por_surtida: consumoPorSurtida(fuel),
    vacios: (rango || ventana ? vacios : vacios.slice(-20)).slice().reverse(),
    km_vacios: kmVacios(vacios),
    // Retorno y "a buscar carga" por separado, como en el Resumen.
    km_retorno: kmVacios(vacios.filter((t) => t.tipo === "retorno")),
    km_reposicion: kmVacios(vacios.filter(esBusquedaDeCarga)),
    vacios_sin_km: vacios.filter((t) => t.km == null).length,
    // Mismo criterio que los vacíos: un viaje cancelado no cargó nada, así que sus kilos
    // no son toneladas transportadas. La lista de arriba SÍ los sigue mostrando — la
    // oficina tiene que poder ver que existieron—, pero no entran en el total.
    tons: roundTo(hechosDelPeriodo.reduce((s, t) => s + (t.kilos_carga ?? 0), 0)),
  });
});

// ── Ficha por chofer ──
reports.get("/driver/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const driver = await getDriver(c.env.DB, id);
  if (!driver) return fail(c, "Chofer no encontrado", 404);
  const [trips, photoStatus] = await Promise.all([
    listTrips(c.env.DB, { driverId: id }),
    tripPhotoStatus(c.env.DB, { status: TRIP_STATUS.COMPLETADO, driverId: id }),
  ]);
  const withPhoto = photoStatus.filter((p) => p.has_carga > 0).length;
  // "Sin foto" son los que la tenían que tener y no la tienen. Un viaje cargado desde oficina
  // no cuenta en ninguno de los dos: no es cumplimiento del chofer, pasó sin la app.
  const withoutPhoto = photoStatus.filter((p) => leFaltaCarga(p, !!c.env.FOTOS)).length;
  return ok(c, {
    driver,
    trips: trips.slice(0, 30),
    stats: {
      total: trips.length,
      completed: trips.filter((t) => t.status === TRIP_STATUS.COMPLETADO).length,
      tons: roundTo(trips.reduce((s, t) => s + (t.kilos_carga ?? 0), 0)),
      withPhoto,
      withoutPhoto,
    },
  });
});

// ── Exports CSV ──
// El armado del archivo vive en `api/lib/csv.ts`: acá adentro no se podía probar, y las
// reglas de escapado son justo las que rompen en silencio.
// Una fila por carga: es la unidad facturable. Los viajes de un solo tramo
// exportan una fila, igual que antes.
reports.get("/trips.csv", async (c) => {
  const q = c.req.query();
  // La planilla para facturar (con el Nro Fac.) es de oficina. La lista blanca del lector mira sólo método y ruta,
  // no la query, así que el freno va acá: el Excel común sigue siendo suyo.
  if (q.planilla === "facturar" && (c.get("user").role === ROLES.LECTOR || c.get("user").role === ROLES.MECANICO)) {
    return fail(c, "La planilla para facturar es de oficina", 403);
  }
  // La pantalla ya mandaba chofer, camión y estado —es el mismo `query` con el que pide la
  // lista—, pero acá se leían sólo las fechas: el Excel bajaba TODO y no lo que se estaba
  // mirando. Los nombres de los parámetros son los mismos que en GET /api/trips.
  const filtros = {
    from: q.from,
    to: q.to,
    provider: q.provider || undefined,
    cliente: q.cliente || undefined,
    templateId: Number(q.plantilla) > 0 ? Number(q.plantilla) : undefined,
    facturado: q.facturado === "si" || q.facturado === "no" ? (q.facturado as "si" | "no") : undefined,
    pago: q.pago === "si" || q.pago === "no" ? (q.pago as "si" | "no") : undefined,
    factura: listaDeFacturas(c.req.queries("factura")).slice(0, 40),
    driverId: q.driver ? Number(q.driver) : undefined,
    truckId: q.truck ? Number(q.truck) : undefined,
    status: (q.status as Trip["status"]) || undefined,
  };
  // Desde el resumen por cliente se pide SÓLO lo facturable, que es lo que esa pantalla
  // muestra. Antes el botón bajaba todo —ya facturados y cancelados incluidos, sin ninguna
  // columna que los distinguiera—, así que el total del Excel no coincidía con el de la
  // pantalla, y facturando desde el Excel se podía cobrar dos veces un viaje.
  const soloFacturables = q.facturables === "1";
  // Con filtros de facturación, o para la planilla de facturar, hace falta la factura de cada cliente: por
  // cliente el estado no está en las columnas del viaje. Sin eso, el Excel filtraba distinto que la pantalla.
  const conFacturacion = soloFacturables || !!(filtros.facturado || filtros.pago || filtros.factura.length) || q.planilla === "facturar";
  const [trips, templates] = await Promise.all([
    soloFacturables
      ? listTripsFacturables(c.env.DB, filtros).then((ts) =>
          viajesAFacturar(ts, { incluirFacturados: q.incluirFacturados === "1" }),
        )
      : conFacturacion
        ? listTripsFacturables(c.env.DB, filtros)
        : listTrips(c.env.DB, filtros),
    listTemplates(c.env.DB),
  ]);
  // El remito, la boleta y el número de orden salen cada uno en su columna, no apelmazados
  // en una sola celda: así se ordena, se filtra y se suma por cualquiera de ellos.
  const campos = columnasDeCampos(trips, templates);
  // La planilla corta, la que Rodrigo armaba a mano borrando columnas para facturar (19/9).
  if (q.planilla === "facturar") {
    return csvResponse(
      q.provider ? `facturar-${q.provider}.csv` : "facturar.csv",
      planillaParaFacturar(trips, campos),
    );
  }
  // Para facturar, lo ya facturado a un cliente no vuelve a salir: las cargas de un cliente facturado se
  // sacan del Excel por carga igual que los viajes facturados enteros no vienen sin `incluirFacturados`.
  const rows = trips.flatMap((t) => filasDeViaje(soloFacturables && q.incluirFacturados !== "1" ? soloLoPendiente(t as any) : t, campos));
  return csvResponse(q.provider ? `viajes-${q.provider}.csv` : "viajes.csv", [encabezado(campos), ...rows]);
});

/**
 * GET /api/reports/cliente.csv?provider=…&from=…&to=… — el resumen para mandarle al cliente.
 *
 * Las mismas filas que /trips.csv con las columnas que le sirven al cliente: fecha, destino,
 * clientes de la carga y los datos propios de su viaje. Sin cobro, sin chofer ni camión, y
 * sin los cancelados. Las reglas viven en `resumenParaElCliente`, donde se pueden probar.
 *
 * El cliente es obligatorio: un "resumen para el cliente" de todos los clientes mezclados no
 * se le puede mandar a nadie.
 */
reports.get("/cliente.csv", async (c) => {
  const q = c.req.query();
  if (!q.provider) return fail(c, "Falta el cliente", 400);
  const [trips, templates] = await Promise.all([
    listTrips(c.env.DB, { from: q.from, to: q.to, provider: q.provider }),
    listTemplates(c.env.DB),
  ]);
  // Sólo lo ENTREGADO. Este papel se le manda al cliente y no lleva columna Estado —a
  // propósito—, así que un viaje todavía en la ruta entraba como si estuviera entregado y el
  // cliente no tenía cómo distinguirlo. Hoy son 4, uno con 560 pallets.
  //
  // Los ya facturados sí van: es el resumen de lo que se le llevó en el período, no la lista
  // de lo que falta cobrar. Los cancelados los saca `resumenParaElCliente`.
  const entregados = trips.filter((t) => t.status !== TRIP_STATUS.EN_CURSO);
  const campos = columnasDeCampos(entregados, templates);
  return csvResponse(`resumen-${q.provider}.csv`, resumenParaElCliente(entregados, campos));
});

// Cargas sin regla de facturación: el único trabajo manual que queda, y es una vez
// por combinación nueva, no por viaje.
reports.get("/pendientes-cobro", async (c) => {
  // Mismo criterio que el resumen para facturar: un viaje cancelado no se cobra, y a uno ya
  // facturado no le sirve una regla nueva. Contarlos empuja a la oficina a definir reglas para
  // plata que no existe, e infla el número que mide si el módulo está al día.
  const todos = await listTripsFacturables(c.env.DB, {});
  const trips = viajesAFacturar(todos);
  const pendientes: PendienteCobro[] = trips.flatMap((t) =>
    t.segments
      .map((s, idx) => ({ ...s, idx, trip_id: t.id, fecha: t.started_at.slice(0, 10), cliente: t.provider_name }))
      .filter((s) => !s.cobro_tipo),
  );
  return ok(c, pendientes);
});

// Consumo por tramo (L/100km): se asigna a la surtida que CIERRA el tramo (la de llenado).
// Un tramo va de un llenado al siguiente; los litros = todo lo cargado en el medio + el llenado final.
function segmentConsumption(
  logs: { id: number; truck_id: number; odometer_km: number; liters: number; is_full: number; logged_at: string }[],
): Map<number, number> {
  const out = new Map<number, number>();
  const byTruck = new Map<number, typeof logs>();
  for (const l of logs) {
    const arr = byTruck.get(l.truck_id) ?? [];
    arr.push(l);
    byTruck.set(l.truck_id, arr);
  }
  for (const arr of byTruck.values()) {
    arr.sort((a, b) => (a.logged_at < b.logged_at ? -1 : a.logged_at > b.logged_at ? 1 : 0));
    let accum = 0;
    let prevFullOdo: number | null = null;
    for (const e of arr) {
      accum += e.liters;
      if (e.is_full) {
        if (prevFullOdo != null && e.odometer_km > prevFullOdo) {
          out.set(e.id, (accum / (e.odometer_km - prevFullOdo)) * 100);
        }
        prevFullOdo = e.odometer_km;
        accum = 0;
      }
    }
  }
  return out;
}

reports.get("/fuel.csv", async (c) => {
  const q = c.req.query();
  const fuel = await listFuelLogs(c.env.DB, { from: q.from, to: q.to, truckId: q.truck ? Number(q.truck) : undefined });
  const cons = segmentConsumption(fuel.map((f) => ({ ...f, is_full: f.is_full ? 1 : 0 })));
  const header = ["ID", "Camión", "Chofer", "Odómetro", "Litros", "Llenado completo", "Consumo L/100km", "Fecha"];
  const rows = fuel.map((f) => [
    f.id, f.truck_plate ?? "", f.driver_name ?? "", f.odometer_km, f.liters, f.is_full ? "Sí" : "No",
    cons.has(f.id) ? roundTo(cons.get(f.id)!) : "", f.logged_at,
  ]);
  return csvResponse("surtidas.csv", [header, ...rows]);
});

/**
 * GET /api/reports/cliente?provider=X&from=&to=&porDestino=1
 *
 * El resumen que la oficina usa para facturarle a un cliente. Las columnas salen de los
 * campos que ese cliente pide en sus plantillas, así que no hay una pantalla por cliente:
 * Casarone muestra remito y toneladas, TYCSUR el MIC, Cañuelas la hoja de ruta.
 */
reports.get("/cliente", async (c) => {
  const q = c.req.query();
  const provider = q.provider?.trim();
  if (!provider) return fail(c, "Elegí el cliente", 400);

  // Se leen con la marca de factura, no con listTrips a secas: es lo que permite que un
  // viaje ya facturado no vuelva a aparecer en el próximo corte. "Al mes que viene, yo ya sé
  // que todo lo que está con el número de factura, esos viajes quedan afuera."
  const [trips, templates] = await Promise.all([
    listTripsFacturables(c.env.DB, { provider, from: q.from, to: q.to }),
    listTemplates(c.env.DB),
  ]);

  return ok(c, {
    provider,
    desde: q.from ?? null,
    hasta: q.to ?? null,
    ...resumenCliente(trips, templates.filter((t) => t.provider_name === provider), {
      porDestino: q.porDestino === "1",
      incluirFacturados: q.incluirFacturados === "1",
    }),
  });
});

export default reports;
