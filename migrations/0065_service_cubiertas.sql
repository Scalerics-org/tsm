-- 0065 · El service de cubiertas desde el dibujo (SCAL-75). Aditiva: sólo columnas nuevas, sin tocar lo que ya hay.
--
-- Cuando un service mueve cubiertas (rotar, cambiar del stock, agregar una nueva, sacar, dar de baja, balancear), cada movimiento
-- queda en el recorrido de la cubierta como hasta ahora y, además, ligado al service. Un tramo se abre en un service y se cierra
-- en otro, por eso son dos columnas. Son enteros sueltos (sin clave foránea): el service se puede consultar aunque se borre otra cosa,
-- y un service que movió cubiertas no se puede borrar (la app lo impide).
ALTER TABLE cubierta_tramos ADD COLUMN service_abre_id INTEGER;
ALTER TABLE cubierta_tramos ADD COLUMN service_cierra_id INTEGER;
ALTER TABLE cubierta_balanceos ADD COLUMN service_id INTEGER;

CREATE INDEX idx_cubierta_tramos_service_abre ON cubierta_tramos (service_abre_id) WHERE service_abre_id IS NOT NULL;
CREATE INDEX idx_cubierta_tramos_service_cierra ON cubierta_tramos (service_cierra_id) WHERE service_cierra_id IS NOT NULL;
CREATE INDEX idx_cubierta_balanceos_service ON cubierta_balanceos (service_id) WHERE service_id IS NOT NULL;
