import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Driver, Truck } from "@shared/domain";
import { api, mensajeDe } from "../../lib/api";
import { Spinner } from "../../components/ui";
import { VEHICULOS } from "./datos";
import { recargarCubiertas, registrarPatentes, useCubiertas } from "./cubiertas-api";
import { recargarServices } from "./services-api";
import { recargarEquipos, useEquipos } from "./equipos-api";
import { recargarBaterias } from "./baterias-api";
import { recargarRepuestos } from "./repuestos-api";
import { vehiculoDeCamion } from "./flota-real";
import type { Vehiculo } from "@shared/taller/tipos";

/**
 * La flota del Taller: los camiones y acoplados que Rodrigo carga en Camiones, y los choferes de la base.
 *
 * Antes eran 13 vehículos de ejemplo escritos a mano. Lo que no está en la base (cubiertas, services) sigue
 * guardándose en este navegador, por patente. El montacargas no es un camión de la base: queda el de ejemplo.
 */
interface EstadoDeLaFlota {
  flota: Vehiculo[];
  /** Los nombres de los choferes activos, para elegir al cargar un service. */
  choferes: string[];
  /** Los mismos choferes con su id, para guardar el service con el chofer de la lista. */
  choferesConId: { id: number; name: string }[];
}

const Contexto = createContext<EstadoDeLaFlota | null>(null);

export function useFlota(): EstadoDeLaFlota {
  const e = useContext(Contexto);
  if (!e) throw new Error("useFlota debe usarse dentro de FlotaProvider");
  return e;
}

/** La flota si hay proveedor; `null` fuera de él (pantallas sueltas, pruebas de render). */
export const useFlotaSiHay = (): EstadoDeLaFlota | null => useContext(Contexto);

export function FlotaProvider({ children }: { children: ReactNode }) {
  const [camiones, setCamiones] = useState<Truck[] | null>(null);
  const [choferes, setChoferes] = useState<Driver[]>([]);
  const [error, setError] = useState("");
  const [intento, setIntento] = useState(0);
  const equipos = useEquipos();
  const reintentar = useCallback(() => setIntento((n) => n + 1), []);

  useEffect(() => {
    let vigente = true;
    setError("");
    // Los choferes son un agregado: si no llegan, se puede escribir el nombre a mano. Los camiones no: sin ellos no hay flota.
    api.get<Driver[]>("/drivers").then((d) => vigente && setChoferes(d)).catch(() => vigente && setChoferes([]));
    // Las cubiertas viven en la base: se traen junto con la flota (y se vuelven a traer al reintentar).
    void recargarCubiertas();
    void recargarServices();
    void recargarEquipos();
    void recargarBaterias();
    void recargarRepuestos();
    api
      .get<Truck[]>("/trucks")
      .then((t) => vigente && setCamiones(t))
      .catch((e) => vigente && setError(mensajeDe(e, "No se pudieron cargar los camiones.")));
    return () => {
      vigente = false;
    };
  }, [intento]);

  // Con las patentes el recorrido de una cubierta dice "GTP 4325 pos. 3" en vez de un número de vehículo.
  useEffect(() => {
    if (camiones) registrarPatentes(camiones.map((c) => ({ id: c.id, patente: c.plate })));
  }, [camiones]);

  const estado = useMemo<EstadoDeLaFlota | null>(() => {
    if (!camiones) return null;
    const asignado = new Map(choferes.filter((d) => d.default_truck_id != null).map((d) => [d.default_truck_id as number, d.name]));
    // Un remolque no tiene tacógrafo: su "km" es el contador de equipo (el del tractor que lo lleva).
    const reales = camiones.map((c) => {
      const v = vehiculoDeCamion(c, asignado.get(c.id) ?? "");
      return v.tipo === "semirremolque" || v.tipo === "acoplado" ? { ...v, km: equipos.km_equipo_hoy[c.id] ?? 0 } : v;
    });
    const montacargas = VEHICULOS.filter((v) => v.tipo === "montacargas");
    return {
      flota: [...reales, ...montacargas],
      choferes: choferes.filter((d) => d.status === "activo").map((d) => d.name),
      choferesConId: choferes.filter((d) => d.status === "activo").map((d) => ({ id: d.id, name: d.name })),
    };
  }, [camiones, choferes, equipos]);

  if (error)
    return (
      <p className="border-l-4 border-l-st-redDot bg-st-redBg px-3 py-3 text-sm text-st-redTx">
        {error}{" "}
        <button type="button" onClick={reintentar} className="underline">
          Reintentar
        </button>
      </p>
    );
  if (!estado) return <Spinner size={28} />;
  return (
    <Contexto.Provider value={estado}>
      <EsperaDeLasCubiertas>{children}</EsperaDeLasCubiertas>
    </Contexto.Provider>
  );
}

/**
 * Hasta que llegan las cubiertas de la base no se dibuja nada: sin ellas el Taller mostraría posiciones vacías que no lo
 * están. Si no llegan, se dice y se puede reintentar (y se muestra lo demás).
 */
function EsperaDeLasCubiertas({ children }: { children: ReactNode }) {
  const { listo, error } = useCubiertas();
  if (!listo && !error) return <Spinner size={28} />;
  return (
    <>
      {error && (
        <p role="alert" className="mb-4 border-l-4 border-l-st-redDot bg-st-redBg px-3 py-3 text-sm text-st-redTx">
          {error}{" "}
          <button type="button" onClick={() => void recargarCubiertas()} className="underline">
            Reintentar
          </button>
        </p>
      )}
      {children}
    </>
  );
}
