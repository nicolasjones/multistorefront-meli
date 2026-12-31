import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Alert, Box, Button, Collapse, Stack, Typography } from '@mui/material'
import { CargaInfinita } from '../pagina/CargaInfinita'
import { EstadoError, EstadoVacio } from '../estados/EstadosPagina'
import { TAMANO_TANDA_STOCK, type NodoCategoriaStock, type TandaStock } from '../../lib/stockCategorias'

// Vista «Por categorías» (F-STK-19, RF-STK-19-2/-3/-8): único componente de las cuatro pantallas de Stock. Cada categoría es una
// fila que se abre; las sumas por rama vienen del servidor. Una categoría con subcategorías muestra sus subcategorías y un acceso
// a los productos de toda la rama; una sin subcategorías muestra sus productos por tandas (`CargaInfinita`).
// «Sin categoría» es una rama más (categoria_id nulo). Cada pantalla pone la tabla de sus productos con `renderProductos`.

type Props<P> = {
  nodos: NodoCategoriaStock[] | null
  cargando: boolean
  hayError: boolean
  onReintentar: () => void
  // Cambia cuando cambia algo que invalida lo cargado (tienda, depósito, búsqueda, estado, período): se recargan las tandas.
  claveRecarga: string
  // Texto de la columna de vendidas del período; sin él no se muestra.
  etiquetaVendidas?: string
  cargarProductos: (categoriaId: string | null, desde: number, limite: number) => Promise<TandaStock<P>>
  renderProductos: (filas: P[], categoriaId: string | null) => ReactNode
  sustantivo?: string
  limite?: number
}

type Hijo = NodoCategoriaStock & { hijos: Hijo[] }

const CLAVE_SIN_CATEGORIA = 'sin-categoria'
const claveDe = (nodo: NodoCategoriaStock) => nodo.categoria_id ?? CLAVE_SIN_CATEGORIA
const unidades = new Intl.NumberFormat('es-AR')
const plural = (n: number, uno: string, varios: string) => `${unidades.format(n)} ${n === 1 ? uno : varios}`

function armarRamas(nodos: NodoCategoriaStock[]): Hijo[] {
  const porId = new Map<string, Hijo>()
  for (const nodo of nodos) porId.set(claveDe(nodo), { ...nodo, hijos: [] })
  const raices: Hijo[] = []
  for (const hijo of porId.values()) {
    const padre = hijo.padre_id ? porId.get(hijo.padre_id) : undefined
    if (padre) padre.hijos.push(hijo)
    else raices.push(hijo)
  }
  const ordenar = (lista: Hijo[]) => {
    lista.sort((a, b) => a.posicion - b.posicion || a.nombre.localeCompare(b.nombre, 'es'))
    lista.forEach((h) => ordenar(h.hijos))
  }
  ordenar(raices)
  return raices
}

export function ArbolCategoriasStock<P>({
  nodos, cargando, hayError, onReintentar, claveRecarga, etiquetaVendidas, cargarProductos, renderProductos, sustantivo = 'productos', limite = TAMANO_TANDA_STOCK,
}: Props<P>) {
  const [abiertas, setAbiertas] = useState<ReadonlySet<string>>(new Set())
  const ramas = useMemo(() => (nodos ? armarRamas(nodos) : []), [nodos])
  const fuera = nodos && nodos.length > 0 ? nodos[0].fuera_de_tienda : 0

  // Una categoría abierta que ya no existe (otra tienda) se descarta: nunca queda una selección inválida.
  const vigentes = useMemo(() => new Set((nodos ?? []).map(claveDe)), [nodos])
  const abiertasVigentes = useMemo(() => new Set([...abiertas].filter((id) => vigentes.has(id.split('|')[0]))), [abiertas, vigentes])

  const alternar = useCallback((clave: string) => {
    setAbiertas((previas) => {
      const siguientes = new Set(previas)
      if (siguientes.has(clave)) siguientes.delete(clave)
      else siguientes.add(clave)
      return siguientes
    })
  }, [])

  if (hayError) return <EstadoError descripcion="No pudimos cargar las categorías." reintentar={onReintentar} />
  if (nodos === null || cargando) return <Typography variant="s" role="status">Cargando categorías…</Typography>
  const conProductos = nodos.filter((n) => n.categoria_id !== null || n.productos > 0)
  if (conProductos.length === 0) {
    return <EstadoVacio titulo="No hay productos para mostrar por categoría." descripcion="Probá con otra tienda, búsqueda o estado." />
  }

  const renderFila = (nodo: Hijo, nivel: number): ReactNode => {
    if (nodo.categoria_id === null && nodo.productos === 0) return null
    const clave = claveDe(nodo)
    const abierta = abiertasVigentes.has(clave)
    const ramaClave = `${clave}|rama`
    const verRama = abiertasVigentes.has(ramaClave)
    const esHoja = nodo.hijos.length === 0
    const idPanel = `panel-categoria-${clave}`
    return (
      <Box key={clave} component="li" sx={{ listStyle: 'none' }}>
        <Button
          fullWidth
          onClick={() => alternar(clave)}
          aria-expanded={abierta}
          aria-controls={idPanel}
          sx={{ justifyContent: 'space-between', textAlign: 'left', pl: 1 + nivel * 2, py: 1, gap: 2, flexWrap: 'wrap' }}
        >
          <Typography component="span" variant="b" sx={{ fontWeight: 600 }}>{nodo.nombre}</Typography>
          <Stack component="span" direction="row" spacing={2} useFlexGap flexWrap="wrap" sx={{ color: 'text.secondary' }}>
            <Typography component="span" variant="s">{plural(nodo.productos, 'producto', 'productos')}</Typography>
            <Typography component="span" variant="s">{`Stock ${unidades.format(nodo.stock)}`}</Typography>
            <Typography component="span" variant="s">{`Reservado ${unidades.format(nodo.reservado)}`}</Typography>
            <Typography component="span" variant="s">{`Disponible ${unidades.format(nodo.disponible)}`}</Typography>
            {nodo.a_reponer > 0 ? <Typography component="span" variant="s" sx={{ color: 'warning.main' }}>{`${unidades.format(nodo.a_reponer)} a reponer`}</Typography> : null}
            {etiquetaVendidas && nodo.vendidas !== null ? <Typography component="span" variant="s">{`${etiquetaVendidas} ${unidades.format(nodo.vendidas)}`}</Typography> : null}
          </Stack>
        </Button>
        <Collapse in={abierta} unmountOnExit>
          <Box id={idPanel} sx={{ pl: 1 + (nivel + 1) * 2 }}>
            {esHoja ? (
              <ProductosDeRama key={`${claveRecarga}|${clave}`} categoriaId={nodo.categoria_id} cargarProductos={cargarProductos} renderProductos={renderProductos} sustantivo={sustantivo} limite={limite} />
            ) : (
              <>
                <Box component="ul" sx={{ m: 0, p: 0 }}>{nodo.hijos.map((hijo) => renderFila(hijo, nivel + 1))}</Box>
                <Button size="small" onClick={() => alternar(ramaClave)} aria-expanded={verRama} sx={{ my: 1 }}>
                  {verRama ? 'Ocultar los productos de toda la rama' : `Ver los ${plural(nodo.productos, 'producto', 'productos')} de toda la rama`}
                </Button>
                {verRama ? (
                  <ProductosDeRama key={`${claveRecarga}|${ramaClave}`} categoriaId={nodo.categoria_id} cargarProductos={cargarProductos} renderProductos={renderProductos} sustantivo={sustantivo} limite={limite} />
                ) : null}
              </>
            )}
          </Box>
        </Collapse>
      </Box>
    )
  }

  return (
    <Stack spacing={1}>
      {fuera > 0 ? (
        <Alert severity="info">
          {`${plural(fuera, 'producto de esta tienda queda', 'productos de esta tienda quedan')} fuera de la vista: su categoría no se usa en ella.`}
        </Alert>
      ) : null}
      <Box component="ul" aria-label="Categorías" sx={{ m: 0, p: 0 }}>{ramas.map((rama) => renderFila(rama, 0))}</Box>
    </Stack>
  )
}

type PropsRama<P> = Pick<Props<P>, 'cargarProductos' | 'renderProductos' | 'sustantivo'> & { categoriaId: string | null; limite: number }

function ProductosDeRama<P>({ categoriaId, cargarProductos, renderProductos, sustantivo = 'productos', limite }: PropsRama<P>) {
  const [filas, setFilas] = useState<P[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [cargandoTanda, setCargandoTanda] = useState(false)
  const [error, setError] = useState(false)
  const enCurso = useRef(false)
  const vivo = useRef(true)
  const cargados = useRef(0)

  const pedir = useCallback(async () => {
    if (enCurso.current) return
    enCurso.current = true
    setCargandoTanda(true)
    setError(false)
    try {
      const tanda = await cargarProductos(categoriaId, cargados.current, limite)
      if (!vivo.current) return
      cargados.current += tanda.filas.length
      setFilas((previas) => [...previas, ...tanda.filas])
      setTotal(tanda.total)
    } catch (fallo) {
      console.error('No pudimos cargar los productos de la categoría.', fallo)
      if (vivo.current) setError(true)
    } finally {
      enCurso.current = false
      if (vivo.current) setCargandoTanda(false)
    }
  }, [cargarProductos, categoriaId, limite])

  useEffect(() => {
    vivo.current = true
    void pedir()
    return () => { vivo.current = false }
    // Solo la primera tanda al montar: `ArbolCategoriasStock` remonta esta rama cuando cambia la clave de recarga.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (total === null && error) return <EstadoError descripcion="No pudimos cargar los productos de esta categoría." reintentar={() => void pedir()} />
  if (total === null) return <Typography variant="s" role="status">Cargando productos…</Typography>
  if (filas.length === 0) return <Typography variant="s" sx={{ py: 1, display: 'block' }}>Esta categoría no tiene productos con los filtros elegidos.</Typography>
  return (
    <Box>
      {renderProductos(filas, categoriaId)}
      <CargaInfinita
        hayMas={filas.length < total}
        cargando={cargandoTanda}
        hayError={error}
        onCargarMas={() => void pedir()}
        cargados={filas.length}
        sustantivo={sustantivo}
      />
    </Box>
  )
}
