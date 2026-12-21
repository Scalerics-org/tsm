import { Link, NavLink, Navigate, Route, Routes, useParams, useSearchParams } from "react-router-dom";
import type { ReactNode } from "react";
import { VEHICULOS } from "./datos";
import { FlotaProvider, useFlota } from "./FlotaReal";
import { buscarVehiculo } from "./flota-real";
import { NOMBRE_MONTACARGAS } from "@shared/taller/disposicion";
import { fmtDate } from "../../lib/format";
import { usePuedeCargarTaller } from "../../lib/auth";
import { NuevoService } from "./NuevoService";
import { ServiceGuardado } from "./ServiceGuardado";
import { TabHistorial } from "./TabHistorial";
import { useAvisoDeDescarte, useConServicios } from "./servicio";
import { ImportarDeLaMaqueta } from "./ImportarDeLaMaqueta";
import { MecanicosPage } from "./MecanicosPage";
import { InsumosDelCamion } from "./InsumosDelCamion";
import { FlotaPage } from "./FlotaPage";
import { TabMantenimiento } from "./TabMantenimiento";
import { TabServices } from "./TabServices";
import { TabMecanica } from "./TabMecanica";
import { NuevaReparacion } from "./NuevaReparacion";
import { TabBaterias } from "./TabBaterias";
import { Solapas } from "./Solapas";
import { StockPage } from "./StockPage";
import { GomeriaPage } from "./GomeriaPage";
import { pestanaDeLaUrl, type Pestana } from "./ubicacion";
import { fmtUsoDelVehiculo, type Vehiculo } from "@shared/taller/tipos";

/**
 * El módulo de Taller. Cubiertas, services, insumos y mecánicos son de verdad (están en la base); sólo los componentes y los frenos y rodaje
 * siguen siendo datos de ejemplo (ver el aviso en esas pantallas). Vive dentro del panel
 * de oficina (/panel/taller, sólo admin y encargado) y usa el menú y la cabecera del panel: acá sólo hay un
 * sub-menú (Flota, Stock) y la banda que avisa que es de ejemplo.
 */
export function TallerMaqueta() {
  const puedeCargar = usePuedeCargarTaller();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-ink/15">
        <div className="kicker py-2">Taller</div>
        <nav aria-label="Taller" className="flex">
          {[
            ["/panel/taller", "Flota", true],
            ["/panel/taller/gomeria", "Gomería", false],
            ["/panel/taller/stock", "Stock", false],
            ["/panel/taller/mecanicos", "Mecánicos", false],
          ].map(([to, texto, exacto]) => (
            <NavLink
              key={String(to)}
              to={String(to)}
              end={Boolean(exacto)}
              className={({ isActive }) =>
                `flex min-h-[44px] items-center border-b-[3px] px-2 font-cond sm:px-3 text-[14px] font-semibold uppercase tracking-[0.1em] ${
                  isActive ? "border-brand text-ink" : "border-transparent text-ink/55 hover:text-ink"
                }`
              }
            >
              {texto}
            </NavLink>
          ))}
        </nav>
      </div>
      <AvisoDeDescarte />
      <FlotaProvider>
      <ImportarDeLaMaqueta />
      <Routes>
        <Route index element={<FlotaPage />} />
        <Route path="gomeria" element={<GomeriaPage />} />
        <Route path="stock" element={<StockPage />} />
        <Route path="mecanicos" element={<MecanicosPage />} />
        <Route path=":patente" element={<FichaDelVehiculo />} />
        {puedeCargar && <Route path=":patente/nuevo-service" element={<EnElVehiculo>{(v) => <NuevoService vehiculo={v} />}</EnElVehiculo>} />}
        {puedeCargar && <Route path=":patente/nueva-reparacion" element={<EnElVehiculo>{(v) => <NuevaReparacion vehiculo={v} />}</EnElVehiculo>} />}
        <Route path=":patente/service/:id" element={<EnElVehiculo>{(v) => <ServiceGuardado vehiculo={v} />}</EnElVehiculo>} />
        <Route path="*" element={<Navigate to="/panel/taller" replace />} />
      </Routes>
      </FlotaProvider>
    </div>
  );
}

const PESTANAS: { id: Pestana; nombre: string }[] = [
  { id: "services", nombre: "Services" },
  { id: "mecanica", nombre: "Mecánica" },
  { id: "mantenimiento", nombre: "Mantenimiento" },
  { id: "baterias", nombre: "Baterías" },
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
        <div className="font-cond text-4xl font-semibold leading-none tabular-nums">{fmtUsoDelVehiculo(vehiculo)}</div>
        <div className="mt-1 text-xs text-ink/55">
          {vehiculo.kmSinDato ? "sin lectura de este vehículo en el sistema" : `lectura del ${fmtDate(vehiculo.lectura)} · sale de las lecturas mensuales`}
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
        <div className="space-y-5">
          <TabServices vehiculo={vehiculo} />
          <InsumosDelCamion vehiculo={vehiculo} />
        </div>
      ) : pestana === "mecanica" ? (
        <TabMecanica vehiculo={vehiculo} />
      ) : pestana === "mantenimiento" ? (
        <TabMantenimiento vehiculo={vehiculo} />
      ) : pestana === "baterias" ? (
        <TabBaterias vehiculo={vehiculo} />
      ) : (
        <TabHistorial vehiculo={vehiculo} />
      )}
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