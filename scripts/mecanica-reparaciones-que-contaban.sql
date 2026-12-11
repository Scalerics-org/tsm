-- SOLO LECTURA (un SELECT): qué camiones cambian de «próximo service» cuando las reparaciones sueltas (tipos = '') dejan de contar.
--   npx wrangler d1 execute logistica_db --remote --file scripts/mecanica-reparaciones-que-contaban.sql
--
-- Hasta ahora el «último service» de un vehículo era el de fecha más reciente que no fuera un control (CT): una reparación suelta
-- (tipos = '') también contaba, y movía el próximo service. Desde Mecánica cuenta sólo el mantenimiento (los que tienen tipos).
-- Esta consulta saca, por vehículo, el último service que contaba ANTES y el que cuenta AHORA; las filas con distinto km son las
-- que cambian (el próximo = ese km + el intervalo del vehículo).
WITH antes AS (
  SELECT truck_id, id, fecha, km,
         ROW_NUMBER() OVER (PARTITION BY truck_id ORDER BY fecha DESC, km DESC) AS n
    FROM taller_services
   WHERE ',' || tipos || ',' NOT LIKE '%,CT,%'
),
ahora AS (
  SELECT truck_id, id, fecha, km,
         ROW_NUMBER() OVER (PARTITION BY truck_id ORDER BY fecha DESC, km DESC) AS n
    FROM taller_services
   WHERE tipos <> '' AND ',' || tipos || ',' NOT LIKE '%,CT,%'
)
SELECT t.plate,
       a.fecha AS antes_fecha, a.km AS antes_km,
       h.fecha AS ahora_fecha, h.km AS ahora_km,
       COALESCE(h.km, 0) - a.km AS cambia_el_proximo_en_km
  FROM antes a
  JOIN trucks t ON t.id = a.truck_id
  LEFT JOIN ahora h ON h.truck_id = a.truck_id AND h.n = 1
 WHERE a.n = 1 AND (h.id IS NULL OR h.id <> a.id)
 ORDER BY t.plate;
