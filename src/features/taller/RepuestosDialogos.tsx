import { useState } from "react";
import { mensajeDe } from "../../lib/api";
import { hoyEnUruguay } from "@shared/vencimientos";
import { MAX_NOMBRE, MAX_OBS } from "@shared/taller/repuestos";
import { Dialogo } from "./Dialogo";
import { Campo, Errores } from "./CamposDeStock";
import { editarRepuesto, moverRepuesto, type DatosDeRepuestos, type RepuestoDeLaBase } from "./repuestos-api";

/** Los diálogos de los repuestos: que entre o salga una cantidad (la salida dice para qué vehículo) y corregir el nombre o la observación. */

export function MoverRepuesto({ datos, repuesto, tipo, onCerrar }: { datos: DatosDeRepuestos; repuesto: RepuestoDeLaBase; tipo: "entra" | "sale"; onCerrar: () => void }) {
  const [cantidad, setCantidad] = useState("1");
  const [fecha, setFecha] = useState(hoyEnUruguay());
  const [truck, setTruck] = useState("");
  const [obs, setObs] = useState("");
  const [errores, setErrores] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);
  const sale = tipo === "sale";

  async function guardar() {
    const n = Number(cantidad);
    if (!Number.isInteger(n) || n < 1) return setErrores(["La cantidad tiene que ser un número entero, de 1 para arriba."]);
    if (sale && n > repuesto.existencia) return setErrores([`Sólo quedan ${repuesto.existencia}.`]);
    setEnviando(true);
    try {
      await moverRepuesto({ repuesto_id: repuesto.id, tipo, cantidad: n, fecha, truck_id: sale && truck ? Number(truck) : undefined, obs: obs.trim() || undefined });
      onCerrar();
    } catch (e) {
      setErrores([mensajeDe(e, "No se pudo guardar el movimiento.")]);
      setEnviando(false);
    }
  }

  return (
    <Dialogo titulo={`${sale ? "Sale" : "Entra"} · ${repuesto.nombre} (${repuesto.condicion})`} onCerrar={onCerrar}>
      <div className="space-y-4">
        <p className="text-sm text-ink/65">Hay {repuesto.existencia}.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo titulo="Cantidad">
            <input data-cantidad-repuesto inputMode="numeric" className="input min-h-[44px] tabular-nums" value={cantidad} onChange={(e) => setCantidad(e.target.value.replace(/\D/g, ""))} />
          </Campo>
          <Campo titulo="Fecha">
            <input type="date" data-fecha-repuesto className="input min-h-[44px]" value={fecha} max={hoyEnUruguay()} onChange={(e) => setFecha(e.target.value)} />
          </Campo>
          {sale && (
            <Campo titulo="¿Para qué vehículo? (opcional)">
              <select data-matricula-repuesto className="input min-h-[44px]" value={truck} onChange={(e) => setTruck(e.target.value)}>
                <option value="">— ninguno —</option>
                {datos.vehiculos.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate}
                  </option>
                ))}
              </select>
            </Campo>
          )}
          <Campo titulo={sale ? "Observación (opcional, por ejemplo «para el taller»)" : "Observación (opcional)"}>
            <input data-obs-movimiento className="input min-h-[44px]" value={obs} maxLength={MAX_OBS} onChange={(e) => setObs(e.target.value)} />
          </Campo>
        </div>
        <Errores errores={errores} />
        <div className="flex flex-wrap gap-2">
          <button type="button" data-guardar-movimiento disabled={enviando} onClick={() => void guardar()} className="btn btn-primary min-h-[44px]">
            {sale ? "Registrar la salida" : "Registrar la entrada"}
          </button>
          <button type="button" onClick={onCerrar} className="btn btn-secondary min-h-[44px]">
            Cancelar
          </button>
        </div>
      </div>
    </Dialogo>
  );
}

export function EditarRepuesto({ repuesto, onCerrar }: { repuesto: RepuestoDeLaBase; onCerrar: () => void }) {
  const [nombre, setNombre] = useState(repuesto.nombre);
  const [obs, setObs] = useState(repuesto.obs);
  const [errores, setErrores] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);

  async function guardar() {
    if (!nombre.trim()) return setErrores(["Falta el nombre."]);
    setEnviando(true);
    try {
      await editarRepuesto({ id: repuesto.id, nombre: nombre.trim(), obs: obs.trim() });
      onCerrar();
    } catch (e) {
      setErrores([mensajeDe(e, "No se pudo guardar.")]);
      setEnviando(false);
    }
  }

  return (
    <Dialogo titulo={`Corregir · ${repuesto.nombre}`} onCerrar={onCerrar}>
      <div className="space-y-4">
        <Campo titulo="Nombre">
          <input data-editar-nombre className="input min-h-[44px]" value={nombre} maxLength={MAX_NOMBRE} onChange={(e) => setNombre(e.target.value)} />
        </Campo>
        <Campo titulo="Observación">
          <input data-editar-obs className="input min-h-[44px]" value={obs} maxLength={MAX_OBS} onChange={(e) => setObs(e.target.value)} />
        </Campo>
        <Errores errores={errores} />
        <div className="flex flex-wrap gap-2">
          <button type="button" data-guardar-edicion disabled={enviando} onClick={() => void guardar()} className="btn btn-primary min-h-[44px]">
            Guardar
          </button>
          <button type="button" onClick={onCerrar} className="btn btn-secondary min-h-[44px]">
            Cancelar
          </button>
        </div>
      </div>
    </Dialogo>
  );
}
