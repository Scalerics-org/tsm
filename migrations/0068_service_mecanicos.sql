-- 0068 · Varios mecánicos por service (pedido de Raúl, 5/12: "todo por Miguel y Chelo"). Aditiva: una tabla nueva.
--
-- Cada fila es un mecánico del service: de la lista (`mecanico_id`) o escrito a mano (`texto`), en el orden en que se cargó.
-- Las columnas viejas `taller_services.mecanico_id` / `mecanico_texto` NO se tocan: guardan el PRIMERO de la lista, así lo que ya
-- está cargado con un solo mecánico sigue igual y se lee como una lista de uno (los services anteriores a esta migración no tienen
-- filas acá). Sin clave foránea a users; `mecanico_id` apunta a la lista de mecánicos de la 0064.
CREATE TABLE IF NOT EXISTS taller_service_mecanicos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id  INTEGER NOT NULL REFERENCES taller_services(id) ON DELETE CASCADE,
  orden       INTEGER NOT NULL,
  mecanico_id INTEGER REFERENCES mecanicos(id),
  texto       TEXT,
  CHECK ((mecanico_id IS NOT NULL) <> (texto IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_taller_service_mecanicos_service ON taller_service_mecanicos (service_id, orden);
