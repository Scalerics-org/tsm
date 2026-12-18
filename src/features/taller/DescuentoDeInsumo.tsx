import { useServices } from "./services-api";
import { nombreDeInsumo, sirvePara, tipoDeLaPieza, fmtCantidad } from "@shared/taller/insumos";
import type { Marcas } from "@shared/taller/servicio";
import { numeroDeCantidad } from "@shared/taller/stock-consumibles";

/**
 * Para un filtro o un líquido del service: qué modelo de la base se usó y cuánto. Viene preelegido el que tiene asignado el
 * camión (se puede cambiar). Si no se elige nada, no se descuenta nada; si no alcanza el stock, se avisa pero se guarda igual
 * y queda en negativo.
 */
export function DescuentoDeInsumo({ pieza, marca, onCambio }: { pieza: string; marca: Marcas[string]; onCambio: (p: Partial<Marcas[string]>) => void }) {
  const { insumos } = useServices();
  const tipo = tipoDeLaPieza(pieza);
  if (!tipo) return null;
  const opciones = insumos.filter((i) => i.clase === tipo.clase && sirvePara(i, tipo.id) && (i.activo || String(i.id) === marca.desdeStock));
  const elegido = opciones.find((i) => String(i.id) === marca.desdeStock);
  const porDefecto = tipo.unidad === "u" ? 1 : 0;
  const cantidad = numeroDeCantidad(marca.cantidadStock) || porDefecto;
  const quedaria = elegido ? Math.round((elegido.existencia - cantidad) * 100) / 100 : 0;

  return (
    <div className="space-y-2 sm:col-span-2" data-descuento-insumo>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_120px]">
        <label className="block">
          <span className="label">Qué se usó (descuenta del stock)</span>
          <select className="input min-h-[44px]" value={marca.desdeStock} onChange={(e) => onCambio({ desdeStock: e.target.value })}>
            <option value="">No se descuenta nada</option>
            {opciones.map((i) => (
              <option key={i.id} value={i.id}>
                {nombreDeInsumo(i)} · quedan {fmtCantidad(i.existencia, i.unidad)}
              </option>
            ))}
          </select>
          {opciones.length === 0 && <span className="mt-1 block text-xs text-ink/55">Todavía no hay modelos cargados de esto: se cargan en Stock.</span>}
        </label>
        {elegido && (
          <label className="block">
            <span className="label">{tipo.unidad === "L" ? "Cuántos litros" : "Cuántos"}</span>
            <input
              inputMode="decimal"
              placeholder={tipo.unidad === "u" ? "1" : "litros"}
              className="input min-h-[44px] tabular-nums"
              value={marca.cantidadStock}
              onChange={(e) => onCambio({ cantidadStock: e.target.value.replace(/[^\d.,]/g, "") })}
            />
          </label>
        )}
      </div>
      {elegido && cantidad > 0 && (
        <p className={`text-xs ${quedaria < 0 ? "font-semibold text-st-redTx" : "text-st-greenTx"}`}>
          {quedaria < 0
            ? `Quedan ${fmtCantidad(elegido.existencia, elegido.unidad)} y se usan ${fmtCantidad(cantidad, elegido.unidad)}: el stock va a quedar en negativo.`
            : `Se descuentan ${fmtCantidad(cantidad, elegido.unidad)} del stock al guardar.`}
        </p>
      )}
      {elegido && cantidad === 0 && <p className="text-xs font-semibold text-st-redTx">Falta decir cuántos litros se usaron.</p>}
    </div>
  );
}
