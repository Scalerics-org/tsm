-- NO es una migración: corrige datos de producción (SCAL-314). Se corre UNA vez a mano DESPUÉS de las migraciones (incluida la 0074)
-- y DESPUÉS de subir el código nuevo. Primero en prueba, después en producción:
--   npx wrangler d1 execute logistica_db --remote --file scripts/filtros-aire-exterior-interior.sql
-- (en prueba, con la base de prueba). Idempotente: se puede correr dos veces; la segunda no encuentra nada que cambiar.
--
-- ═══════════════ VALORES QUE PASÓ RAÚL (18/12) ═══════════════
-- Si algo cambia, se cambia SOLO acá (y en los dos IN de la parte 1: están marcados con «◄ VALORES»).
--   Filtro de aire EXTERIOR (el grande): ids 14 (MANN FILTER C17308), 23 (DOWNALSON P953210 EX ALTO) y 30 (DOWNALSON P953211).
--   Filtro de aire INTERIOR (el chico):  id 17 (DOWNALSON P636521), que va junto con el P953210 de la GTP 4238.
--   Caja / diferencial: el W9023/1 es el mismo filtro (id 9 = el de caja, id 10 = el de diferencial). Raúl contó 14 en total:
--   TOTAL_CONTADO_W9023 = 14 (más abajo, en la parte 3).
-- ═════════════════════════════════════════════════════════════

-- 1. Cada modelo de aire que era «aire_motor» pasa a exterior o a interior. Sólo toca los que siguen siendo `aire_motor`.
UPDATE insumos
   SET tipo = 'aire_exterior'
 WHERE clase = 'filtro' AND tipo = 'aire_motor'
   AND id IN (14, 23, 30);                      -- ◄ VALORES: exteriores

UPDATE insumos
   SET tipo = 'aire_interior'
 WHERE clase = 'filtro' AND tipo = 'aire_motor'
   AND id IN (17);                              -- ◄ VALORES: interiores

-- 2. Las asignaciones de los camiones siguen a su modelo: lo que estaba como `aire_motor` pasa al tipo nuevo de ese modelo.
UPDATE camion_insumos
   SET tipo = (SELECT i.tipo FROM insumos i WHERE i.id = camion_insumos.insumo_id)
 WHERE tipo = 'aire_motor'
   AND insumo_id IN (SELECT id FROM insumos WHERE tipo IN ('aire_exterior', 'aire_interior'));

-- 2b. La GTP 4238 perdió el P636521 (interior) al asignarle el P953210 (exterior): se lo vuelve a asignar como interior.
--     OR IGNORE: si ya tiene un interior (elegido a mano después), no se lo pisa.
INSERT OR IGNORE INTO camion_insumos (truck_id, tipo, insumo_id)
SELECT t.id, 'aire_interior', 17
  FROM trucks t
 WHERE t.plate = 'GTP 4238'
   AND EXISTS (SELECT 1 FROM insumos WHERE id = 17 AND tipo = 'aire_interior');

-- 3. Unir el W9023/1 de diferencial (id 10) dentro del de caja (id 9). Sólo si los dos son lo que dicen ser y el 10 sigue activo
--    (al terminar se da de baja el 10: por eso la segunda corrida no hace nada).
--    El 9 queda como de caja que TAMBIÉN sirve para diferencial; todo lo del 10 pasa al 9.

-- 3a. Los movimientos, las asignaciones y los ítems de services del 10 pasan al 9.
UPDATE insumo_movimientos SET insumo_id = 9
 WHERE insumo_id = 10
   AND EXISTS (SELECT 1 FROM insumos a, insumos b WHERE a.id = 9 AND a.tipo = 'caja' AND a.modelo LIKE 'W9023%' AND b.id = 10 AND b.tipo = 'diferencial' AND b.modelo LIKE 'W9023%' AND b.activo = 1);

UPDATE taller_service_items SET insumo_id = 9
 WHERE insumo_id = 10
   AND EXISTS (SELECT 1 FROM insumos a, insumos b WHERE a.id = 9 AND a.tipo = 'caja' AND a.modelo LIKE 'W9023%' AND b.id = 10 AND b.tipo = 'diferencial' AND b.modelo LIKE 'W9023%' AND b.activo = 1);

-- (el tipo de la asignación sigue siendo 'diferencial': ahora apunta al modelo 9, que también sirve para diferencial)
UPDATE camion_insumos SET insumo_id = 9
 WHERE insumo_id = 10
   AND EXISTS (SELECT 1 FROM insumos a, insumos b WHERE a.id = 9 AND a.tipo = 'caja' AND a.modelo LIKE 'W9023%' AND b.id = 10 AND b.tipo = 'diferencial' AND b.modelo LIKE 'W9023%' AND b.activo = 1);

-- 3b. El 9 también sirve para diferencial.
INSERT OR IGNORE INTO insumo_tipos_extra (insumo_id, tipo)
SELECT 9, 'diferencial'
 WHERE EXISTS (SELECT 1 FROM insumos a, insumos b WHERE a.id = 9 AND a.tipo = 'caja' AND a.modelo LIKE 'W9023%' AND b.id = 10 AND b.tipo = 'diferencial' AND b.modelo LIKE 'W9023%' AND b.activo = 1);

-- 3c. El ajuste: Raúl contó 14 en total (18/12), así que se deja el stock en 14. Con los datos del 18/12 (18 + 14 = 32) es un ajuste
--     de −18. Se calcula contra lo que haya al correrlo, así que sigue dando 14 aunque se haya movido el stock desde entonces.
--     TOTAL_CONTADO_W9023 = 14   ◄ VALORES
INSERT INTO insumo_movimientos (insumo_id, fecha, cantidad, obs, service_id, truck_id, created_by, precio_usd)
SELECT 9, date('now'), ROUND(14 - COALESCE((SELECT SUM(cantidad) FROM insumo_movimientos WHERE insumo_id = 9), 0), 2),
       'unificación: Raúl contó 14 en total (18/12)', NULL, NULL, NULL, NULL
 WHERE EXISTS (SELECT 1 FROM insumos a, insumos b WHERE a.id = 9 AND a.tipo = 'caja' AND a.modelo LIKE 'W9023%' AND b.id = 10 AND b.tipo = 'diferencial' AND b.modelo LIKE 'W9023%' AND b.activo = 1)
   AND NOT EXISTS (SELECT 1 FROM insumo_movimientos WHERE insumo_id = 9 AND obs = 'unificación: Raúl contó 14 en total (18/12)')
   AND ROUND(14 - COALESCE((SELECT SUM(cantidad) FROM insumo_movimientos WHERE insumo_id = 9), 0), 2) <> 0;

-- 3d. Última: el 10 se da de baja (no se borra: queda para mirar la historia).
UPDATE insumos SET activo = 0
 WHERE id = 10 AND tipo = 'diferencial' AND modelo LIKE 'W9023%' AND activo = 1
   AND EXISTS (SELECT 1 FROM insumos WHERE id = 9 AND tipo = 'caja' AND modelo LIKE 'W9023%');
