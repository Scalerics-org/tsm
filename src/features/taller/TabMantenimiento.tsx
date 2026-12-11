import { useSearchParams } from "react-router-dom";
import { SeccionDeComponente } from "./SeccionDeComponente";
import { Solapas } from "./Solapas";
import { TabEjes } from "./TabEjes";
import { seccionDeLaUrl, seccionesDelVehiculo, type Seccion } from "./ubicacion";
import type { Vehiculo } from "@shared/taller/tipos";

const NOMBRES: Record<Seccion, string> = {
  ejes: "Ejes",
  motor: "Motor",
  caja: "Caja de cambios",
  diferencial: "Diferencial",
  direccion: "Dirección",
  suspension: "Suspensión",
  frenos: "Frenos",
  chasis: "Chasis",
  carroceria: "Carrocería",
  electricidad: "Electricidad",
};

/**
 * Mantenimiento: la planilla del vehículo por sección. Ejes (cubiertas, frenos y rodaje) y, por cada componente que lleva
 * el vehículo, su hoja. Lo que se elige va en la URL (`?sec=`), así cada cambio de sección queda en el historial.
 */
export function TabMantenimiento({ vehiculo }: { vehiculo: Vehiculo }) {
  const [params, setParams] = useSearchParams();
  const disponibles = seccionesDelVehiculo(vehiculo.componentes);
  const seccion = seccionDeLaUrl(params, disponibles);
  const elegir = (s: Seccion) => setParams({ tab: "mantenimiento", sec: s });
  const componente = vehiculo.componentes.find((c) => c.id === seccion);

  return (
    <div className="space-y-5">
      <Solapas
        etiqueta="Secciones de mantenimiento"
        opciones={disponibles.map((s) => ({ id: s, nombre: NOMBRES[s] }))}
        actual={seccion}
        onElegir={elegir}
      />
      {/* Los vehículos de la base muestran lo que dicen sus services; sólo los de ejemplo (el montacargas) llevan el aviso. */}
      {vehiculo.id == null && (
        <p data-aviso-de-ejemplo className="border border-st-amberBd bg-st-amberBg px-3 py-1.5 text-xs text-st-amberTx">
          {seccion === "ejes"
            ? "Las cubiertas son de verdad. Los frenos y rodaje todavía son datos de ejemplo: lo que cargues ahí no se guarda en el sistema."
            : "Los componentes todavía son datos de ejemplo: lo que cargues ahí no se guarda en el sistema."}
        </p>
      )}
      {seccion === "ejes" ? <TabEjes vehiculo={vehiculo} /> : componente && <SeccionDeComponente vehiculo={vehiculo} componente={componente} />}
    </div>
  );
}
