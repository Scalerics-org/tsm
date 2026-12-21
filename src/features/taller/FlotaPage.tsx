import { comparable } from "./patentes";
import { Link, useSearchParams } from "react-router-dom";
import { Corners } from "../../components/ui";
import { ROLES } from "@shared/domain";
import { useAuth } from "../../lib/auth";
import { VencimientosCard } from "../operaciones/VencimientosCard";
import { fmtDate } from "../../lib/format";
import { enLaDireccion } from "./datos";
import { hoyEnUruguay } from "@shared/vencimientos";
import { useFlota } from "./FlotaReal";
import { engancheDelRemolque, engancheDelTractor, useEquipos } from "./equipos-api";
import { useBaterias } from "./baterias-api";
import { marcaDeLaFlota } from "./baterias-vista";
import { esRemolque } from "./EquipoDelVehiculo";
import { UMBRAL_AMBAR_SERVICE_KM, UMBRAL_ROJO_SERVICE_KM } from "@shared/taller/disposicion";
import { useFlotaConLoCargado } from "./servicio";
import { CodigoPill } from "./TabServices";
import { COLOR_ESTADO } from "./VistaSuperior";
import { cubiertasPorPosicion, fmtUso, proximoService, ultimoService, type ProximoService } from "@shared/taller/tipos";

/** Una matrícula sin espacios, guiones ni mayúsculas: "GTP 4325", "gtp-4325" y "4325" se comparan igual. */

/** El tablero del taller: los km de cada vehículo, su último service y cuántas cubiertas piden atención. */
export function FlotaPage() {
  const [params, setParams] = useSearchParams();
  // Los avisos de documentos arriba de la flota, para el mecánico: es lo que Rodrigo pidió que vea (28/11). La oficina los
  // tiene en el Resumen.
  const esMecanico = useAuth().user?.role === ROLES.MECANICO;
  const busqueda = params.get("q") ?? "";
  const flota = useFlotaConLoCargado(useFlota().flota);
  const equipos = useEquipos();
  const baterias = useBaterias();
  // La matrícula del otro lado del equipo ("GTP 4383" para un remolque, "GBA 8757" para un tractor), si la hay.
  const parejaDe = (v: (typeof flota)[number]) => {
    if (v.id == null) return undefined;
    const e = esRemolque(v) ? engancheDelRemolque(equipos, v.id) : engancheDelTractor(equipos, v.id);
    return e ? flota.find((x) => x.id === (esRemolque(v) ? e.tractor_id : e.remolque_id)) : undefined;
  };
  const todas = flota.map((v) => {
    const items = cubiertasPorPosicion(v);
    const pareja = parejaDe(v);
    return {
      v,
      pareja,
      equipo: pareja ? (esRemolque(v) ? `${pareja.patente} + ${v.patente}` : `${v.patente} + ${pareja.patente}`) : null,
      ultimo: ultimoService(v),
      prox: v.services.length ? proximoService(v, hoyEnUruguay()) : null,
      rojas: items.filter((i) => i.estado === "rojo").length,
      ambar: items.filter((i) => i.estado === "ambar").length,
      // La garantía de las baterías: sólo marca si alguna está en ámbar o en rojo (con 0 baterías no marca nada).
      bateria: v.id != null ? marcaDeLaFlota(baterias, v.id, hoyEnUruguay()) : null,
    };
  });
  const urgentes = todas.filter((f) => f.rojas > 0 || (f.prox && f.prox.estado !== "verde")).length;
  const buscado = comparable(busqueda);
  const filas = buscado ? todas.filter((f) => comparable(f.v.patente).includes(buscado) || (f.pareja != null && comparable(f.pareja.patente).includes(buscado))) : todas;
  const buscar = (texto: string) => setParams(texto ? { q: texto } : {}, { replace: true });

  return (
    <div className="space-y-5">
      <div>
        <div className="kicker">Taller</div>
        <h1 className="font-cond text-3xl">Mantenimiento de la flota</h1>
        <p className="mt-1 max-w-prose text-sm text-ink/60">
          Los km de cada vehículo, cuándo toca el próximo service y cómo están las cubiertas. {urgentes} de {todas.length}{" "}
          piden atención.
        </p>
      </div>

      {esMecanico && <VencimientosCard sinFichaDeChofer />}

      {todas.some((f) => f.prox?.estado === "rojo") && (
        <section data-services-en-rojo role="alert" className="border border-st-redBd bg-st-redBg px-4 py-3">
          <b className="block text-sm text-st-redTx">Con el service vencido o a menos de {UMBRAL_ROJO_SERVICE_KM.toLocaleString("es-UY")} km</b>
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {todas
              .filter((f) => f.prox?.estado === "rojo")
              .map((f) => (
                <li key={f.v.patente}>
                  <Link to={`/panel/taller/${enLaDireccion(f.v.patente)}`} className="font-semibold text-st-redTx underline">
                    {f.v.patente}
                  </Link>{" "}
                  <span className="text-ink/70">
                    {f.prox && f.prox.faltan > 0 ? `faltan ${f.prox.faltan.toLocaleString("es-UY")} ${f.v.unidad}` : "pasado"}
                  </span>
                </li>
              ))}
          </ul>
        </section>
      )}

      <div className="space-y-3">
        <label className="block max-w-sm">
          <span className="label">Buscar por matrícula</span>
          <input
            type="search"
            value={busqueda}
            onChange={(e) => buscar(e.target.value)}
            placeholder="4325, GTP 4325, gtp-4325…"
            className="input min-h-[44px] text-base"
            autoComplete="off"
          />
        </label>
        <LeyendaDelProximo />
      </div>

      {filas.length === 0 && (
        <p role="status" className="panel px-4 py-5 text-sm text-ink/65">
          Ninguna matrícula coincide.
        </p>
      )}

      <div className={`panel hidden ${filas.length ? "md:block" : ""}`}>
        <Corners />
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="font-cond text-[11px] uppercase tracking-[0.12em] text-ink/50">
              {["Vehículo", "Km", "Último service", "Próximo service", "Cubiertas"].map((c) => (
                <th key={c} className="px-4 py-2.5 font-semibold">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.map(({ v, ultimo, prox, rojas, ambar, equipo, bateria }) => (
              <tr key={v.patente} className="border-t border-ink/10 hover:bg-brand-100/60">
                <td className="px-4 py-3">
                  <Link to={`/panel/taller/${enLaDireccion(v.patente)}`} className="block min-h-[44px] content-center">
                    <span className="font-cond text-lg font-semibold text-ink">{v.patente}</span>
                    <span className="block text-xs text-ink/55">{v.descripcion}</span>
                    {equipo && (
                      <span data-equipo-de-la-fila className="block text-xs font-semibold text-ink/70">
                        Equipo {equipo}
                      </span>
                    )}
                    {bateria && <MarcaDeBateria estado={bateria} />}
                  </Link>
                </td>
                <td className="whitespace-nowrap px-4 py-3 font-cond text-lg font-semibold tabular-nums">
                  {v.kmSinDato ? <span data-km-sin-dato className="text-ink/50">Sin dato</span> : <>{v.km.toLocaleString("es-UY")} <span className="text-sm text-ink/45">{v.unidad}</span></>}
                </td>
                <td className="px-4 py-3">
                  {ultimo ? (
                    <span className="flex items-center gap-2">
                      <CodigoPill tipos={ultimo.tipos} />
                      <span className="text-ink/70">{fmtDate(ultimo.fecha)}</span>
                    </span>
                  ) : (
                    <span className="text-ink/40">—</span>
                  )}
                </td>
                <td className="px-4 py-3">{prox ? <Proximo prox={prox} unidad={v.unidad} /> : v.kmSinDato && ultimo ? <span className="text-ink/50">Sin dato</span> : <span className="text-ink/40">—</span>}</td>
                <td className="px-4 py-3">
                  {v.disposicion ? <Atencion rojas={rojas} ambar={ambar} /> : <span className="text-ink/40">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="space-y-3 md:hidden">
        {filas.map(({ v, ultimo, prox, rojas, ambar, equipo, bateria }) => (
          <li key={v.patente}>
            <Link to={`/panel/taller/${enLaDireccion(v.patente)}`} className="panel block px-4 py-3 active:bg-brand-100">
              <Corners />
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-cond text-xl font-semibold">{v.patente}</div>
                  <div className="text-xs text-ink/55">{v.descripcion}</div>
                  {equipo && (
                    <div data-equipo-de-la-fila className="text-xs font-semibold text-ink/70">
                      Equipo {equipo}
                    </div>
                  )}
                  {bateria && <MarcaDeBateria estado={bateria} />}
                </div>
                <div className="text-right font-cond text-xl font-semibold tabular-nums">{v.kmSinDato ? <span data-km-sin-dato className="text-ink/50">Sin dato</span> : fmtUso(v, v.km)}</div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 pt-3 text-sm">
                {prox && ultimo ? (
                  <span className="flex items-center gap-2 text-ink/70">
                    Último <CodigoPill tipos={ultimo.tipos} /> {fmtDate(ultimo.fecha)}
                  </span>
                ) : (
                  <span className="text-ink/40">Sin services</span>
                )}
                {v.disposicion && <Atencion rojas={rojas} ambar={ambar} />}
              </div>
              {prox && (
                <div className="mt-2 flex items-center gap-2 text-sm text-ink/70">
                  Próximo <Proximo prox={prox} unidad={v.unidad} />
                </div>
              )}
            </Link>
          </li>
        ))}
      </ul>

      <p className="text-xs text-ink/50">
        Los semirremolques y acoplados llevan cubiertas, frenos y componentes; el montacargas cuenta horas en vez de km. Los componentes y los frenos y rodaje de los vehículos de la base salen de sus services. «Sin dato» quiere decir que el sistema no tiene la lectura de ese vehículo: no se toma como 0 km.
      </p>
    </div>
  );
}

/** Lo que falta para el próximo service, pintado: verde, ámbar o rojo (o "pasado por X"). */
function Proximo({ prox, unidad }: { prox: ProximoService; unidad: string }) {
  const color = COLOR_ESTADO[prox.estado];
  return (
    <span className="flex items-center gap-x-2 whitespace-nowrap">
            <span className="flex items-center gap-1.5 font-semibold tabular-nums" style={{ color }}>
        <i className="block h-2.5 w-2.5 flex-none" style={{ background: color }} />
        {prox.pasado ? `pasado por ${Math.abs(prox.faltan).toLocaleString("es-UY")} ${unidad}` : `faltan ${prox.faltan.toLocaleString("es-UY")} ${unidad}`}
      </span>
    </span>
  );
}

/** La marca chica de una batería con la garantía por vencer (ámbar) o vencida (rojo). */
function MarcaDeBateria({ estado }: { estado: "ambar" | "rojo" }) {
  return (
    <span data-marca-bateria={estado} className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold" style={{ color: COLOR_ESTADO[estado] }}>
      <i className="block h-2 w-2 flex-none" style={{ background: COLOR_ESTADO[estado] }} />
      {estado === "rojo" ? "Batería con garantía vencida" : "Batería por vencer"}
    </span>
  );
}

/** La leyenda corta de los colores del "próximo service". */
function LeyendaDelProximo() {
  const filas: [keyof typeof COLOR_ESTADO, string][] = [
    ["verde", `faltan más de ${UMBRAL_AMBAR_SERVICE_KM.toLocaleString("es-UY")} km`],
    ["ambar", `faltan entre ${UMBRAL_ROJO_SERVICE_KM.toLocaleString("es-UY")} y ${UMBRAL_AMBAR_SERVICE_KM.toLocaleString("es-UY")} km`],
    ["rojo", `faltan menos de ${UMBRAL_ROJO_SERVICE_KM.toLocaleString("es-UY")} km, o ya se pasó`],
  ];
  return (
    <div className="text-xs text-ink/65">
      <span className="font-cond font-semibold uppercase tracking-[0.1em] text-ink/50">Próximo service: </span>
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        {filas.map(([estado, texto]) => (
          <li key={estado} className="flex items-center gap-1.5">
            <i className="block h-2.5 w-2.5 flex-none" style={{ background: COLOR_ESTADO[estado] }} />
            {texto}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Atencion({ rojas, ambar }: { rojas: number; ambar: number }) {
  if (rojas === 0 && ambar === 0) {
    return (
      <span className="flex items-center gap-1.5 text-sm text-ink/60">
        <i className="block h-2.5 w-2.5" style={{ background: COLOR_ESTADO.verde }} />
        Todas bien
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 whitespace-nowrap font-cond text-sm font-semibold tabular-nums">
      {rojas > 0 && (
        <span className="flex items-center gap-1.5">
          <i className="block h-2.5 w-2.5" style={{ background: COLOR_ESTADO.rojo }} />
          {rojas} para cambiar
        </span>
      )}
      {ambar > 0 && (
        <span className="flex items-center gap-1.5">
          <i className="block h-2.5 w-2.5" style={{ background: COLOR_ESTADO.ambar }} />
          {ambar} a mirar
        </span>
      )}
    </span>
  );
}
