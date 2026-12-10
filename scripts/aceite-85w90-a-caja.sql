-- NO es una migración: corrige datos de producción, se corre UNA vez a mano DESPUÉS de la migración 0070.
--   npx wrangler d1 execute logistica_db --remote --file scripts/aceite-85w90-a-caja.sql
--
-- Raúl: el ANCAP 85W90 es el aceite de CAJA; el ANCAP 85W140 (el que ya usan los camiones) es el de diferencial. La 0070 deja todo lo
-- que era «caja_diferencial» como diferencial; acá se pasa a caja SOLO el 85W90 (y sus asignaciones a camiones, si tuviera).
-- Idempotente: si ya es de caja no encuentra nada que cambiar. No toca ningún otro insumo.
UPDATE camion_insumos
   SET tipo = 'aceite_caja'
 WHERE tipo = 'aceite_diferencial'
   AND insumo_id IN (SELECT id FROM insumos WHERE clase = 'aceite' AND marca = 'ANCAP' AND modelo = '85W90' AND tipo = 'aceite_diferencial');

UPDATE insumos
   SET tipo = 'aceite_caja'
 WHERE clase = 'aceite' AND marca = 'ANCAP' AND modelo = '85W90' AND tipo = 'aceite_diferencial';
