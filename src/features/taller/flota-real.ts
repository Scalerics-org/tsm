import type { Truck } from "@shared/domain";
import { hoyEnUruguay } from "@shared/vencimientos";
import { componentesSinHistoria } from "@shared/taller/componentes";
import { disposicionDeCamion } from "@shared/taller/flota-real";
import type { Disposicion } from "@shared/taller/disposicion";
import type { TipoVehiculo, Vehiculo } from "@shared/taller/tipos";

/**
 * Los camiones y acoplados de la base, vistos como vehículos del Taller.
 *
 * Rodrigo carga la flota en Camiones con un "Tipo" de texto libre ("TRACTOR DOBLE EJE", "03-SEMIREMOLQUE 2 EJES",
 * "099- EMIREMOLQUE-S48 FURGON"…). Acá se traduce a uno de los tipos con dibujo del Taller. Cuando el texto no
 * alcanza para decidir, se elige el más probable y se AVISA en pantalla (`aConfirmar`) en vez de callarse.
 */

const TIPO_DE_CARROCERIA: Record<Disposicion["carroceria"], TipoVehiculo> = {
  rigido: "camion",
  tractor: "camion",
  semirremolque: "semirremolque",
  acoplado: "acoplado",
};

const descripcionDe = (c: Pick<Truck, "brand" | "model" | "year">) => {
  const nombre = [c.brand, c.model].map((s) => (s ?? "").trim()).filter(Boolean).join(" ");
  return [nombre, c.year ? String(c.year) : ""].filter(Boolean).join(" · ");
};

/**
 * Un camión (o acoplado) de la base como vehículo del Taller.
 *
 * Lo que la base no tiene —cubiertas, services— arranca vacío: se carga desde el Taller. `kmPorDia` queda en 0
 * ("no se sabe") y las pantallas no estiman fechas con eso. `choferAsignado` es el nombre, si se sabe.
 */
export function vehiculoDeCamion(camion: Truck, choferAsignado = "", hoy: string = hoyEnUruguay()): Vehiculo {
  // La que eligió la oficina en Camiones; si no eligió, la que sale del texto del Tipo (con su aviso "A confirmar").
  const disposicion = disposicionDeCamion(camion);
  const tipo = TIPO_DE_CARROCERIA[disposicion.carroceria];
  return {
    id: camion.id,
    patente: camion.plate,
    tipo,
    descripcion: descripcionDe(camion),
    disposicion,
    lectura: camion.odometer_at ? camion.odometer_at.slice(0, 10) : hoy,
    choferAsignado,
    unidad: "km",
    km: camion.odometer_km ?? 0,
    // El de este camión si la oficina lo puso en Camiones; si no, el de su tipo de vehículo.
    cadaService: disposicion.intervaloServiceKm == null ? null : (camion.intervalo_service_km ?? disposicion.intervaloServiceKm),
    kmPorDia: 0,
    cubiertas: [],
    services: [],
    componentes: componentesSinHistoria(tipo),
  };
}

const sinSeparadores = (s: string) => s.replace(/[\s-]/g, "").toLowerCase();

/** El vehículo de una patente tal como va en la dirección ("GTP-4325") o escrita a mano. */
export const buscarVehiculo = (flota: readonly Vehiculo[], patente: string | undefined): Vehiculo | undefined =>
  flota.find((v) => sinSeparadores(v.patente) === sinSeparadores(patente ?? ""));
