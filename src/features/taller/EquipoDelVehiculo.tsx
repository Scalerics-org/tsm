import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { usePuedeCargarTaller } from "../../lib/auth";
import { mensajeDe } from "../../lib/api";
import { fmtDate } from "../../lib/format";
import { hoyEnUruguay } from "@shared/vencimientos";
import type { Vehiculo } from "@shared/taller/tipos";
import { Dialogo } from "./Dialogo";
import { Campo, Errores } from "./CamposDeStock";
import { enLaDireccion } from "./datos";
import { useFlota, useFlotaSiHay } from "./FlotaReal";
import { desengancharRemolque, engancharRemolque, engancheDelRemolque, engancheDelTractor, odometroConocido, useEquipos, type OdometroConocido } from "./equipos-api";

/**
 * Equipos (pedido de Raúl del 5/12): qué tractor lleva a qué remolque. Los semirremolques y acoplados no tienen tacógrafo propio:
 * los km de sus cubiertas salen del tacógrafo del tractor. Esta tarjeta va arriba de las cubiertas, y el diálogo cambia el equipo.
 */

export const esRemolque = (v: Pick<Vehiculo, "tipo">) => v.tipo === "semirremolque" || v.tipo === "acoplado";

/**
 * Lo que hay que saber para cargar un km en un vehículo: en un remolque se escribe el km del tacógrafo de SU TRACTOR (la etiqueta lo
 * dice) y, sin tractor enganchado, no hay de dónde sacarlo.
 */
export function useKmDeCarga(v: Vehiculo): { titulo: string; sugerido: number; sugeridoInicial: string; sugeridoTexto: string; sinTractor: boolean } {
  const equipos = useEquipos();
  const { flota } = useFlota();
  // `sugeridoInicial` es lo que se pone en el campo (vacío si no hay dato) y `sugeridoTexto` lo que se lee en pantalla.
  const de = (titulo: string, x: Vehiculo) => ({
    titulo,
    sugerido: x.km,
    sugeridoInicial: x.kmSinDato ? "" : String(x.km),
    sugeridoTexto: x.kmSinDato ? "Sin dato" : x.km.toLocaleString("es-UY"),
    sinTractor: false,
  });
  if (!esRemolque(v) || v.id == null) return de(`Km de ${v.patente}`, v);
  const e = engancheDelRemolque(equipos, v.id);
  const tractor = e ? flota.find((x) => x.id === e.tractor_id) : undefined;
  if (!e || !tractor) return { titulo: `Km del tractor de ${v.patente}`, sugerido: 0, sugeridoInicial: "", sugeridoTexto: "Sin dato", sinTractor: true };
  return de(`Km de ${tractor.patente}`, tractor);
}

/** El aviso de que el remolque no tiene tractor: sin él no se pueden cargar km. */
export function SinTractor({ vehiculo }: { vehiculo: Vehiculo }) {
  const { sinTractor } = useKmDeCarga(vehiculo);
  if (!sinTractor) return null;
  return (
    <p role="alert" data-sin-tractor className="border-l-4 border-l-st-amberDot bg-st-amberBg px-3 py-2 text-sm text-st-amberTx">
      {vehiculo.patente} no tiene tractor enganchado: los km salen del tacógrafo del tractor, así que primero hay que enganchar el equipo (en la solapa Cubiertas, tarjeta «Equipo»).
    </p>
  );
}

export function EquipoDelVehiculo({ vehiculo }: { vehiculo: Vehiculo }) {
  const equipos = useEquipos();
  const contexto = useFlotaSiHay();
  const puede = usePuedeCargarTaller();
  const [abierto, setAbierto] = useState(false);
  if (!contexto || vehiculo.id == null || vehiculo.tipo === "montacargas") return null;
  const { flota } = contexto;
  const remolque = esRemolque(vehiculo);
  const e = remolque ? engancheDelRemolque(equipos, vehiculo.id) : engancheDelTractor(equipos, vehiculo.id);
  const otroId = e ? (remolque ? e.tractor_id : e.remolque_id) : null;
  const otro = otroId != null ? flota.find((x) => x.id === otroId) : undefined;

  return (
    <section data-equipo aria-label="Equipo" className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div>
        <span className="kicker block">Equipo</span>
        {otro && e ? (
          <p className="text-sm">
            {remolque ? "Lo lleva" : "Lleva"}{" "}
            <Link to={`/panel/taller/${enLaDireccion(otro.patente)}`} className="font-cond text-lg font-semibold underline">
              {otro.patente}
            </Link>{" "}
            <span className="text-ink/55">desde el {fmtDate(e.desde)}</span>
          </p>
        ) : (
          <p className="text-sm text-ink/60">{remolque ? "Sin tractor enganchado: no se pueden cargar km en sus cubiertas." : "No lleva ningún remolque."}</p>
        )}
        {remolque && <p className="text-xs text-ink/50">Los km de sus cubiertas son los del tacógrafo del tractor que lo lleva.</p>}
      </div>
      {puede && (
        <button type="button" data-cambiar-equipo onClick={() => setAbierto(true)} className="btn btn-secondary min-h-[44px]">
          {e ? "Cambiar" : remolque ? "Enganchar un tractor" : "Enganchar un remolque"}
        </button>
      )}
      {abierto && <CambiarEquipo vehiculo={vehiculo} onCerrar={() => setAbierto(false)} />}
    </section>
  );
}

const SIN_TRACTOR = "ninguno";

/** Cambia el equipo de un remolque: el tractor nuevo (o ninguno), la fecha, y el km del tacógrafo de cada tractor ese día. */
function CambiarEquipo({ vehiculo, onCerrar }: { vehiculo: Vehiculo; onCerrar: () => void }) {
  const equipos = useEquipos();
  const { flota } = useFlota();
  const esDelRemolque = esRemolque(vehiculo);
  const remolques = flota.filter((v) => esRemolque(v) && v.id != null);
  const tractores = flota.filter((v) => !esRemolque(v) && v.tipo !== "montacargas" && v.id != null);

  const [remolqueId, setRemolqueId] = useState<number>(esDelRemolque ? (vehiculo.id as number) : (remolques[0]?.id as number));
  // Al cambiar el equipo de un remolque se ofrece primero otro tractor que el que ya lleva.
  const tractorDeHoy = esDelRemolque && vehiculo.id != null ? engancheDelRemolque(equipos, vehiculo.id)?.tractor_id : undefined;
  const [tractorId, setTractorId] = useState<string>(esDelRemolque ? String((tractores.find((t) => t.id !== tractorDeHoy) ?? tractores[0])?.id ?? SIN_TRACTOR) : String(vehiculo.id));
  const [fecha, setFecha] = useState(hoyEnUruguay());
  const [kmViejo, setKmViejo] = useState("");
  const [kmNuevo, setKmNuevo] = useState("");
  const [fuenteViejo, setFuenteViejo] = useState<OdometroConocido | null>(null);
  const [fuenteNuevo, setFuenteNuevo] = useState<OdometroConocido | null>(null);
  const [errores, setErrores] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);

  const actual = engancheDelRemolque(equipos, remolqueId);
  const nuevoId = tractorId === SIN_TRACTOR ? null : Number(tractorId);
  const tractorActual = actual ? flota.find((x) => x.id === actual.tractor_id) : undefined;
  const tractorNuevo = nuevoId != null ? flota.find((x) => x.id === nuevoId) : undefined;

  // El tacógrafo conocido de cada tractor ese día llega precargado: Raúl sólo lo confirma o lo corrige.
  const precargar = (id: number | null | undefined, poner: (km: string) => void, fuente: (o: OdometroConocido | null) => void) => {
    if (id == null) {
      poner("");
      fuente(null);
      return undefined;
    }
    let vigente = true;
    odometroConocido(id, fecha)
      .then((o) => vigente && (fuente(o), poner(o ? String(o.km) : "")))
      .catch(() => vigente && (fuente(null), poner("")));
    return () => {
      vigente = false;
    };
  };
  useEffect(() => precargar(actual?.tractor_id, setKmViejo, setFuenteViejo), [actual?.tractor_id, fecha]);
  useEffect(() => precargar(nuevoId, setKmNuevo, setFuenteNuevo), [nuevoId, fecha]);

  const guardar = async () => {
    const mal: string[] = [];
    const viejo = Number(kmViejo.replace(",", "."));
    const nuevo = Number(kmNuevo.replace(",", "."));
    if (actual && (kmViejo.trim() === "" || !Number.isFinite(viejo) || viejo < 0)) mal.push(`Falta el km de ${tractorActual?.patente ?? "el tractor que se suelta"} ese día.`);
    if (nuevoId != null && (kmNuevo.trim() === "" || !Number.isFinite(nuevo) || nuevo < 0)) mal.push(`Falta el km de ${tractorNuevo?.patente ?? "el tractor nuevo"} ese día.`);
    if (!actual && nuevoId == null) mal.push("Elegí con qué tractor se engancha.");
    setErrores(mal);
    if (mal.length > 0) return;
    setEnviando(true);
    try {
      const abiertoDelTractor = nuevoId != null ? (engancheDelTractor(equipos, nuevoId)?.id ?? null) : null;
      const pedido = {
        remolque_id: remolqueId,
        fecha,
        km_tractor_viejo: actual ? viejo : undefined,
        visto: { abierto_del_remolque: actual?.id ?? null, abierto_del_tractor: abiertoDelTractor },
      };
      const avisos = nuevoId == null ? await desengancharRemolque(pedido) : await engancharRemolque({ ...pedido, tractor_id: nuevoId, km_tractor_nuevo: nuevo });
      if (avisos.length > 0) window.alert(avisos.join("\n"));
      onCerrar();
    } catch (e) {
      setErrores([mensajeDe(e, "No se pudo guardar el equipo.")]);
    } finally {
      setEnviando(false);
    }
  };

  const nota = (o: OdometroConocido | null) =>
    o ? `Último dato del sistema: ${o.km.toLocaleString("es-UY")} (${o.fuente === "hoy" ? "odómetro de hoy" : o.fuente === "surtida" ? "surtida" : "lectura"} del ${fmtDate(o.fecha)}). Confirmalo o corregilo.` : "No hay ningún dato de este tractor: escribí el km del tacógrafo.";

  return (
    <Dialogo titulo={actual ? "Cambiar el equipo" : "Enganchar"} onCerrar={onCerrar}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {esDelRemolque ? (
            <Campo titulo="Remolque">
              <p className="input flex min-h-[44px] items-center font-semibold">{vehiculo.patente}</p>
            </Campo>
          ) : (
            <Campo titulo="Remolque">
              <select className="input min-h-[44px]" value={remolqueId} onChange={(e) => setRemolqueId(Number(e.target.value))}>
                {remolques.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.patente}
                  </option>
                ))}
              </select>
            </Campo>
          )}
          <Campo titulo="Tractor">
            {esDelRemolque ? (
              <select className="input min-h-[44px]" value={tractorId} onChange={(e) => setTractorId(e.target.value)}>
                {tractores.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.patente}
                  </option>
                ))}
                {actual && <option value={SIN_TRACTOR}>Ninguno (soltarlo)</option>}
              </select>
            ) : (
              <p className="input flex min-h-[44px] items-center font-semibold">{vehiculo.patente}</p>
            )}
          </Campo>
          <Campo titulo="Desde el día">
            <input type="date" className="input min-h-[44px]" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </Campo>
        </div>

        {actual && (
          <Campo titulo={`Km de ${tractorActual?.patente ?? "el tractor que se suelta"} ese día`}>
            <input inputMode="decimal" data-km-viejo className="input min-h-[44px] tabular-nums" value={kmViejo} onChange={(e) => setKmViejo(e.target.value.replace(/[^\d.,]/g, ""))} />
            <span className="mt-1 block text-xs text-ink/55">{nota(fuenteViejo)}</span>
          </Campo>
        )}
        {nuevoId != null && (
          <Campo titulo={`Km de ${tractorNuevo?.patente ?? "el tractor nuevo"} ese día`}>
            <input inputMode="decimal" data-km-nuevo className="input min-h-[44px] tabular-nums" value={kmNuevo} onChange={(e) => setKmNuevo(e.target.value.replace(/[^\d.,]/g, ""))} />
            <span className="mt-1 block text-xs text-ink/55">{nota(fuenteNuevo)}</span>
          </Campo>
        )}
        <p className="text-xs text-ink/55">Las cubiertas del remolque siguen sumando km sin cortarse: desde esta fecha cuentan los km del tractor nuevo.</p>

        <Errores errores={errores} />
        <div className="flex flex-wrap gap-2">
          <button type="button" data-guardar-equipo onClick={() => void guardar()} disabled={enviando} className="btn btn-primary min-h-[48px]">
            {enviando ? "Guardando…" : nuevoId == null ? "Soltar el remolque" : "Guardar equipo"}
          </button>
          <button type="button" onClick={onCerrar} className="btn btn-secondary min-h-[48px]">
            Cancelar
          </button>
        </div>
      </div>
    </Dialogo>
  );
}
