import { useState } from "react";
import { mensajeDe } from "../../lib/api";
import { usePuedeCargarTaller } from "../../lib/auth";
import { crearMecanico, editarMecanico, useServices } from "./services-api";

/** Los mecánicos del galpón: la lista de la que se elige al cargar un service. También se puede escribir un nombre a mano. */
export function MecanicosPage() {
  const { mecanicos, listo } = useServices();
  const puede = usePuedeCargarTaller();
  const [nombre, setNombre] = useState("");
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);

  async function agregar() {
    setGuardando(true);
    setError("");
    try {
      await crearMecanico(nombre.trim());
      setNombre("");
    } catch (e) {
      setError(mensajeDe(e, "No se pudo agregar."));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <div className="kicker">Taller</div>
        <h1 className="font-cond text-3xl">Mecánicos</h1>
        <p className="mt-1 max-w-prose text-sm text-ink/60">
          Los empleados del galpón. Al cargar un service se elige de esta lista; si no está, se escribe el nombre y se puede sumar a la lista ahí mismo.
        </p>
      </div>
      {puede && (
      <div className="panel flex flex-wrap items-end gap-3 p-4">
        <label className="block min-w-[220px] flex-1">
          <span className="label">Nombre</span>
          <input data-nombre-mecanico className="input min-h-[44px]" value={nombre} onChange={(e) => setNombre(e.target.value)} />
        </label>
        <button type="button" data-agregar-mecanico disabled={!nombre.trim() || guardando} onClick={() => void agregar()} className="btn btn-primary min-h-[44px]">
          Agregar
        </button>
        {error && <span role="alert" className="w-full text-sm text-st-redTx">{error}</span>}
      </div>
      )}
      {!listo ? (
        <p className="text-sm text-ink/60">Cargando…</p>
      ) : mecanicos.length === 0 ? (
        <p className="text-sm text-ink/60">Todavía no hay mecánicos cargados.</p>
      ) : (
        <ul className="panel divide-y divide-ink/10">
          {mecanicos.map((m) => (
            <li key={m.id} className={`flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 ${m.activo ? "" : "opacity-60"}`}>
              <span className="text-[15px] font-semibold">
                {m.nombre}
                {!m.activo && <span className="ml-2 text-xs font-normal text-ink/50">(de baja)</span>}
              </span>
              {puede && (
                <button type="button" onClick={() => void editarMecanico(m.id, { activo: !m.activo })} className="btn btn-secondary min-h-[44px]">
                  {m.activo ? "Dar de baja" : "Reactivar"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
