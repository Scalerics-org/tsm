import type { CostoDeService } from "./costo-de-service";

/** Un service como lo guarda y lo devuelve la base (migración 0064). */
export interface ItemDeServiceDb {
  id: number;
  seccion: string;
  sujeto: string;
  pieza: string;
  accion: string;
  posicion: number | null;
  medida: string | null;
  obs: string;
  insumo_id: number | null;
  cantidad: number | null;
  fuera_del_tipo: number;
}

/** Un mecánico de un service: el nombre es el de la lista o el escrito a mano. */
export interface MecanicoDeServiceDb {
  mecanico_id: number | null;
  texto: string | null;
  nombre: string;
}

export interface ServiceDb {
  id: number;
  truck_id: number;
  fecha: string;
  km: number;
  /** Los códigos separados por coma; vacío = un arreglo suelto. */
  tipos: string;
  mecanico_id: number | null;
  mecanico_texto: string | null;
  /** Lo que se muestra de quién lo hizo: un nombre, o «Miguel y Chelo» si fueron varios. */
  mecanico: string;
  /** Los mecánicos de a uno, en orden. Un service de antes de la 0068 trae uno (el de las columnas viejas) o ninguno. */
  mecanicos: MecanicoDeServiceDb[];
  driver_id: number | null;
  chofer_texto: string | null;
  chofer: string;
  obs: string;
  es_carga_inicial: number;
  version: number;
  created_at: string;
  items: ItemDeServiceDb[];
  /** Lo que costó (`costo-de-service.ts`). Va sólo a quien ve precios: al encargado se le saca en el servidor. */
  costo?: CostoDeService;
}

/** "Miguel", "Miguel y Chelo", "Miguel, Chelo y Ana": los nombres de los mecánicos como se leen. */
export const nombresDeMecanicos = (nombres: readonly string[]): string =>
  nombres.length <= 1 ? (nombres[0] ?? "") : `${nombres.slice(0, -1).join(", ")} y ${nombres[nombres.length - 1]}`;
