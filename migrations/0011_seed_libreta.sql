-- SE MUDÓ A scripts/seed-local.sql (auditoría 16/12, hallazgo 5).
-- Era: Precarga de la libreta con las entidades del Excel del cliente.
-- Esta migración BORRABA tablas con datos (DELETE FROM ...). Si d1_migrations perdía filas, un
-- migrations apply habría borrado producción. Ya figura aplicada en producción y en prueba, así que
-- no se vuelve a correr; el contenido original está en el historial de git. Se deja con el mismo nombre
-- para no tocar d1_migrations. Los datos de ejemplo van en scripts/seed-local.sql (sólo local).
SELECT 1;
