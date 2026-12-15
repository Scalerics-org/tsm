import { useMemo, useState, type ReactNode } from "react";
import { nombreYMedida } from "./datos-extra";
import { usePuedeEditarPrecios } from "../../lib/auth";
import { mensajeDe } from "../../lib/api";
import { hoyEnUruguay } from "@shared/vencimientos";
import { precioEscrito } from "@shared/taller/costo-por-km";
import { MOTIVOS_DE_BAJA, TEXTO_DE_BAJA, type MotivoDeBaja } from "@shared/taller/movimientos";
import type { AccionDePosicion } from "@shared/taller/service-cubiertas";
import { cubiertasPorPosicion, type Vehiculo } from "@shared/taller/tipos";
import { Dialogo } from "./Dialogo";
import { SinTractor, useKmDeCarga } from "./EquipoDelVehiculo";
import { Campo, Errores } from "./CamposDeStock";
import { COLOR_ESTADO } from "./VistaSuperior";
import { MODELOS } from "./base";
import { conLasCubiertasDeLaBase, precioDeReferencia, primerModeloActivo, stockDePantalla, useCubiertas, useModelosActivos, variasALaVez, vistoDe, type Visto } from "./cubiertas-api";

/**
 * "Varias a la vez" (pedido de Raúl del 5/12): se marcan varias posiciones del vehículo (o un eje entero con un toque) y se aplica lo
 * mismo a todas: sacarlas (a stock usada o de baja, con el mismo motivo, fecha y km) y/o poner cubiertas (nuevas iguales, con un
 * código opcional por rueda, o elegidas del stock). Antes de confirmar se ve, posición por posición, qué va a pasar.
 *
 * En el Taller se guarda todo en UN solo paso del servidor (con el candado de las versiones que se vieron). Dentro de un service
 * (SCAL-75) no se guarda nada acá: lo marcado pasa a las acciones por posición del service, que se guardan junto con él.
 */
export type ModoDeVarias = { tipo: "taller" } | { tipo: "service"; acciones: Record<number, AccionDePosicion>; onAplicar: (a: Record<number, AccionDePosicion>) => void };

/** Un botón grande de dos estados (marcado / sin marcar), pensado para el dedo. Va fuera del componente para que no se vuelva a montar en cada toque. */
function Boton({ activo, onClick, children, ...resto }: { activo: boolean; onClick: () => void; children: ReactNode } & Record<string, unknown>) {
  return (
    <button type="button" aria-pressed={activo} onClick={onClick} {...resto} className={`min-h-[48px] border px-3 py-2 text-left text-sm font-semibold ${activo ? "border-navy bg-navy text-bg" : "border-ink/25 bg-white text-ink"}`}>
      {children}
    </button>
  );
}

type Origen = "nuevas" | "stock";

export function VariasALaVez({ vehiculo, modo, onCerrar }: { vehiculo: Vehiculo; modo: ModoDeVarias; onCerrar: () => void }) {
  const kmDeCarga = useKmDeCarga(vehiculo);
  const estado = useCubiertas();
  const v = conLasCubiertasDeLaBase(vehiculo, estado);
  const lista = useMemo(() => cubiertasPorPosicion(v), [v]);
  const modelos = useModelosActivos();
  const stock = stockDePantalla(estado);
  const conPrecio = usePuedeEditarPrecios();
  const esService = modo.tipo === "service";

  const [marcadas, setMarcadas] = useState<number[]>([]);
  const [sacar, setSacar] = useState(true);
  const [destino, setDestino] = useState<"stock" | "baja">("stock");
  const [motivo, setMotivo] = useState<MotivoDeBaja>("fin_de_vida");
  const [poner, setPoner] = useState(true);
  const [origen, setOrigen] = useState<Origen>("nuevas");
  const [modelo, setModelo] = useState(primerModeloActivo());
  const [precio, setPrecio] = useState(precioDeReferencia(primerModeloActivo()));
  const [codigos, setCodigos] = useState<Record<number, string>>({});
  const [delStock, setDelStock] = useState<Record<number, string>>({});
  const [fecha, setFecha] = useState(hoyEnUruguay());
  const [km, setKm] = useState(String(kmDeCarga.sugerido));
  const [errores, setErrores] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);

  const ejes = useMemo(() => {
    const grupos = new Map<string, { nombre: string; items: typeof lista }>();
    for (const i of lista) {
      const g = grupos.get(i.posicion.eje.id) ?? { nombre: i.posicion.eje.nombre, items: [] };
      g.items.push(i);
      grupos.set(i.posicion.eje.id, g);
    }
    return [...grupos.values()];
  }, [lista]);

  const ordenadas = [...marcadas].sort((a, b) => a - b);
  const item = (n: number) => lista.find((i) => i.posicion.numero === n);
  const ocupadasMarcadas = ordenadas.filter((n) => item(n)?.cubierta);
  const alternar = (n: number) => setMarcadas((m) => (m.includes(n) ? m.filter((x) => x !== n) : [...m, n]));
  const alternarEje = (numeros: number[]) =>
    setMarcadas((m) => (numeros.every((n) => m.includes(n)) ? m.filter((x) => !numeros.includes(x)) : [...new Set([...m, ...numeros])]));

  const kmNumero = Number(km.replace(",", "."));
  const ocupadaSinSacar = poner && !sacar ? ocupadasMarcadas : [];
  const sinElegirDelStock = poner && origen === "stock" ? ordenadas.filter((n) => !delStock[n]) : [];
  const stockRepetido = poner && origen === "stock" && new Set(ordenadas.map((n) => delStock[n]).filter(Boolean)).size < ordenadas.filter((n) => delStock[n]).length;
  const hayQueHacer = ordenadas.length > 0 && ((sacar && ocupadasMarcadas.length > 0) || poner);
  const faltaModelo = poner && origen === "nuevas" && !modelo;
  const valido =
    hayQueHacer &&
    !faltaModelo &&
    ocupadaSinSacar.length === 0 &&
    sinElegirDelStock.length === 0 &&
    !stockRepetido &&
    (esService || (fecha !== "" && km.trim() !== "" && kmNumero >= 0)) &&
    !enviando;

  const nombreModelo = MODELOS[modelo]?.nombre ?? "el modelo elegido";
  const codigoDeStock = (id: string) => {
    const s = stock.find((x) => String(x.id) === id);
    return s ? s.codigo || `sin código (${MODELOS[s.modeloId]?.nombre ?? "modelo"})` : "";
  };
  /** Lo que va a pasar en cada posición marcada, en una línea. */
  const resumen = ordenadas.map((n) => {
    const i = item(n);
    const partes: string[] = [];
    if (i?.cubierta && sacar) partes.push(`sale ${i.cubierta.codigo || "sin código"} → ${destino === "stock" ? "stock usada" : `baja (${TEXTO_DE_BAJA[motivo].toLowerCase()})`}`);
    else if (i?.cubierta) partes.push(`queda ${i.cubierta.codigo || "sin código"}`);
    else partes.push("estaba vacía");
    if (poner) partes.push(origen === "nuevas" ? `entra nueva ${codigos[n]?.trim() || "sin código"} (${nombreModelo})` : `entra ${codigoDeStock(delStock[n] ?? "") || "—"}`);
    else if (i?.cubierta && sacar) partes.push("queda vacía");
    return { n, nombre: i?.posicion.nombre ?? "", texto: partes.join("; ") };
  });

  async function confirmar() {
    const problemas: string[] = [];
    const precioUsd = precioEscrito(precio);
    if (poner && origen === "nuevas" && conPrecio && precioUsd === undefined) problemas.push("El precio tiene que ser un monto en dólares (por ejemplo 300 o 300,50).");
    if (problemas.length > 0) return setErrores(problemas);
    setErrores([]);
    if (modo.tipo === "service") {
      const siguiente = { ...modo.acciones };
      for (const n of ordenadas) {
        const i = item(n);
        const actual: Visto | null = i?.cubierta ? vistoDe(i.cubierta) : null;
        const sale = destino === "stock" ? undefined : { baja: motivo };
        if (poner && origen === "nuevas") siguiente[n] = { posicion: n, actual, accion: "agregar", nueva: { modelo_id: Number(modelo), codigo: codigos[n]?.trim() || null, precio_usd: conPrecio ? (precioUsd ?? null) : null }, ...(i?.cubierta && sacar ? { sale } : {}) };
        else if (poner) {
          const elegida = stock.find((s) => String(s.id) === delStock[n]);
          siguiente[n] = { posicion: n, actual, accion: "cambiar", cubierta: { id: elegida?.id as number, version: elegida?.version as number }, ...(i?.cubierta && sacar ? { sale } : {}) };
        } else if (i?.cubierta) siguiente[n] = destino === "stock" ? { posicion: n, actual, accion: "sacar" } : { posicion: n, actual, accion: "baja", motivo };
      }
      modo.onAplicar(siguiente);
      return onCerrar();
    }

    const sacadas: Visto[] = sacar ? ocupadasMarcadas.flatMap((n) => vistoDe(item(n)?.cubierta as NonNullable<ReturnType<typeof item>>["cubierta"] & object) ?? []) : [];
    setEnviando(true);
    try {
      await variasALaVez({
        truck_id: vehiculo.id as number,
        fecha,
        km: kmNumero,
        ...(sacadas.length > 0 ? { sacar: { cubiertas: sacadas, destino: destino === "stock" ? { tipo: "stock" as const } : { tipo: "baja" as const, motivo } } } : {}),
        ...(poner
          ? {
              poner: ordenadas.map((n) =>
                origen === "nuevas"
                  ? { posicion: n, nueva: { modelo_id: Number(modelo), codigo: codigos[n]?.trim() || undefined, ...(conPrecio ? { precio_usd: precioUsd ?? null } : {}) } }
                  : { posicion: n, cubierta: (() => { const s = stock.find((x) => String(x.id) === delStock[n]); return { id: s?.id as number, version: s?.version as number }; })() },
              ),
            }
          : {}),
      });
      onCerrar();
    } catch (e) {
      setErrores([mensajeDe(e, "No se pudo guardar. No se cambió nada: recargá y probá de nuevo.")]);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialogo titulo="Varias a la vez" onCerrar={onCerrar}>
      <div data-varias className="space-y-5">
        <p className="text-sm text-ink/65">
          {vehiculo.patente} · Marcá las posiciones y elegí qué se hace con todas. {esService ? "Lo que apliques se guarda junto con el service." : "Se guarda todo junto, o no se guarda nada."}
        </p>

        <section aria-label="Posiciones" className="space-y-3">
          <h3 className="kicker">1 · Qué posiciones</h3>
          {ejes.map((g) => {
            const numeros = g.items.map((i) => i.posicion.numero);
            const todas = numeros.every((n) => marcadas.includes(n));
            return (
              <div key={g.nombre} className="space-y-2 border border-ink/15 bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <b className="font-cond text-base">{g.nombre}</b>
                  <Boton activo={todas} onClick={() => alternarEje(numeros)} data-eje-entero={g.nombre}>
                    {todas ? "Sacar el eje de la selección" : "Elegir el eje entero"}
                  </Boton>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {g.items.map((i) => {
                    const n = i.posicion.numero;
                    const on = marcadas.includes(n);
                    return (
                      <button
                        key={n}
                        type="button"
                        data-posicion-varias={n}
                        aria-pressed={on}
                        onClick={() => alternar(n)}
                        className={`flex min-h-[56px] items-center gap-2 border px-2 py-1 text-left ${on ? "border-navy bg-navy text-bg" : "border-ink/25 bg-white text-ink"}`}
                      >
                        <span className="grid h-8 w-8 flex-none place-items-center font-cond text-base font-bold text-white" style={{ background: i.estado ? COLOR_ESTADO[i.estado] : "#8d9296" }}>
                          {n}
                        </span>
                        <span className="min-w-0 text-xs leading-tight">
                          <span className="block truncate font-semibold">{i.cubierta ? i.cubierta.codigo || "sin código" : "vacía"}</span>
                          <span className={`block truncate ${on ? "text-bg/75" : "text-ink/55"}`}>{i.posicion.nombre.replace(`${g.nombre} · `, "")}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </section>

        <section aria-label="Qué se hace" className="space-y-3">
          <h3 className="kicker">2 · Qué se hace</h3>
          <div className="grid grid-cols-2 gap-2">
            <Boton activo={sacar} onClick={() => setSacar(!sacar)} data-hacer-sacar>
              {sacar ? "✓ " : ""}Sacar las que están
            </Boton>
            <Boton activo={poner} onClick={() => setPoner(!poner)} data-hacer-poner>
              {poner ? "✓ " : ""}Poner cubiertas
            </Boton>
          </div>

          {sacar && (
            <div className="space-y-2 border-l-4 border-navy pl-3">
              <div className="grid grid-cols-2 gap-2">
                <Boton activo={destino === "stock"} onClick={() => setDestino("stock")} data-destino="stock">
                  A stock usada
                </Boton>
                <Boton activo={destino === "baja"} onClick={() => setDestino("baja")} data-destino="baja">
                  De baja
                </Boton>
              </div>
              {destino === "baja" && (
                <select aria-label="Motivo de la baja" className="input min-h-[48px]" value={motivo} onChange={(e) => setMotivo(e.target.value as MotivoDeBaja)}>
                  {MOTIVOS_DE_BAJA.map((m) => (
                    <option key={m} value={m}>
                      {TEXTO_DE_BAJA[m]}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {poner && (
            <div className="space-y-3 border-l-4 border-navy pl-3">
              <div className="grid grid-cols-2 gap-2">
                <Boton activo={origen === "nuevas"} onClick={() => setOrigen("nuevas")} data-origen="nuevas">
                  Nuevas, todas iguales
                </Boton>
                <Boton activo={origen === "stock"} onClick={() => setOrigen("stock")} data-origen="stock" disabled={stock.length === 0}>
                  Elegirlas del stock
                </Boton>
              </div>
              {origen === "nuevas" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Campo titulo="Modelo">
                    <select
                      data-modelo-varias
                      className="input min-h-[48px]"
                      value={modelo}
                      onChange={(e) => {
                        setModelo(e.target.value);
                        setPrecio(precioDeReferencia(e.target.value));
                      }}
                    >
                      {modelos.map((m) => (
                        <option key={m.id} value={String(m.id)}>
                          {nombreYMedida(m.nombre, m.medida)}
                        </option>
                      ))}
                    </select>
                  </Campo>
                  {conPrecio && (
                    <Campo titulo="Precio de cada una (US$, opcional)">
                      <input inputMode="decimal" className="input min-h-[48px] tabular-nums" value={precio} onChange={(e) => setPrecio(e.target.value.replace(/[^\d.,]/g, ""))} />
                    </Campo>
                  )}
                </div>
              )}
              {ordenadas.length > 0 && (
                <ul className="space-y-2" aria-label="Una por posición">
                  {ordenadas.map((n) => (
                    <li key={n} className="flex items-center gap-2">
                      <span className="grid h-10 w-10 flex-none place-items-center bg-ink/10 font-cond text-lg font-bold">{n}</span>
                      {origen === "nuevas" ? (
                        <input
                          data-codigo-varias={n}
                          aria-label={`Código de la cubierta de la posición ${n} (opcional)`}
                          placeholder="Código (opcional)"
                          className="input min-h-[48px] flex-1"
                          value={codigos[n] ?? ""}
                          onChange={(e) => setCodigos({ ...codigos, [n]: e.target.value })}
                        />
                      ) : (
                        <select
                          data-stock-varias={n}
                          aria-label={`Cubierta del stock para la posición ${n}`}
                          className="input min-h-[48px] flex-1"
                          value={delStock[n] ?? ""}
                          onChange={(e) => setDelStock({ ...delStock, [n]: e.target.value })}
                        >
                          <option value="">Elegí una del stock…</option>
                          {stock.map((s) => (
                            <option key={s.id} value={String(s.id)}>
                              {s.codigo || "sin código"} · {MODELOS[s.modeloId]?.nombre ?? "modelo"} · {s.estado === "nueva" ? "nueva" : "usada"}
                            </option>
                          ))}
                        </select>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        {!esService && (
          <section aria-label="Fecha y km" className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2 empty:hidden">
              <SinTractor vehiculo={vehiculo} />
            </div>
            <Campo titulo="Fecha">
              <input type="date" className="input min-h-[48px]" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </Campo>
            <Campo titulo={kmDeCarga.titulo}>
              <input inputMode="decimal" className="input min-h-[48px] tabular-nums" value={km} onChange={(e) => setKm(e.target.value.replace(/[^\d.,]/g, ""))} />
            </Campo>
          </section>
        )}

        <section aria-label="Lo que se marcó" data-preview-varias className="space-y-2 border border-ink/15 bg-white p-3">
          <h3 className="kicker">3 · Revisá antes de confirmar</h3>
          {resumen.length === 0 ? (
            <p className="text-sm text-ink/55">Todavía no marcaste ninguna posición.</p>
          ) : (
            <ul className="divide-y divide-ink/10 text-sm">
              {resumen.map((r) => (
                <li key={r.n} className="py-1.5">
                  <b>Posición {r.n}</b> <span className="text-ink/55">· {r.nombre}</span>
                  <span className="block">{r.texto}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {ocupadaSinSacar.length > 0 && (
          <p role="alert" className="border-l-4 border-l-st-amberDot bg-st-amberBg px-3 py-2 text-sm text-st-amberTx">
            {ocupadaSinSacar.length === 1 ? `La posición ${ocupadaSinSacar[0]} está ocupada` : `Las posiciones ${ocupadaSinSacar.join(", ")} están ocupadas`}: tildá «Sacar las que están» o desmarcalas.
          </p>
        )}
        {stockRepetido && (
          <p role="alert" className="border-l-4 border-l-st-amberDot bg-st-amberBg px-3 py-2 text-sm text-st-amberTx">
            Elegiste la misma cubierta del stock para dos posiciones.
          </p>
        )}
        <Errores errores={errores} />
        <div className="flex flex-wrap gap-3 border-t border-ink/10 pt-4">
          <button type="button" data-confirmar-varias disabled={!valido} onClick={() => void confirmar()} className="btn btn-primary min-h-[48px]">
            {enviando ? "Guardando…" : esService ? "Aplicar al service" : `Confirmar (${ordenadas.length})`}
          </button>
          <button type="button" onClick={onCerrar} className="btn btn-secondary min-h-[48px]">
            Cancelar
          </button>
        </div>
      </div>
    </Dialogo>
  );
}
