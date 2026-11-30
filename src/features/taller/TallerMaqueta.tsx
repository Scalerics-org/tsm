import { Link, NavLink, Navigate, Route, Routes, useParams, useSearchParams } from "react-router-dom";
import { useState, type ReactNode } from "react";
import { VEHICULOS } from "./datos";
import { FlotaProvider, useFlota } from "./FlotaReal";
import { buscarVehiculo } from "./flota-real";
import { NOMBRE_MONTACARGAS } from "@shared/taller/disposicion";
import { fmtDate } from "../../lib/format";
import { NuevoService } from "./NuevoService";
import { ServiceGuardado } from "./ServiceGuardado";
import { TabHistorial } from "./TabHistorial";
import { useAvisoDeDescarte, useConServicios, useCuantoSeCargo, volverALosDatosDeEjemplo } from "./servicio";
import { FlotaPage } from "./FlotaPage";
import { TabMantenimiento } from "./TabMantenimiento";
import { TabServices } from "./TabServices";
import { Solapas } from "./Solapas";
import { StockPage } from "./StockPage";
import { pestanaDeLaUrl, type Pestana } from "./ubicacion";
import { fmtUso, type Vehiculo } from "@shared/taller/tipos";

/**
 * MAQUETA del módulo de Taller: navegable, con datos de ejemplo y sin base de datos ni API. Vive dentro del panel
 * de oficina (/panel/taller, sólo admin y encargado) y usa el menú y la cabecera del panel: acá sólo hay un
 * sub-menú (Flota, Stock) y la banda que avisa que es de ejemplo.
 */
export function TallerMaqueta() {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-ink/15">
        <div className="kicker py-2">Taller</div>
        <nav aria-label="Taller" className="flex">
          {[
            ["/panel/taller", "Flota", true],
            ["/panel/taller/stock", "Stock", false],
          ].map(([to, texto, exacto]) => (
            <NavLink
              key={String(to)}
              to={String(to)}
              end={Boolean(exacto)}
              className={({ isActive }) =>
                `flex min-h-[44px] items-center border-b-[3px] px-3 font-cond text-[14px] font-semibold uppercase tracking-[0.1em] ${
                  isActive ? "border-brand text-ink" : "border-transparent text-ink/55 hover:text-ink"
                }`
              }
            >
              {texto}
            </NavLink>
          ))}
        </nav>
        <span className="ml-auto border border-st-amberBd bg-st-amberBg px-2.5 py-1 font-cond text-[11px] font-semibold uppercase tracking-[0.12em] text-st-amberTx">
          Maqueta
        </span>
      </div>
      <AvisoDeDescarte />
      <BandaDeMaqueta />
      <FlotaProvider>
      <Routes>
        <Route index element={<FlotaPage />} />
        <Route path="stock" element={<StockPage />} />
        <Route path=":patente" element={<FichaDelVehiculo />} />
        <Route path=":patente/nuevo-service" element={<EnElVehiculo>{(v) => <NuevoService vehiculo={v} />}</EnElVehiculo>} />
        <Route path=":patente/service/:id" element={<EnElVehiculo>{(v) => <ServiceGuardado vehiculo={v} />}</EnElVehiculo>} />
        <Route path="*" element={<Navigate to="/panel/taller" replace />} />
      </Routes>
      </FlotaProvider>
    </div>
  );
}

const PESTANAS: { id: Pestana; nombre: string }[] = [
  { id: "services", nombre: "Services" },
  { id: "mantenimiento", nombre: "Mantenimiento" },
  { id: "historial", nombre: "Historial" },
];

/** El vehículo pedido, con lo que se cargó en este navegador (services nuevos y cubiertas como quedaron). */
function useVehiculoPedido(): Vehiculo | null {
  const { patente } = useParams();
  const base = buscarVehiculo(useFlota().flota, patente);
  // El hook se llama siempre: con una patente que no existe se usa uno de relleno y se devuelve null.
  const conLoCargado = useConServicios(base ?? VEHICULOS[0]);
  return base ? conLoCargado : null;
}

/** La cabecera de un vehículo: la matrícula y los km según el tacógrafo. */
function CabeceraDelVehiculo({ vehiculo }: { vehiculo: Vehiculo }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        <Link to="/panel/taller" className="font-cond text-xs font-semibold uppercase tracking-[0.12em] text-brand-700">
          ← Flota
        </Link>
        <div className="kicker mt-1">Matrícula</div>
        <h1 className="font-cond text-5xl leading-none tracking-[0.02em]">{vehiculo.patente}</h1>
        <p className="mt-1 text-sm text-ink/60">{[vehiculo.descripcion, vehiculo.disposicion?.nombre ?? (vehiculo.tipo === "montacargas" ? NOMBRE_MONTACARGAS : undefined)].filter(Boolean).join(" · ")}</p>
      </div>
      <div className="border-l-4 border-l-st-blueDot bg-white px-4 py-2.5 sm:text-right">
        <div className="kicker">{vehiculo.unidad === "h" ? "Horas · lectura del horímetro" : "Km del tacógrafo"}</div>
        <div className="font-cond text-4xl font-semibold leading-none tabular-nums">{fmtUso(vehiculo, vehiculo.km)}</div>
        <div className="mt-1 text-xs text-ink/55">
          lectura del {fmtDate(vehiculo.lectura)} · sale de las lecturas mensuales
        </div>
      </div>
    </div>
  );
}

/** Una pantalla de un vehículo (cargar un service, ver uno guardado) con su cabecera arriba. */
function EnElVehiculo({ children }: { children: (v: Vehiculo) => ReactNode }) {
  const vehiculo = useVehiculoPedido();
  if (!vehiculo) return <Navigate to="/panel/taller" replace />;
  return (
    <div className="space-y-6">
      <CabeceraDelVehiculo vehiculo={vehiculo} />
      {children(vehiculo)}
    </div>
  );
}

function FichaDelVehiculo() {
  const [params, setParams] = useSearchParams();
  const vehiculo = useVehiculoPedido();
  if (!vehiculo) return <Navigate to="/panel/taller" replace />;
  const pestana = pestanaDeLaUrl(params);
  // Cambiar de pestaña va con historial (no con replace): el botón Atrás vuelve a la pestaña de antes.
  const ir = (t: Pestana) => setParams(t === "services" ? {} : { tab: t });

  return (
    <div className="space-y-5">
      <CabeceraDelVehiculo vehiculo={vehiculo} />

      <Solapas etiqueta="Secciones del taller" opciones={PESTANAS} actual={pestana} onElegir={ir} />

      {pestana === "services" ? (
        <TabServices vehiculo={vehiculo} />
      ) : pestana === "mantenimiento" ? (
        <TabMantenimiento vehiculo={vehiculo} />
      ) : (
        <TabHistorial vehiculo={vehiculo} />
      )}
    </div>
  );
}

/**
 * La banda amarilla de arriba: avisa que es una maqueta con datos de ejemplo y que lo que se cargue queda sólo en este
 * navegador (no en un servidor), y ofrece volver a los datos de ejemplo. Borrar pide una confirmación en la misma banda.
 */
function BandaDeMaqueta() {
  const cargados = useCuantoSeCargo();
  const [confirmando, setConfirmando] = useState(false);
  return (
    <div className="border border-st-amberBd bg-st-amberBg">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
        <p className="min-w-0 flex-1 basis-80 text-xs leading-snug text-st-amberTx">
          <b>Las cubiertas ya son de verdad:</b> se guardan en el sistema y las ven todos. Los camiones y acoplados son los de la base (los que
          cargaste en Camiones), con sus km. <b>Los services y el stock de aceites y filtros siguen siendo una maqueta</b>: lo que cargues ahí queda{" "}
          <b>sólo en este navegador</b>, no se manda a ningún servidor y en otro navegador no está.
        </p>
        {confirmando ? (
          <span className="flex items-center gap-2" role="alert">
            <span className="text-xs font-semibold text-st-amberTx">¿Borrar los services y el stock de la maqueta? Las cubiertas no se tocan.</span>
            <button
              type="button"
              data-confirmar-borrado
              onClick={() => {
                volverALosDatosDeEjemplo();
                setConfirmando(false);
              }}
              className="min-h-[44px] border border-st-redDot bg-st-redDot px-3 font-cond text-[12px] font-semibold uppercase tracking-[0.06em] text-bg"
            >
              Sí, borrar
            </button>
            <button
              type="button"
              onClick={() => setConfirmando(false)}
              className="min-h-[44px] border border-st-amberBd bg-white px-3 font-cond text-[12px] font-semibold uppercase tracking-[0.06em] text-st-amberTx"
            >
              No
            </button>
          </span>
        ) : (
          <button
            type="button"
            data-volver-a-ejemplo
            onClick={() => setConfirmando(true)}
            className="min-h-[44px] border border-st-amberBd bg-white px-3 font-cond text-[12px] font-semibold uppercase tracking-[0.06em] text-st-amberTx hover:bg-st-amberBg"
          >
            Borrar lo cargado en la maqueta{cargados > 0 ? ` (${cargados})` : ""}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Las cubiertas pasaron de la maqueta (este navegador) a la base. Lo que alguien hubiera cargado de cubiertas en la maqueta no se
 * migra —es de prueba y no tiene ids confiables—: se avisa UNA vez y se borra del navegador (ver `servicio.ts`).
 */
function AvisoDeDescarte() {
  const { descarte, entendido } = useAvisoDeDescarte();
  if (!descarte) return null;
  const partes = [
    descarte.cubiertas > 0 && `${descarte.cubiertas} ${descarte.cubiertas === 1 ? "cubierta colocada" : "cubiertas colocadas"}`,
    descarte.stock > 0 && `${descarte.stock} del stock`,
    descarte.bajas > 0 && `${descarte.bajas} ${descarte.bajas === 1 ? "baja" : "bajas"}`,
  ].filter(Boolean);
  return (
    <div role="alert" data-aviso-descarte className="flex flex-wrap items-center gap-x-4 gap-y-2 border border-st-redBd bg-st-redBg px-3 py-2">
      <p className="min-w-0 flex-1 basis-80 text-sm leading-snug text-st-redTx">
        <b>Las cubiertas ahora se guardan en el sistema, y lo que habías cargado en la maqueta se descartó</b> ({partes.join(", ")}). No se
        pasa a lo nuevo: hay que cargar las cubiertas de verdad. Este aviso no vuelve a salir.
      </p>
      <button
        type="button"
        onClick={entendido}
        className="min-h-[44px] border border-st-redDot bg-white px-3 font-cond text-[12px] font-semibold uppercase tracking-[0.06em] text-st-redTx"
      >
        Entendido
      </button>
    </div>
  );
}