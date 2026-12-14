import { useEffect, useState } from "react";
import { ApiError, api } from "../../lib/api";
import { usePuedeVerPrecios } from "../../lib/auth";
import type { CostoDeMantenimiento } from "@shared/taller/costo-mantenimiento";
import { useServices } from "./services-api";

/**
 * El costo por km de mantenimiento (real y estimado) de cada vehículo y el promedio de la flota. Lo calcula el servidor
 * (`GET /taller/costo-mantenimiento`) y sólo lo reciben quienes ven precios: para el resto el gancho ni lo pide.
 */

export interface CostoDeCamion extends CostoDeMantenimiento {
  truck_id: number;
  patente: string;
}

export interface CostoDeLaFlota {
  camiones: CostoDeCamion[];
  promedio_real: number | null;
  promedio_estimado: number | null;
}

/** Se vuelve a pedir cuando cambian los services o los precios de los insumos (guardar un service, editar un precio). */
export function useCostoMantenimiento(): { datos: CostoDeLaFlota | null; error: string | null } {
  const veLosPrecios = usePuedeVerPrecios();
  const { services, insumos } = useServices();
  const [datos, setDatos] = useState<CostoDeLaFlota | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!veLosPrecios) return;
    let vigente = true;
    api
      .get<CostoDeLaFlota>("/taller/costo-mantenimiento")
      .then((d) => {
        if (!vigente) return;
        setDatos(d);
        setError(null);
      })
      .catch((e) => vigente && setError(e instanceof ApiError ? e.message : "No se pudo calcular el costo por km."));
    return () => {
      vigente = false;
    };
  }, [veLosPrecios, services, insumos]);
  return { datos, error };
}
