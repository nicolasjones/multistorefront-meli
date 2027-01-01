import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ButtonBase, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material'
import { CargaInfinita } from '../pagina/CargaInfinita'
import type { ColumnaAdaptable } from '../pagina/ContenidoAdaptable'
import { EstadoError, EstadoVacio } from '../estados/EstadosPagina'
import { useImagenesProductos } from '../../hooks/useImagenesProductos'
import { useTandas } from '../../hooks/useTandas'
import { TAMANO_TANDA_STOCK, type NodoCategoriaStock, type TandaStock } from '../../lib/stockCategorias'
import { tokens } from '../../tema/tokens'

// Vista «Por categorías» (F-STK-19, RF-STK-19-2/-3/-8): único componente de las cuatro pantallas de Stock. Es UNA tabla, como
// el prototipo: un encabezado y, en el mismo cuerpo, las filas de categoría (con sus totales por columna) y las de producto.
// Las sumas por rama vienen del servidor; cada categoría trae por tandas solo sus productos directos (`CargaInfinita`), así
// ningún producto se repite. «Sin categoría» es una rama más (categoria_id nulo).

export type ColumnaStock<P> = ColumnaAdaptable<P> & {
  // Total de la columna en la fila de categoría; sin él la celda queda vacía.
  total?: (nodo: NodoCategoriaStock) => ReactNode
}

type Props<P extends { producto_id: string }> = {
  nodos: NodoCategoriaStock[] | null
  cargando: boolean
  hayError: boolean
  onReintentar: () => void
  // Cambia cuando cambia algo que invalida lo cargado (tienda, depósito, búsqueda, estado, período): se recargan las tandas.
  claveRecarga: string
  // Sube cuando hubo cambios: las tandas cargadas se actualizan sin desmontarse.
  version?: number
  etiqueta: string
  // La primera columna es la del producto (y, en las filas de categoría, la del nombre).
  columnas: (imagenes: ReadonlyMap<string, string>) => Array<ColumnaStock<P>>
  acciones?: (fila: P) => ReactNode
  cargarProductos: (categoriaId: string | null, desde: number, limite: number) => Promise<TandaStock<P>>
  onFilas?: (filas: P[]) => void
  textoConteo?: (productos: number) => string
  // Cuántas categorías finales del primer camino abren de arranque.
  hojasAbiertas?: number
  limite?: number
}

type Rama = NodoCategoriaStock & { hijos: Rama[] }

const claveDe = (nodo: NodoCategoriaStock) => nodo.categoria_id ?? 'sin-categoria'
const unidades = new Intl.NumberFormat('es-AR')
// Fondo de la fila de categoría según el nivel (prototipo: cada nivel, más claro).
const FONDO_NIVEL = [tokens.color.fondoAlterno, tokens.color.fondo, tokens.color.fondo]
const SANGRIA_BASE = 1
const SANGRIA_NIVEL = 2.75
const SANGRIA_PRODUCTO = 3

// Las categorías sin productos no se dibujan (prototipo).
function armarRamas(nodos: NodoCategoriaStock[]): Rama[] {
  const porId = new Map<string, Rama>()
  for (const nodo of nodos) if (nodo.productos > 0) porId.set(claveDe(nodo), { ...nodo, hijos: [] })
  const raices: Rama[] = []
  for (const rama of porId.values()) {
    const padre = rama.padre_id ? porId.get(rama.padre_id) : undefined
    if (padre) padre.hijos.push(rama)
    else raices.push(rama)
  }
  const ordenar = (lista: Rama[]) => {
    lista.sort((a, b) => a.posicion - b.posicion || a.nombre.localeCompare(b.nombre, 'es'))
    lista.forEach((h) => ordenar(h.hijos))
  }
  ordenar(raices)
  return raices
}

// Apertura inicial del prototipo: el primer camino hasta sus categorías finales, con las primeras de ellas abiertas.
function abiertasDeArranque(raices: Rama[], hojas: number): Set<string> {
  const abiertas = new Set<string>()
  let actual: Rama | undefined = raices[0]
  while (actual) {
    abiertas.add(claveDe(actual))
    const hijos: Rama[] = actual.hijos
    if (hijos.length > 0 && hijos.every((h) => h.hijos.length === 0)) {
      hijos.slice(0, hojas).forEach((h) => abiertas.add(claveDe(h)))
      break
    }
    actual = hijos[0]
  }
  return abiertas
}

export function ArbolCategoriasStock<P extends { producto_id: string }>({
  nodos, cargando, hayError, onReintentar, claveRecarga, etiqueta, columnas, acciones, cargarProductos, onFilas,
  textoConteo = (n) => `· ${unidades.format(n)}`, hojasAbiertas = 1, limite = TAMANO_TANDA_STOCK, version = 0,
}: Props<P>) {
  // Lo que la persona abrió o cerró; el resto sigue la apertura de arranque.
  const [elegidas, setElegidas] = useState<ReadonlyMap<string, boolean>>(new Map())
  const ramas = useMemo(() => (nodos ? armarRamas(nodos) : []), [nodos])
  const arranque = useMemo(() => abiertasDeArranque(ramas, hojasAbiertas), [ramas, hojasAbiertas])

  if (hayError) return <EstadoError descripcion="No pudimos cargar las categorías." reintentar={onReintentar} />
  if (nodos === null || cargando) return <Typography variant="s" role="status" sx={{ p: 2, display: 'block' }}>Cargando categorías…</Typography>
  if (ramas.length === 0) return <EstadoVacio titulo="Sin resultados" descripcion="Probá con otra búsqueda o cambiá el filtro." />

  const encabezados = columnas(new Map())
  const anchoTotal = encabezados.length + (acciones ? 1 : 0)

  const filasDe = (nodo: Rama, nivel: number): ReactNode[] => {
    const clave = claveDe(nodo)
    const abierta = elegidas.get(clave) ?? arranque.has(clave)
    const directos = nodo.productos - nodo.hijos.reduce((suma, hijo) => suma + hijo.productos, 0)
    const alternar = () => setElegidas((previas) => new Map(previas).set(clave, !abierta))
    const fila = (
      <TableRow key={clave} onClick={alternar} sx={{ cursor: 'pointer', backgroundColor: FONDO_NIVEL[Math.min(nivel, FONDO_NIVEL.length - 1)] }}>
        <TableCell sx={{ pl: SANGRIA_BASE + nivel * SANGRIA_NIVEL }}>
          {/* Sin onClick propio: el clic (y Enter) sube a la fila. */}
          <ButtonBase aria-expanded={abierta} sx={{ textAlign: 'left', gap: 0.5, font: 'inherit' }}>
            <Typography component="span" variant="b" aria-hidden sx={{ width: 18, flexShrink: 0 }}>{abierta ? '▾' : '▸'}</Typography>
            <Typography component="span" variant="b" sx={{ fontWeight: 700 }}>{nodo.nombre}</Typography>
            <Typography component="span" variant="xs" sx={{ whiteSpace: 'nowrap' }}>{textoConteo(nodo.productos)}</Typography>
          </ButtonBase>
        </TableCell>
        {encabezados.slice(1).map((columna) => <TableCell key={columna.clave} align={columna.align}>{columna.total?.(nodo) ?? null}</TableCell>)}
        {acciones ? <TableCell /> : null}
      </TableRow>
    )
    if (!abierta) return [fila]
    return [
      fila,
      ...nodo.hijos.flatMap((hijo) => filasDe(hijo, nivel + 1)),
      ...(directos > 0 ? [
        <FilasDeCategoria<P>
          key={`productos|${claveRecarga}|${clave}`}
          claveRecarga={`${claveRecarga}|${clave}`}
          version={version}
          categoriaId={nodo.categoria_id}
          sangria={SANGRIA_PRODUCTO + nivel * SANGRIA_NIVEL}
          anchoTotal={anchoTotal}
          columnas={columnas}
          acciones={acciones}
          cargarProductos={cargarProductos}
          onFilas={onFilas}
          limite={limite}
        />,
      ] : []),
    ]
  }

  return (
    <TableContainer tabIndex={0} role="region" aria-label={`${etiqueta} (se desplaza)`}>
      <Table aria-label={etiqueta}>
        <TableHead>
          <TableRow>
            {encabezados.map((columna) => <TableCell key={columna.clave} align={columna.align}>{columna.encabezado}</TableCell>)}
            {acciones ? <TableCell align="right">Acciones</TableCell> : null}
          </TableRow>
        </TableHead>
        <TableBody>{ramas.flatMap((rama) => filasDe(rama, 0))}</TableBody>
      </Table>
    </TableContainer>
  )
}

type PropsFilas<P extends { producto_id: string }> = Pick<Props<P>, 'columnas' | 'acciones' | 'cargarProductos' | 'onFilas'> & {
  claveRecarga: string
  version: number
  categoriaId: string | null
  sangria: number
  anchoTotal: number
  limite: number
}

function FilasDeCategoria<P extends { producto_id: string }>({
  claveRecarga, version, categoriaId, sangria, anchoTotal, columnas, acciones, cargarProductos, onFilas, limite,
}: PropsFilas<P>) {
  const tandas = useTandas<P>((desde, cuantos) => cargarProductos(categoriaId, desde, cuantos), claveRecarga, limite, true, version)
  const imagenes = useImagenesProductos(tandas.filas.map((fila) => fila.producto_id))
  const { filas, total } = tandas
  useEffect(() => { if (filas.length > 0) onFilas?.(filas) }, [filas, onFilas])

  const aviso = (contenido: ReactNode) => (
    <TableRow>
      <TableCell colSpan={anchoTotal} sx={{ pl: sangria }}>{contenido}</TableCell>
    </TableRow>
  )
  if (total === null) {
    return aviso(tandas.hayError
      ? <EstadoError descripcion="No pudimos cargar los productos de esta categoría." reintentar={tandas.reintentar} />
      : <Typography variant="s" role="status">Cargando productos…</Typography>)
  }
  const definiciones = columnas(imagenes)
  return (
    <>
      {filas.map((fila) => (
        <TableRow key={fila.producto_id}>
          {definiciones.map((columna, indice) => (
            <TableCell key={columna.clave} align={columna.align} sx={indice === 0 ? { pl: sangria } : undefined}>{columna.render(fila)}</TableCell>
          ))}
          {acciones ? <TableCell align="right"><Stack direction="row" spacing={1} justifyContent="flex-end">{acciones(fila)}</Stack></TableCell> : null}
        </TableRow>
      ))}
      {tandas.hayMas || tandas.hayError ? aviso(
        <CargaInfinita
          hayMas={tandas.hayMas}
          cargando={tandas.cargando}
          hayError={tandas.hayError}
          onCargarMas={tandas.cargarMas}
          cargados={filas.length}
          mostrarFin={false}
        />,
      ) : null}
    </>
  )
}
