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

export interface ServiceDb {
  id: number;
  truck_id: number;
  fecha: string;
  km: number;
  /** Los códigos separados por coma; vacío = un arreglo suelto. */
  tipos: string;
  mecanico_id: number | null;
  mecanico_texto: string | null;
  /** El nombre del mecánico, de la lista o escrito a mano (lo que se muestra). */
  mecanico: string;
  driver_id: number | null;
  chofer_texto: string | null;
  chofer: string;
  obs: string;
  es_carga_inicial: number;
  version: number;
  created_at: string;
  items: ItemDeServiceDb[];
}
