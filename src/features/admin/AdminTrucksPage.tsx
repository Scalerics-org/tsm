import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ROLES } from "@shared/domain";
import { useAuth, useSoloMirar } from "../../lib/auth";
import { TRUCK_STATUS, TRUCK_STATUS_LABEL, compararPlantillas, fmtConsumo, type Truck, type TripTemplate } from "@shared/domain";
import {
  CLASES_DE_VEHICULO,
  CLASE_VEHICULO,
  ETIQUETA_CLASE,
  ETIQUETA_PESTANA_CLASE,
  claseDe,
  deLaClase,
  esClaseDeVehiculo,
  type ClaseVehiculo,
} from "@shared/clase-vehiculo";
import { ApiError, api, mensajeDe } from "../../lib/api";
import { Button, Card, ErrorDeCarga, ErrorText, Field, Spinner } from "../../components/ui";
import { FechaInput } from "../../components/FechaInput";
import { MarcaVencimientos } from "../../components/MarcaVencimientos";
import { DOCUMENTOS_DEL_CAMION, estadoDeVencimiento, hoyEnUruguay } from "@shared/vencimientos";
import { fmtDate } from "../../lib/format";
import { TIPOS_DE_VEHICULO } from "@shared/taller/disposicion";
import { disposicionDesdeTexto } from "@shared/taller/flota-real";

const EMPTY: Omit<Truck, "id"> = {
  plate: "",
  brand: "",
  model: "",
  year: new Date().getFullYear(),
  type: "",
  capacity_kg: 0,
  odometer_km: 0,
  avg_km_litro: 0,
  status: TRUCK_STATUS.DISPONIBLE,
};

const STATUS_LABEL = TRUCK_STATUS_LABEL;

/** Lo que dice el botón de alta en cada pestaña. */
const NUEVO: Record<ClaseVehiculo, string> = {
  camion: "+ Nuevo camión",
  remolque: "+ Nuevo remolque",
  montacargas: "+ Nuevo montacargas",
};

const COLOR_DE_VENCIMIENTO = {
  vencido: "text-st-redTx",
  por_vencer: "text-st-amberTx",
  vigente: "text-ink/70",
  sin_fecha: "",
} as const;

/**
 * Los documentos con fecha de un remolque, uno por línea ("SOA 12/03/2027"), con el color de su
 * estado. Sin ninguna fecha cargada dice "—": no se sabe no es lo mismo que vencido.
 */
function DocumentosEnLinea({ vehiculo }: { vehiculo: Truck }) {
  const hoy = hoyEnUruguay();
  const conFecha = DOCUMENTOS_DEL_CAMION.filter((d) => vehiculo[d.campo]);
  if (!conFecha.length) return <span className="text-ink/40">—</span>;
  return (
    <ul className="space-y-0.5">
      {conFecha.map((d) => (
        <li key={d.campo} className={COLOR_DE_VENCIMIENTO[estadoDeVencimiento(vehiculo[d.campo], hoy)]}>
          {d.nombre} {fmtDate(vehiculo[d.campo] as string)}
        </li>
      ))}
    </ul>
  );
}

export function AdminTrucksPage() {
  // El lector mira la lista y entra a cada ficha: nada de crear, editar ni eliminar.
  const soloMirar = useSoloMirar();
  // El mecánico mira igual que el lector (con ficha), y además ve los documentos con su fecha en una columna.
  const conDocumentos = useAuth().user?.role === ROLES.MECANICO;
  const [trucks, setTrucks] = useState<Truck[] | null>(null);
  // La pestaña vive en la URL (?clase=remolque; sin nada son los camiones) para poder volver atrás
  // desde una ficha y compartir el enlace.
  const [params, setParams] = useSearchParams();
  const pedida = params.get("clase");
  const clase: ClaseVehiculo = esClaseDeVehiculo(pedida) ? pedida : CLASE_VEHICULO.CAMION;
  const [editing, setEditing] = useState<Truck | "new" | null>(null);
  const [falló, setFalló] = useState<string | null>(null);
  const [error, setError] = useState("");

  function load() {
    setFalló(null);
    api
      .get<Truck[]>("/trucks")
      .then(setTrucks)
      .catch((e) => setFalló(mensajeDe(e)));
  }
  useEffect(load, []);

  // Un camión con viajes o surtidas no se puede borrar y el servidor dice por qué. Sin el
  // `catch`, se apretaba Eliminar y no pasaba nada.
  async function remove(id: number) {
    if (!confirm(`¿Eliminar ${clase === CLASE_VEHICULO.CAMION ? "este camión" : "este vehículo"}?`)) return;
    setError("");
    try {
      await api.del(`/trucks/${id}`);
      load();
    } catch (e) {
      setError(mensajeDe(e, "No se pudo eliminar."));
    }
  }

  if (!trucks) {
    return falló ? (
      <ErrorDeCarga titulo="No se pudo cargar la lista de camiones." mensaje={falló} onReintentar={load} />
    ) : (
      <Spinner size={28} />
    );
  }

  const delaPestana = deLaClase(trucks, clase);
  const esCamionLaPestana = clase === CLASE_VEHICULO.CAMION;
  // Montacargas sólo aparece si hay alguno (o si se entró por el enlace): no se ofrece una pestaña vacía.
  const pestanas = CLASES_DE_VEHICULO.filter(
    (c) => c !== CLASE_VEHICULO.MONTACARGAS || c === clase || deLaClase(trucks, c).length > 0,
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-ink">Camiones</h1>
        {!soloMirar && <Button onClick={() => setEditing("new")}>{NUEVO[clase]}</Button>}
      </div>

      <div role="tablist" aria-label="Clase de vehículo" className="sin-barra flex overflow-x-auto border-b border-ink/15">
        {pestanas.map((c) => (
          <button
            key={c}
            role="tab"
            type="button"
            aria-selected={clase === c}
            onClick={() => {
              setEditing(null);
              setParams(c === CLASE_VEHICULO.CAMION ? {} : { clase: c });
            }}
            className={`min-h-[44px] flex-none border-b-[3px] px-4 font-cond text-[15px] font-semibold uppercase tracking-[0.08em] ${
              clase === c ? "border-brand text-ink" : "border-transparent text-ink/55 hover:text-ink"
            }`}
          >
            {ETIQUETA_PESTANA_CLASE[c]} ({deLaClase(trucks, c).length})
          </button>
        ))}
      </div>

      {falló && (
        <ErrorDeCarga titulo="No se pudo actualizar la lista: puede estar vieja." mensaje={falló} onReintentar={load} />
      )}
      <ErrorText>{error}</ErrorText>

      {editing && !soloMirar && (
        <TruckForm
          initial={editing === "new" ? { ...EMPTY, clase } : editing}
          id={editing === "new" ? null : editing.id}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}

      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="text-left text-ink/60">
            <tr className="border-b border-ink/15">
              <th className="px-4 py-3">Patente</th>
              <th className="px-4 py-3">Marca / Modelo</th>
              <th className="px-4 py-3">Tipo</th>
              {/* Lo que mide la ruta es de los camiones; un remolque muestra en cambio sus documentos. */}
              {esCamionLaPestana ? (
                <>
                  <th className="px-4 py-3 text-right">Odómetro</th>
                  <th className="px-4 py-3 text-right">km/L</th>
                  {conDocumentos && <th className="px-4 py-3">Documentos</th>}
                </>
              ) : (
                <th className="px-4 py-3">Documentos</th>
              )}
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {delaPestana.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-ink/50">
                  No hay {ETIQUETA_PESTANA_CLASE[clase].toLowerCase()} cargados.
                </td>
              </tr>
            )}
            {delaPestana.map((t) => (
              <tr key={t.id} className="border-b border-ink/10">
                {/* La patente entra a la ficha del camión: es lo que uno mira y lo que va a
                    tocar. Choferes enlazaba a su ficha desde el primer día y Camiones se
                    había quedado sin puerta, así que a las surtidas y al tacógrafo de un
                    camión sólo se llegaba desde el Resumen. */}
                <td className="px-4 py-3 font-medium">
                  <Link
                    to={`/panel/camion/${t.id}`}
                    className="text-ink hover:text-brand-700 hover:underline"
                  >
                    {t.plate}
                  </Link>
                  {!!t.camara_frio && <span className="ml-2 text-xs text-ink/50" title="Lleva cámara de frío">❄</span>}
                  {/* Vencido o por vencer: sólo aparece si hay algo que avisar. */}
                  <MarcaVencimientos className="ml-2" fechas={DOCUMENTOS_DEL_CAMION.map((d) => t[d.campo])} />
                </td>
                <td className="px-4 py-3 text-ink/70">
                  {[`${t.brand} ${t.model}`.trim(), t.year ? String(t.year) : ""].filter(Boolean).join(" · ")}
                </td>
                <td className="px-4 py-3 text-ink/70">{t.type}</td>
                {esCamionLaPestana ? (
                  <>
                    <td className="px-4 py-3 text-right text-ink/70">{t.odometer_km.toLocaleString("es-UY")} km</td>
                    <td className="px-4 py-3 text-right text-ink/70">{fmtConsumo(t.avg_km_litro)}</td>
                    {conDocumentos && (
                      <td className="px-4 py-3 text-xs">
                        <DocumentosEnLinea vehiculo={t} />
                      </td>
                    )}
                  </>
                ) : (
                  <td className="px-4 py-3 text-xs">
                    <DocumentosEnLinea vehiculo={t} />
                  </td>
                )}
                <td className="px-4 py-3 text-ink/70">{STATUS_LABEL[t.status]}</td>
                <td className="px-4 py-3 text-right">
                  {/* Y también en Acciones, igual que en Choferes: es donde se busca. */}
                  <Link to={`/panel/camion/${t.id}`} className="mr-3 text-brand-700 hover:underline">
                    Ver
                  </Link>
                  {!soloMirar && (
                    <>
                      <button className="mr-3 text-brand-700 hover:underline" onClick={() => setEditing(t)}>
                        Editar
                      </button>
                      <button className="text-st-redTx hover:underline" onClick={() => remove(t.id)}>
                        Eliminar
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function TruckForm({
  initial,
  id,
  onClose,
  onSaved,
}: {
  initial: Omit<Truck, "id">;
  id: number | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState(initial);
  // El tipo de vehículo del Taller (sus ejes y posiciones de cubierta). "" = todavía no se eligió: se deduce del texto del Tipo.
  const [tipoTaller, setTipoTaller] = useState(initial.disposicion_taller ?? "");
  // Cada cuántos km toca el service de este camión. Vacío = el de su tipo de vehículo (25.000 grandes, 15.000 chicos).
  const intervaloInicial = (initial as { intervalo_service_km?: number | null }).intervalo_service_km;
  const [intervalo, setIntervalo] = useState(intervaloInicial != null ? String(intervaloInicial) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Los viajes que ve este camión. Vacío = ve lo de siempre (todos los que no son de otro).
  const [plantillas, setPlantillas] = useState<TripTemplate[]>([]);
  const [lista, setLista] = useState<number[]>([]);
  const [soloEstos, setSoloEstos] = useState(false);
  const [listaFalló, setListaFalló] = useState("");
  useEffect(() => {
    api
      .get<TripTemplate[]>("/templates")
      .then(setPlantillas)
      .catch((e) => setListaFalló(mensajeDe(e, "No se pudieron cargar los viajes.")));
    if (id) {
      api
        .get<number[]>(`/trucks/${id}/plantillas`)
        .then((ids) => {
          setLista(ids);
          setSoloEstos(ids.length > 0);
        })
        .catch((e) => setListaFalló(mensajeDe(e, "No se pudo cargar la lista de viajes del camión.")));
    }
  }, [id]);
  const alternar = (tid: number) =>
    setLista((prev) => (prev.includes(tid) ? prev.filter((x) => x !== tid) : [...prev, tid]));
  const esCamionForm = claseDe(f) === CLASE_VEHICULO.CAMION;
  const set = (k: keyof typeof f, num = false) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF({ ...f, [k]: num ? Number(e.target.value) : e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (esCamionForm && soloEstos && lista.length === 0) {
        setBusy(false);
        return setError("Marcá al menos un viaje, o elegí que vea todos.");
      }
      const guardado = id ? await api.put<Truck>(`/trucks/${id}`, f) : await api.post<Truck>("/trucks", f);
      // El tipo del Taller se guarda aparte (lo puede rechazar si hay cubiertas colocadas en posiciones que el tipo nuevo no tiene).
      if (claseDe(f) !== CLASE_VEHICULO.MONTACARGAS && tipoTaller !== (initial.disposicion_taller ?? "")) {
        try {
          await api.put(`/trucks/${guardado.id}/disposicion`, { disposicion_taller: tipoTaller || null });
        } catch (errTipo) {
          throw new Error(`El camión se guardó, pero no el tipo para el Taller: ${mensajeDe(errTipo, "no se pudo guardar")}`);
        }
      }
      if (claseDe(f) !== CLASE_VEHICULO.MONTACARGAS && intervalo !== (intervaloInicial != null ? String(intervaloInicial) : "")) {
        try {
          await api.put(`/trucks/${guardado.id}/intervalo-service`, { intervalo_service_km: intervalo.trim() ? Number(intervalo) : null });
        } catch (errInt) {
          throw new Error(`El camión se guardó, pero no el intervalo de service: ${mensajeDe(errInt, "no se pudo guardar")}`);
        }
      }
      // Si la lista no cargó no se toca: guardarla vacía le cambiaría los viajes sin que nadie lo pidiera.
      // Los remolques no ven viajes: no tienen lista.
      if (!listaFalló && esCamionForm) {
        await api.put(`/trucks/${guardado.id}/plantillas`, { template_ids: soloEstos ? lista : [] });
      }
      onSaved();
    } catch (err) {
      // Sin esto, un rechazo del servidor dejaba el formulario abierto y quieto, como si el
      // botón no anduviera.
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "No se pudo guardar el camión.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <form onSubmit={save} className="grid gap-4 sm:grid-cols-3">
        <Field label="Clase">
          <select
            className="input"
            value={claseDe(f)}
            onChange={(e) => setF({ ...f, clase: e.target.value as ClaseVehiculo })}
          >
            {CLASES_DE_VEHICULO.map((c) => (
              <option key={c} value={c}>
                {ETIQUETA_CLASE[c]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Patente">
          <input className="input" value={f.plate} onChange={set("plate")} required />
        </Field>
        <Field label="Marca">
          <input className="input" value={f.brand} onChange={set("brand")} />
        </Field>
        <Field label="Modelo">
          <input className="input" value={f.model} onChange={set("model")} />
        </Field>
        <Field label="Año">
          <input type="number" className="input" value={f.year} onChange={set("year", true)} />
        </Field>
        <Field label="Tipo">
          <input className="input" value={f.type} onChange={set("type")} placeholder="Tolva, Tanque…" />
        </Field>
        <Field label="Capacidad (kg)">
          <input type="number" className="input" value={f.capacity_kg} onChange={set("capacity_kg", true)} />
        </Field>
        {/* El tipo de vehículo para el Taller: de él salen los ejes y las posiciones de las cubiertas. Mientras no se
            elija se deduce del texto de "Tipo", y queda "A confirmar". */}
        {claseDe(f) !== CLASE_VEHICULO.MONTACARGAS && (
          <Field label="Tipo para el Taller">
            <select className="input" value={tipoTaller} onChange={(e) => setTipoTaller(e.target.value)} data-tipo-taller>
              <option value="">Sin elegir · sugerido: {disposicionDesdeTexto(f.type, claseDe(f)).nombre}</option>
              {TIPOS_DE_VEHICULO.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nombre}
                </option>
              ))}
            </select>
            {!tipoTaller && <span className="mt-1 block text-xs font-semibold text-st-amberTx">A confirmar: se deduce del texto de «Tipo».</span>}
          </Field>
        )}
        {claseDe(f) !== CLASE_VEHICULO.MONTACARGAS && (
          <Field label="Service cada (km)">
            <input type="number" min={1000} step={1000} className="input" value={intervalo} onChange={(e) => setIntervalo(e.target.value)} placeholder="El de su tipo de vehículo" data-intervalo-service />
            <span className="mt-1 block text-xs text-ink/55">Opcional: si lo dejás vacío se usa el de su tipo (25.000 los grandes, 15.000 los chicos).</span>
          </Field>
        )}
        {/* Odómetro y rendimiento son de lo que anda en ruta: un remolque no tiene ni uno ni otro. */}
        {esCamionForm && (
          <>
            <Field label="Odómetro (km)">
              <input type="number" className="input" value={f.odometer_km} onChange={set("odometer_km", true)} />
            </Field>
            <Field label="Rendimiento esperado (km/L)">
              <input type="number" step="0.1" className="input" value={f.avg_km_litro} onChange={set("avg_km_litro", true)} />
            </Field>
          </>
        )}
        <Field label="Estado">
          <select className="input" value={f.status} onChange={set("status")}>
            {Object.values(TRUCK_STATUS).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>
        {/* Vencimientos: todos opcionales. Sin fecha = no se sabe (no "vencido"); sólo avisan en el
            Resumen y en las listas, no impiden que el camión salga. */}
        <div className="col-span-full space-y-2 border border-ink/15 p-3">
          <span className="label">Vencimientos de documentos (opcionales)</span>
          <div className="grid gap-3 sm:grid-cols-4">
            {DOCUMENTOS_DEL_CAMION.map((d) => (
              <Field key={d.campo} label={d.nombre}>
                <FechaInput value={f[d.campo] ?? ""} onChange={(iso) => setF({ ...f, [d.campo]: iso })} />
              </Field>
            ))}
          </div>
        </div>
        {/* "El 4383 hace solo eso" (Rodrigo, 16/9): un camión puede tener su propia lista de
            viajes. Sin lista ve lo de siempre. */}
        {esCamionForm && (
        <div className="col-span-full space-y-2 border border-ink/15 p-3">
          <span className="label">Viajes que ve este camión</span>
          <div className="flex flex-wrap gap-4 text-sm text-ink">
            <label className="flex items-center gap-2">
              <input type="radio" checked={!soloEstos} onChange={() => setSoloEstos(false)} />
              Todos (lo de siempre)
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" checked={soloEstos} onChange={() => setSoloEstos(true)} />
              Sólo estos
            </label>
          </div>
          <ErrorText>{listaFalló}</ErrorText>
          {soloEstos && (
            <div className="grid gap-1 sm:grid-cols-2">
              {/* Las inactivas no se ofrecen, salvo que ya estén en la lista: si no, quedaban
                  guardadas sin forma de destildarlas. */}
              {plantillas
                .filter((t) => t.active || lista.includes(t.id))
                .sort(compararPlantillas)
                .map((t) => (
                  <label key={t.id} className="flex items-center gap-2 text-sm text-ink">
                    <input type="checkbox" checked={lista.includes(t.id)} onChange={() => alternar(t.id)} />
                    <span>
                      <span className="text-ink/50">{t.provider_name} · </span>
                      {t.name}
                      {!t.active && <span className="text-st-amberTx"> (desactivada)</span>}
                    </span>
                  </label>
                ))}
            </div>
          )}
        </div>
        )}

        {/* Habilita la surtida de la cámara de frío en el celular del chofer, y las horas del
            equipo en la ficha. Si otro camión engancha el furgón, se tilda acá. */}
        {esCamionForm && (
          <label className="col-span-full flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={!!f.camara_frio}
              onChange={(e) => setF({ ...f, camara_frio: e.target.checked })}
            />
            Lleva cámara de frío
          </label>
        )}
        <div className="col-span-full">
          <ErrorText>{error}</ErrorText>
        </div>
        <div className="col-span-full flex gap-2">
          <Button type="submit" loading={busy}>
            Guardar
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </form>
    </Card>
  );
}
