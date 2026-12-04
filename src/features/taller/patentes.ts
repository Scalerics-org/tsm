/** Para buscar patentes: «4325», «GTP 4325» y «gtp-4325» son lo mismo (sin mayúsculas, espacios ni guiones). */
export const comparable = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, "");
