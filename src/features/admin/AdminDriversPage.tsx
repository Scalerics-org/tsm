import { useEffect, useState } from "react";
import { soloCamiones } from "@shared/clase-vehiculo";
import { Link } from "react-router-dom";
import { DRIVER_STATUS, ROLES, type Driver, type Truck } from "@shared/domain";
import { useAuth, useSoloMirar } from "../../lib/auth";
import { api, mensajeDe } from "../../lib/api";
import { Button, Card, ErrorDeCarga, ErrorText, Field, Spinner } from "../../components/ui";
import { fmtDate } from "../../lib/format";
import { FechaInput } from "../../components/FechaInput";
import { MarcaVencimientos } from "../../components/MarcaVencimientos";

export function AdminDriversPage() {
  // El mecánico mira la lista (nombre, camión, estado y vencimientos): sin alta, edición, baja, documento, teléfono, viajes
  // ni la ficha del chofer. El servidor le recorta los datos y le da 403 a cualquier escritura; esto esconde lo que fallaría.
  const soloMirar = useSoloMirar();
  // La ficha del chofer (sus viajes, su documento) es de la oficina: el mecánico mira la lista y nada más.
  const veLaFicha = !soloMirar;
  const [drivers, setDrivers] = useState<Driver[] | null>(null);
  const [trucks, setTrucks] = useState<Truck[]>([]);
  const [editing, setEditing] = useState<Driver | "new" | null>(null);
  const [falló, setFalló] = useState<string | null>(null);
  const [error, setError] = useState("");

  function load() {
    setFalló(null);
    api
      .get<Driver[]>("/drivers")
      .then(setDrivers)
      .catch((e) => setFalló(mensajeDe(e)));
    // Los camiones son el desplegable con el que se elige la patente de ingreso: sin ellos no
    // se puede dar de alta a nadie, así que su error tampoco puede quedar callado.
    api
      .get<Truck[]>("/trucks")
      .then((t) => setTrucks(soloCamiones(t)))
      .catch((e) => setFalló(mensajeDe(e)));
  }
  useEffect(load, []);

  // Un chofer con viajes no se puede borrar y el servidor dice por qué. Sin el `catch`, se
  // apretaba Eliminar y no pasaba nada.
  async function remove(id: number) {
    if (!confirm("¿Eliminar este chofer?")) return;
    setError("");
    try {
      await api.del(`/drivers/${id}`);
      load();
    } catch (e) {
      setError(mensajeDe(e, "No se pudo eliminar."));
    }
  }

  if (!drivers) {
    return falló ? (
      <ErrorDeCarga titulo="No se pudo cargar la lista de choferes." mensaje={falló} onReintentar={load} />
    ) : (
      <Spinner size={28} />
    );
  }

  /**
   * Los camiones que no tienen a nadie que pueda entrar con su patente.
   *
   * "Quiero ingresar al usuario del último camión y no puedo": la GTP 4267 estaba dada de alta
   * como camión pero sin chofer, y desde la app eso se ve igual que un PIN equivocado.
   */
  const sinChofer = trucks.filter(
    (t) => !drivers.some((d) => d.status === DRIVER_STATUS.ACTIVO && d.default_truck_id === t.id),
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl text-ink">Choferes</h1>
        {!soloMirar && <Button onClick={() => setEditing("new")}>+ Nuevo chofer</Button>}
      </div>

      {falló && (
        <ErrorDeCarga titulo="No se pudo actualizar la lista: puede estar vieja." mensaje={falló} onReintentar={load} />
      )}
      <ErrorText>{error}</ErrorText>

      {!soloMirar && sinChofer.length > 0 && (
        <p className="border-l-4 border-st-amberDot bg-st-amberBg px-3 py-2 text-sm text-st-amberTx">
          {sinChofer.length === 1 ? "Este camión no tiene chofer" : "Estos camiones no tienen chofer"}:{" "}
          {sinChofer.map((t) => t.plate).join(", ")}. Nadie puede entrar a la app con{" "}
          {sinChofer.length === 1 ? "esa patente" : "esas patentes"}.
        </p>
      )}

      {editing && !soloMirar && (
        <DriverForm
          trucks={trucks}
          drivers={drivers}
          driver={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}

      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[680px] text-sm">
          <thead className="text-left text-ink/60">
            <tr className="border-b border-ink/15">
              <th className="px-4 py-3">Nombre</th>
              {!soloMirar && <th className="px-4 py-3">Documento</th>}
              <th className="px-4 py-3">Camión habitual</th>
              <th className="px-4 py-3">Licencia y documentos</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {drivers.map((d) => (
              <tr key={d.id} className="border-b border-ink/10">
                <td className="px-4 py-3 font-medium text-ink">{d.name}</td>
                {!soloMirar && <td className="px-4 py-3 text-ink/70">{d.document}</td>}
                <td className="px-4 py-3 text-ink/70">{d.default_truck_plate ?? "—"}</td>
                <td className="px-4 py-3 text-ink/60">
                  {fmtDate(d.license_expiry)}
                  {/* Libreta, Permiso Puerto y Carnet de salud: sólo aparece si hay algo que avisar. */}
                  <MarcaVencimientos
                    className="ml-2"
                    fechas={[d.license_expiry, d.venc_permiso_puerto, d.venc_carnet_salud]}
                  />
                  {/* Quien sólo mira no tiene la ficha donde ver cada fecha: acá van las tres, con nombre. */}
                  {soloMirar && (
                    <ul className="mt-1 space-y-0.5 text-xs">
                      <li>Libreta {fmtDate(d.license_expiry)}</li>
                      <li>Permiso Puerto {d.venc_permiso_puerto ? fmtDate(d.venc_permiso_puerto) : "—"}</li>
                      <li>Carnet de salud {d.venc_carnet_salud ? fmtDate(d.venc_carnet_salud) : "—"}</li>
                    </ul>
                  )}
                </td>
                <td className="px-4 py-3">
                  <span className={d.status === DRIVER_STATUS.ACTIVO ? "text-st-greenTx" : "text-ink/45"}>
                    {d.status}
                  </span>
                  {/* Darlo de baja ahora le corta la app en el acto, así que conviene ver de
                      un vistazo quién está a mitad de un viaje. */}
                  {d.viaje_en_curso != null && (
                    <Link
                      to={`/panel/viajes/${d.viaje_en_curso}`}
                      className="ml-2 text-xs text-brand-700 hover:underline"
                    >
                      en viaje
                    </Link>
                  )}
                </td>
                <td className="px-4 py-3 text-right">
                  {veLaFicha && (
                    <Link to={`/panel/chofer/${d.id}`} className="mr-3 text-brand-700 hover:underline">
                      Ver
                    </Link>
                  )}
                  {!soloMirar && (
                    <>
                      <button className="mr-3 text-brand-700 hover:underline" onClick={() => setEditing(d)}>
                        Editar
                      </button>
                      <button className="text-st-redTx hover:underline" onClick={() => remove(d.id)}>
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

function DriverForm({
  trucks,
  drivers,
  driver,
  onClose,
  onSaved,
}: {
  trucks: Truck[];
  drivers: Driver[];
  driver: Driver | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const esAdmin = useAuth().user?.role === ROLES.ADMIN;
  const [f, setF] = useState({
    name: driver?.name ?? "",
    document: driver?.document ?? "",
    license_number: driver?.license_number ?? "",
    license_category: driver?.license_category ?? "",
    license_expiry: driver?.license_expiry ?? "",
    venc_permiso_puerto: driver?.venc_permiso_puerto ?? "",
    venc_carnet_salud: driver?.venc_carnet_salud ?? "",
    phone: driver?.phone ?? "",
    status: driver?.status ?? DRIVER_STATUS.ACTIVO,
    default_truck_id: driver?.default_truck_id ? String(driver.default_truck_id) : "",
    pin: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF({ ...f, [k]: e.target.value });

  /**
   * El otro chofer que ya entra con esa misma patente.
   *
   * Se entra con la patente del camión, así que dos choferes en el mismo camión comparten la
   * puerta: entra cada uno con su PIN (`quienEntra` los prueba a todos), pero si los dos
   * tienen el MISMO PIN no hay con qué distinguirlos y entra siempre el mismo.
   */
  const otroEnEseCamion = drivers.find(
    (d) =>
      d.id !== driver?.id &&
      d.status === DRIVER_STATUS.ACTIVO &&
      f.default_truck_id !== "" &&
      d.default_truck_id === Number(f.default_truck_id),
  );

  async function save(e: React.FormEvent) {
    e.preventDefault();
    // Sin camión no hay con qué entrar, y sin este aviso el chofer quedaba creado pero afuera.
    if (
      !f.default_truck_id &&
      !confirm(
        "Sin camión asignado este chofer no va a poder entrar a la app: se entra con la patente del camión. ¿Guardar igual?",
      )
    ) {
      return;
    }
    if (
      otroEnEseCamion &&
      !confirm(
        `${otroEnEseCamion.name} ya entra con esa patente. Los dos pueden usarla, cada uno con su PIN, pero tienen que ser PINes distintos. ¿Guardar igual?`,
      )
    ) {
      return;
    }
    // Dar de baja corta la sesión en el próximo pedido, así que si está a mitad de un viaje
    // no lo va a poder cerrar, y la oficina desde el panel sólo puede cancelarlo.
    if (
      driver?.viaje_en_curso != null &&
      f.status === DRIVER_STATUS.INACTIVO &&
      driver.status !== DRIVER_STATUS.INACTIVO &&
      !confirm(
        `${driver.name} tiene el viaje ${driver.viaje_en_curso} en curso. Si lo dejás Inactivo pierde el acceso y no va a poder cerrarlo. ¿Guardar igual?`,
      )
    ) {
      return;
    }
    setError("");
    setBusy(true);
    const payload = {
      name: f.name,
      document: f.document,
      license_number: f.license_number,
      license_category: f.license_category,
      license_expiry: f.license_expiry,
      venc_permiso_puerto: f.venc_permiso_puerto,
      venc_carnet_salud: f.venc_carnet_salud,
      phone: f.phone,
      status: f.status,
      default_truck_id: f.default_truck_id ? Number(f.default_truck_id) : null,
      pin: f.pin || undefined,
    };
    try {
      if (driver) await api.put(`/drivers/${driver.id}`, payload);
      else await api.post("/drivers", payload);
      onSaved();
    } catch (err) {
      // Antes no había `catch`: el servidor rechazaba el alta sin PIN y la pantalla no decía
      // nada. "Yo tenía para ponerles las contraseñas y ahora no puedo."
      setError(mensajeDe(err, "No se pudo guardar el chofer."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre y apellido">
          <input className="input" value={f.name} onChange={set("name")} required />
        </Field>
        <Field label="Documento / cédula">
          <input className="input" value={f.document} onChange={set("document")} required />
        </Field>
        <Field label="Camión habitual (con esta patente entra a la app)">
          <select className="input" value={f.default_truck_id} onChange={set("default_truck_id")}>
            <option value="">Sin asignar</option>
            {trucks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.plate} · {t.brand} {t.model}
              </option>
            ))}
          </select>
        </Field>
        {/* El PIN de un chofer que ya existe lo cambia sólo un admin (el servidor lo frena). */}
        {(!driver || esAdmin) && (
        <Field label={driver ? "PIN nuevo (dejar vacío para no cambiar)" : "PIN (4+ dígitos)"}>
          <input
            className="input"
            type="text"
            inputMode="numeric"
            value={f.pin}
            onChange={set("pin")}
            placeholder="1234"
            /* Obligatorio al crear: es lo que el servidor exige, y sin marcarlo el formulario
               se mandaba vacío y el rechazo no se veía. */
            required={!driver}
            minLength={driver ? undefined : 4}
          />
        </Field>
        )}
        <Field label="N° de licencia">
          <input className="input" value={f.license_number} onChange={set("license_number")} />
        </Field>
        <Field label="Categoría">
          <input className="input" value={f.license_category} onChange={set("license_category")} placeholder="C, D…" />
        </Field>
        <Field label="Vencimiento licencia">
          <FechaInput value={f.license_expiry} onChange={(iso) => setF({ ...f, license_expiry: iso })} />
        </Field>
        <Field label="Vencimiento Permiso Puerto">
          <FechaInput value={f.venc_permiso_puerto} onChange={(iso) => setF({ ...f, venc_permiso_puerto: iso })} />
        </Field>
        <Field label="Vencimiento Carnet de salud">
          <FechaInput value={f.venc_carnet_salud} onChange={(iso) => setF({ ...f, venc_carnet_salud: iso })} />
        </Field>
        <Field label="Teléfono">
          <input className="input" value={f.phone} onChange={set("phone")} />
        </Field>
        <Field label="Estado">
          <select className="input" value={f.status} onChange={set("status")}>
            <option value={DRIVER_STATUS.ACTIVO}>Activo</option>
            <option value={DRIVER_STATUS.INACTIVO}>Inactivo</option>
          </select>
        </Field>
        <div className="col-span-full">
          {otroEnEseCamion && (
            <p className="text-sm text-st-amberTx">
              {otroEnEseCamion.name} ya entra con esa patente: poneles PINes distintos.
            </p>
          )}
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
