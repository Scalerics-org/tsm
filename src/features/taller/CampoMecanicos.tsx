import { useServices } from "./services-api";

export const mismoNombre = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Los mecánicos que hicieron un trabajo: se elige de la lista o se escribe el nombre y se toca Agregar (pueden ser varios). Lo usan
 * «Nuevo service» y «Nueva reparación»: lo escrito y todavía sin agregar (`mecanico`) también cuenta al guardar.
 */
export function CampoMecanicos({
  mecanico,
  mecanicos,
  onCambio,
  sumar,
  onSumar,
}: {
  mecanico: string;
  mecanicos: string[];
  onCambio: (p: { mecanico?: string; mecanicos?: string[] }) => void;
  sumar: boolean;
  onSumar: (on: boolean) => void;
}) {
  const { mecanicos: lista } = useServices();
  const nombresNuevos = [...mecanicos, mecanico.trim()].filter((n) => n && !lista.some((m) => mismoNombre(m.nombre, n)));
  const agregar = () => {
    const nombre = mecanico.trim();
    if (!nombre) return;
    onCambio({ mecanicos: mecanicos.some((m) => mismoNombre(m, nombre)) ? mecanicos : [...mecanicos, nombre], mecanico: "" });
  };
  return (
    <div data-mecanicos>
      <label className="block">
        <span className="label">Mecánicos</span>
        <div className="flex gap-2">
          <input
            list="mecanicos"
            className="input min-h-[44px] flex-1"
            value={mecanico}
            onChange={(e) => onCambio({ mecanico: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                agregar();
              }
            }}
          />
          <button type="button" data-agregar-mecanico onClick={agregar} disabled={!mecanico.trim()} className="btn btn-secondary min-h-[44px]">
            Agregar
          </button>
        </div>
        <datalist id="mecanicos">
          {lista
            .filter((m) => m.activo === 1)
            .map((m) => (
              <option key={m.id} value={m.nombre} />
            ))}
        </datalist>
      </label>
      {mecanicos.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2" aria-label="Mecánicos del service">
          {mecanicos.map((n) => (
            <li key={n} data-mecanico-elegido className="flex items-center gap-1 border border-ink/20 bg-white py-1 pl-3 pr-1 text-sm">
              {n}
              <button
                type="button"
                aria-label={`Quitar a ${n}`}
                onClick={() => onCambio({ mecanicos: mecanicos.filter((x) => x !== n) })}
                className="grid h-8 w-8 place-items-center text-ink/55 hover:text-ink"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <span className="mt-1 block text-xs text-ink/55">Opcional. Elegí de la lista o escribí el nombre, y tocá Agregar: pueden ser varios.</span>
      {nombresNuevos.length > 0 && (
        <label className="mt-1 flex min-h-[44px] items-center gap-2 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={sumar} onChange={(e) => onSumar(e.target.checked)} />
          Sumar {nombresNuevos.length === 1 ? `a «${nombresNuevos[0]}»` : "los nombres nuevos"} a la lista de mecánicos
        </label>
      )}
    </div>
  );
}
