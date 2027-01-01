import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link as RouterLink, useSearchParams } from 'react-router'
import { Alert, AlertTitle, Box, Button, Card, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { useNivelSeccion } from '../../hooks/useNivelSeccion'
import { usePuedeEscribir } from '../../hooks/usePuedeEscribir'
import { ESTADOS_STOCK, type EstadoStock } from '../../lib/stock'
import { listarDepositosActivos, type DepositoOpcion } from '../../lib/depositos'
import { useExistenciasRealtime } from '../../lib/useExistenciasRealtime'
import { useExportarCsv } from '../../hooks/useExportarCsv'
import { nombreArchivoCsv } from '../../lib/exportarCsv'
import { ExportarCsvBoton } from '../../components/stock/ExportarCsvBoton'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../../components/estados/EstadosPagina'
import { EncabezadoPagina } from '../../components/pagina/EncabezadoPagina'
import { ContenedorSeccion } from '../../components/pagina/ContenedorSeccion'
import { ContenidoAdaptable } from '../../components/pagina/ContenidoAdaptable'
import { ContextoOrganizacionActiva } from '../../components/pagina/ContextoOrganizacionActiva'
import { EtiquetaEstado } from '../../components/base/EtiquetaEstado'
import { CeldaProducto } from '../../components/stock/CeldaProducto'
import { NotaReservado } from '../../components/stock/NotaReservado'
import { CargaInfinita } from '../../components/pagina/CargaInfinita'
import { useListadoAcumulado } from '../../hooks/useListadoAcumulado'
import { useImagenesProductos } from '../../hooks/useImagenesProductos'
import type { ColumnaCsv } from '../../lib/exportarCsv'
import { ArbolCategoriasStock, type ColumnaStock } from '../../components/stock/ArbolCategoriasStock'
import { FiltroEmpresa } from '../../components/pagina/FiltroEmpresa'
import { useArbolStock } from '../../hooks/useArbolStock'
import { useFiltroPorEmpresaActiva } from '../../hooks/useFiltroPorEmpresaActiva'
import { etiquetaMercadoLibre, listarStockDeRama, notaDeTienda, type FilaStockCategoria, type TandaStock } from '../../lib/stockCategorias'
import { CeldaMercadoLibre } from '../../components/stock/CeldaMercadoLibre'
import { PestanasStock } from './PestanasStock'

// Los diálogos no pesan en el recorrido principal: se descargan al abrirlos (Principio VI).
const NuevoMovimientoDialog = lazy(() => import('./NuevoMovimientoDialog'))
const EditarMinimoDialog = lazy(() => import('./EditarMinimoDialog'))
const TrasladarDialog = lazy(() => import('./TrasladarDialog'))

const TAMANO_PAGINA = 25
const SIN_FILAS: FilaStock[] = []
const LOTE_EXPORTACION = 200
const ESPERA_BUSQUEDA_MS = 300
const nombreArchivoStock = () => nombreArchivoCsv('stock-actual')

type FilaStock = FilaStockCategoria

type VistaStock = 'lista' | 'categorias'

type FiltroEstado = 'todos' | 'alertas' | EstadoStock

const formatoFecha = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short' })

const ultimoMovimiento = (valor: string | null) => (valor ? formatoFecha.format(new Date(valor)) : 'Sin movimientos')

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`
const total = (valor: number) => <Typography variant="b" sx={{ fontWeight: 700 }}>{valor}</Typography>

const etiquetaEstado = (estado: EstadoStock) => ESTADOS_STOCK.find((e) => e.valor === estado)?.etiqueta ?? estado

// Una sola declaración de columnas para la lista, el árbol y el CSV (F-STK-08, FR-104): lo que se exporta es lo que se ve,
// con los mismos encabezados y orden (el del prototipo), sin la columna de acciones.
const columnasStock = (imagenes: ReadonlyMap<string, string> = new Map()): Array<ColumnaStock<FilaStock> & ColumnaCsv<FilaStock>> => [
  {
    clave: 'producto',
    encabezado: 'Producto',
    valor: (fila) => (fila.sku ? `${fila.nombre} · ${fila.sku}` : fila.nombre),
    render: (fila) => <CeldaProducto nombre={fila.nombre} sku={fila.sku} categoria={fila.categoria} imagen={imagenes.get(fila.producto_id)} />,
  },
  { clave: 'cantidad', encabezado: 'Stock', align: 'right', valor: (fila) => fila.cantidad, render: (fila) => <Typography variant="b" sx={{ fontWeight: 700 }}>{fila.cantidad}</Typography>, total: (nodo) => total(nodo.stock) },
  { clave: 'reservado', encabezado: 'Reservado', align: 'right', valor: (fila) => fila.reservado, render: (fila) => <Typography variant="b">{fila.reservado}</Typography>, total: (nodo) => total(nodo.reservado) },
  { clave: 'disponible', encabezado: 'Disponible', align: 'right', valor: (fila) => fila.disponible, render: (fila) => <Typography variant="b">{fila.disponible}</Typography>, total: (nodo) => total(nodo.disponible) },
  {
    clave: 'mercadolibre',
    encabezado: 'Mercado Libre',
    align: 'right',
    valor: (fila) => etiquetaMercadoLibre(fila.ml_total, fila.ml_cuentas).texto,
    render: (fila) => <CeldaMercadoLibre total={fila.ml_total} cuentas={fila.ml_cuentas} />,
    total: () => <Typography variant="b">—</Typography>,
  },
  { clave: 'minimo', encabezado: 'Mínimo', align: 'right', valor: (fila) => fila.minimo, render: (fila) => <Typography variant="b" color="text.secondary">{fila.minimo}</Typography> },
  {
    clave: 'estado',
    encabezado: 'Estado',
    valor: (fila) => etiquetaEstado(fila.estado),
    render: (fila) => {
      const estado = ESTADOS_STOCK.find((e) => e.valor === fila.estado)
      return <EtiquetaEstado texto={estado?.etiqueta ?? fila.estado} variante={estado?.variante ?? 'neutral'} />
    },
    total: (nodo) => (nodo.a_reponer > 0 ? <EtiquetaEstado texto={`${nodo.a_reponer} para reponer`} variante="aviso" /> : null),
  },
  { clave: 'ultimo', encabezado: 'Último movimiento', valor: (fila) => ultimoMovimiento(fila.ultimo_movimiento_en), render: (fila) => <Typography variant="s">{ultimoMovimiento(fila.ultimo_movimiento_en)}</Typography> },
]

// Stock actual (F-STK-02, FR-009; F-STK-05, FR-015): producto, SKU, cantidad, mínimo, estado y
// último movimiento, leídos de la RPC `listar_stock` (misma tienda y filtros que la vista por categorías). Búsqueda por nombre o SKU, filtro por
// estado, resumen de reposición con «Ver solo alertas» y edición del mínimo / «Nuevo movimiento»
// solo para quien tiene edición en Stock; la autoridad es la base (RPC y RLS).
export function StockList() {
  const { nivel, isLoading: verificandoPermiso } = useNivelSeccion('stock')
  const { puedeEscribir } = usePuedeEscribir()
  const puedeEditar = !verificandoPermiso && nivel === 'edicion'
  // Lo cargado queda atado a la tienda con la que se pidió (Principio VIII): de otra tienda no se muestra nada.
  const [lista, setLista] = useState<{ tienda: string | null; filas: FilaStock[]; total: number } | null>(null)
  const [pagina, setPagina] = useState(1)
  const [busqueda, setBusqueda] = useState('')
  // La consulta sigue a lo escrito con una espera, para no pedir por cada tecla.
  const [busquedaAplicada, setBusquedaAplicada] = useState('')
  // Inicio (F-INI-04, FR-005) enlaza acá ya filtrado: `?filtro=sin_stock|stock_bajo&deposito=<id>`.
  const [parametrosUrl] = useSearchParams()
  const [filtro, setFiltro] = useState<FiltroEstado>(() => {
    const pedido = parametrosUrl.get('filtro')
    return pedido === 'sin_stock' || pedido === 'stock_bajo' ? pedido : 'todos'
  })
  const [resumenTienda, setResumen] = useState<{ tienda: string | null; sinStock: number; stockBajo: number } | null>(null)
  const [hayError, setHayError] = useState(false)
  const [cargando, setCargando] = useState(false)
  // Control de depósito (D-4): «todos» muestra los totales únicos; un depósito, sus cifras.
  const [depositos, setDepositos] = useState<DepositoOpcion[]>([])
  const [depositoId, setDepositoId] = useState<'todos' | string>(() => {
    const pedido = parametrosUrl.get('deposito')
    return pedido !== null && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pedido) ? pedido : 'todos'
  })
  const [dialogo, setDialogo] = useState<{ abierto: boolean; productoId: string }>({ abierto: false, productoId: '' })
  const [edicionMinimo, setEdicionMinimo] = useState<FilaStock | null>(null)
  const [traslado, setTraslado] = useState<FilaStock | null>(null)
  const ultimaPeticion = useRef(0)
  const ultimoResumen = useRef(0)
  // La tienda sigue a la empresa activa de la barra superior, se puede cambiar acá y filtra la lista y el árbol (F-STK-19).
  const [vista, setVista] = useState<VistaStock>('lista')
  const { empresas, valor: empresaId, cambiar: elegirEmpresa, empresaActivaId, cargando: cargandoTiendas, hayError: errorTiendas } = useFiltroPorEmpresaActiva()
  const [avisoEmpresa, setAvisoEmpresa] = useState(false)
  const filtrosArbol = useMemo(
    () => ({ empresaId, depositoId: depositoId === 'todos' ? null : depositoId, busqueda: busquedaAplicada, estado: filtro }),
    [empresaId, depositoId, busquedaAplicada, filtro],
  )
  const listaVigente = lista !== null && lista.tienda === empresaId
  const filas = listaVigente ? lista.filas : SIN_FILAS
  const cantidadTotal = listaVigente ? lista.total : 0
  const resumen = resumenTienda !== null && resumenTienda.tienda === empresaId ? resumenTienda : null

  useEffect(() => {
    if (busqueda === busquedaAplicada) return
    const espera = setTimeout(() => {
      setBusquedaAplicada(busqueda)
      setPagina(1)
    }, ESPERA_BUSQUEDA_MS)
    return () => clearTimeout(espera)
  }, [busqueda, busquedaAplicada])

  const cargarResumen = useCallback(async () => {
    const peticion = ++ultimoResumen.current
    try {
      // El total de filas de cada estado en la tienda elegida: alcanza con pedir una.
      const contar = async (estado: EstadoStock) => (await listarStockDeRama({ empresaId, estado }, undefined, 0, 1)).total
      const [sinStock, stockBajo] = await Promise.all([contar('sin_stock'), contar('stock_bajo')])
      if (peticion === ultimoResumen.current) setResumen({ tienda: empresaId, sinStock, stockBajo })
    } catch (error) {
      // El resumen es un extra: si falla, el listado sigue; queda en consola.
      console.error('No pudimos calcular el resumen de reposición.', error)
      if (peticion === ultimoResumen.current) setResumen(null)
    }
  }, [empresaId])

  const cargar = useCallback(async () => {
    const peticion = ++ultimaPeticion.current
    setHayError(false)
    setCargando(true)
    try {
      const tanda = await listarStockDeRama(filtrosArbol, undefined, (pagina - 1) * TAMANO_PAGINA, TAMANO_PAGINA)
      if (peticion !== ultimaPeticion.current) return
      // Una tanda vacía no informa el total: se conserva el anterior salvo en la primera.
      setLista((previa) => ({
        tienda: filtrosArbol.empresaId,
        filas: tanda.filas,
        total: pagina === 1 || tanda.filas.length > 0 ? tanda.total : previa?.total ?? 0,
      }))
    } catch (error) {
      console.error('No pudimos cargar el stock.', error)
      if (peticion === ultimaPeticion.current) setHayError(true)
    } finally {
      if (peticion === ultimaPeticion.current) setCargando(false)
    }
  }, [pagina, filtrosArbol])

  useEffect(() => {
    void cargar()
  }, [cargar])

  useEffect(() => {
    void cargarResumen()
  }, [cargarResumen])

  // Depósitos activos para el control (D-4). Si falla, el listado sigue con los totales.
  useEffect(() => {
    let vigente = true
    listarDepositosActivos()
      .then((opciones) => {
        if (!vigente) return
        setDepositos(opciones)
        // Un depósito pedido por la URL que no existe (o ya no está activo) vuelve a «todos».
        setDepositoId((actual) => (actual === 'todos' || opciones.some((opcion) => opcion.id === actual) ? actual : 'todos'))
      })
      .catch((error) => console.error('No pudimos cargar los depósitos del control.', error))
    return () => { vigente = false }
  }, [])

  // El árbol también hace falta en la lista cuando hay tienda: de ahí sale cuántos productos quedan fuera.
  const arbol = useArbolStock(filtrosArbol, vista === 'categorias' || empresaId !== null)

  // Lo que cambia filas recarga desde la primera tanda (lista, resumen y árbol).
  const refrescar = () => {
    if (pagina !== 1) setPagina(1)
    else void cargar()
    void cargarResumen()
    if (vista === 'categorias' || empresaId !== null) arbol.recargar()
  }

  // En vivo (F-STK-01, FR-010/011): cada aviso agrupado vuelve a pedir listado y resumen con la
  // búsqueda, el filtro y la página actuales; no se vacía la tabla ni el árbol, así que el foco no se mueve.
  useExistenciasRealtime(refrescar)

  const abrirDialogo = (productoId = '') => setDialogo({ abierto: true, productoId })
  const cambiarFiltro = (nuevo: FiltroEstado) => {
    setFiltro(nuevo)
    setPagina(1)
  }
  const hayFiltros = busquedaAplicada.trim() !== '' || filtro !== 'todos'
  const hayAlertas = resumen !== null && resumen.sinStock + resumen.stockBajo > 0
  const listado = useListadoAcumulado({ items: filas, pagina, setPagina, total: cantidadTotal, cargando, reinicio: [busquedaAplicada, filtro, depositoId, empresaId] })
  const filasVisibles = listaVigente ? listado.filas : SIN_FILAS
  const imagenes = useImagenesProductos(filasVisibles.map((fila) => fila.producto_id))
  const columnas = columnasStock(imagenes)
  const cargarProductosRama = useCallback(
    (categoriaId: string | null, desde: number, limite: number): Promise<TandaStock<FilaStock>> => listarStockDeRama(filtrosArbol, categoriaId, desde, limite),
    [filtrosArbol],
  )
  const acciones = puedeEditar
    ? (fila: FilaStock) => (
        <Stack direction="row" spacing={1} justifyContent="flex-end" flexWrap="wrap" useFlexGap>
          <Button size="small" variant="outlined" onClick={() => abrirDialogo(fila.producto_id)} aria-label={`Nuevo movimiento de ${fila.nombre}`}>
            Movimiento
          </Button>
          <Button size="small" variant="outlined" onClick={() => setEdicionMinimo(fila)} aria-label={`Editar mínimo de ${fila.nombre}`}>
            Editar mínimo
          </Button>
          <Button size="small" variant="outlined" onClick={() => setTraslado(fila)} aria-label={`Trasladar ${fila.nombre}`}>
            Trasladar
          </Button>
        </Stack>
      )
    : undefined

  // Cambió la empresa activa: un «Nuevo movimiento» abierto se cierra con aviso (nunca guarda con la tienda anterior).
  const [empresaVista, setEmpresaVista] = useState(empresaActivaId)
  if (empresaVista !== empresaActivaId) {
    setEmpresaVista(empresaActivaId)
    if (dialogo.abierto) {
      setDialogo({ abierto: false, productoId: '' })
      setAvisoEmpresa(true)
    }
  }

  // Exportar (F-STK-08): la misma consulta y filtros, todas las filas por lotes.
  const columnasExportacion = useMemo(() => columnasStock(), [])
  const pedirLoteExportacion = useCallback(
    async (desde: number, limite: number) => (await listarStockDeRama(filtrosArbol, undefined, desde, limite)).filas,
    [filtrosArbol],
  )
  const exportacion = useExportarCsv<FilaStock>({
    columnas: columnasExportacion,
    nombreArchivo: nombreArchivoStock,
    tamanoLote: LOTE_EXPORTACION,
    pedirLote: pedirLoteExportacion,
  })

  return (
    <Box>
      <EncabezadoPagina
        titulo="Stock"
        descripcion="Un solo stock por producto, compartido entre todas las tiendas y repartido en depósitos. Disponible = Stock menos Reservado."
        accion={
          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
            {puedeEscribir ? <Button component={RouterLink} to="/stock/motivos" variant="outlined">Motivos de movimiento</Button> : null}
            <Button component={RouterLink} to="/stock/mas-vendidos" variant="outlined">Más vendidos</Button>
            <Button component={RouterLink} to="/stock/toma-inventario" variant="outlined">Toma de inventario</Button>
            <Button component={RouterLink} to="/stock/ingresos" variant="outlined">Ingreso de mercadería</Button>
            {puedeEditar ? <Button variant="contained" onClick={() => abrirDialogo()}>Nuevo movimiento</Button> : null}
          </Stack>
        }
        contexto={<ContextoOrganizacionActiva />}
      />
      <ContenedorSeccion>
        <PestanasStock activa="stock" />
        <Stack spacing={2}>
          {hayError && pagina === 1 && !(vista === 'categorias' && listaVigente) ? (
            <EstadoError descripcion="No pudimos cargar el stock." reintentar={() => void cargar()} />
          ) : lista === null ? (
            <EstadoCargaPagina />
          ) : listaVigente && filas.length === 0 && !hayFiltros && empresaId === null ? (
            <EstadoVacio titulo="Todavía no hay productos para llevar stock." descripcion="Cargá productos en el catálogo y acá vas a ver su stock." />
          ) : (
            <>
              {hayAlertas ? (
                <Alert
                  severity="warning"
                  action={
                    filtro === 'alertas' ? (
                      <Button color="inherit" onClick={() => cambiarFiltro('todos')}>Ver todos</Button>
                    ) : (
                      <Button color="inherit" onClick={() => cambiarFiltro('alertas')}>Ver solo alertas</Button>
                    )
                  }
                >
                  <AlertTitle>Necesitan reposición</AlertTitle>
                  {plural(resumen.sinStock, 'producto sin stock', 'productos sin stock')} y {resumen.stockBajo} con stock bajo.
                </Alert>
              ) : null}
              {avisoEmpresa ? (
                <Alert severity="info" onClose={() => setAvisoEmpresa(false)}>
                  Cambió la tienda activa: cerramos el movimiento que estabas cargando para no guardarlo en la tienda anterior.
                </Alert>
              ) : null}
              <Card variant="outlined">
                <Stack spacing={1.5} sx={{ p: 2 }}>
                  <Stack direction="row" spacing={1.25} alignItems="center" useFlexGap flexWrap="wrap">
                    <TextField
                      size="small"
                      placeholder="Buscar por nombre o SKU"
                      value={busqueda}
                      onChange={(evento) => setBusqueda(evento.target.value)}
                      slotProps={{ htmlInput: { maxLength: 80, 'aria-label': 'Buscar por nombre o SKU' } }}
                      sx={{ width: { xs: '100%', sm: 300 } }}
                    />
                    {depositos.length > 0 ? (
                      <>
                        <Typography component="span" variant="xs">Depósito de mercadería</Typography>
                        <ToggleButtonGroup
                          exclusive
                          size="small"
                          aria-label="Depósito de mercadería"
                          value={depositoId}
                          onChange={(_, valor: string | null) => { if (valor) { setDepositoId(valor); setPagina(1) } }}
                          sx={{ flexWrap: 'wrap' }}
                        >
                          <ToggleButton value="todos">Todos</ToggleButton>
                          {depositos.map((deposito) => (
                            <ToggleButton key={deposito.id} value={deposito.id}>{deposito.nombre}{deposito.por_defecto ? ' (por defecto)' : ''}</ToggleButton>
                          ))}
                        </ToggleButtonGroup>
                      </>
                    ) : null}
                    <ToggleButtonGroup
                      exclusive
                      size="small"
                      aria-label="Filtrar por estado"
                      value={filtro === 'alertas' ? null : filtro}
                      onChange={(_, valor: FiltroEstado | null) => cambiarFiltro(valor ?? 'todos')}
                    >
                      <ToggleButton value="todos">Todos</ToggleButton>
                      {ESTADOS_STOCK.map((estado) => <ToggleButton key={estado.valor} value={estado.valor}>{estado.etiqueta}</ToggleButton>)}
                    </ToggleButtonGroup>
                    <ExportarCsvBoton {...exportacion} />
                    <Box sx={{ flexGrow: 1 }} />
                    <Typography component="span" variant="s">{listaVigente ? `${cantidadTotal} ${cantidadTotal === 1 ? 'producto' : 'productos'}` : ''}</Typography>
                    <ToggleButtonGroup
                      exclusive
                      size="small"
                      aria-label="Vista del stock"
                      value={vista}
                      onChange={(_, valor: VistaStock | null) => { if (valor) setVista(valor) }}
                    >
                      <ToggleButton value="lista">Lista</ToggleButton>
                      <ToggleButton value="categorias">Por categorías</ToggleButton>
                    </ToggleButtonGroup>
                  </Stack>
                  {cargandoTiendas || errorTiendas || empresas.length > 0 ? (
                    <FiltroEmpresa
                      variante="desplegable"
                      empresas={empresas}
                      valor={empresaId}
                      onCambiar={(id) => { elegirEmpresa(id); setPagina(1) }}
                      cargando={cargandoTiendas}
                      hayError={errorTiendas}
                      textoAyuda={notaDeTienda(arbol.nodos?.[0]?.fuera_de_tienda ?? 0, empresaId, 'stock')}
                    />
                  ) : null}
                  <NotaReservado />
                </Stack>
                {vista === 'categorias' ? (
                  <ArbolCategoriasStock<FilaStock>
                    etiqueta="Stock por categorías"
                    nodos={arbol.nodos}
                    cargando={arbol.cargando}
                    hayError={arbol.hayError}
                    onReintentar={arbol.recargar}
                    claveRecarga={arbol.clave}
                    version={arbol.version}
                    columnas={columnasStock}
                    acciones={acciones}
                    textoConteo={(n) => `· ${n} ${n === 1 ? 'producto' : 'productos'}`}
                    hojasAbiertas={2}
                    cargarProductos={cargarProductosRama}
                  />
                ) : !listaVigente ? (
                  <Typography variant="s" role="status" sx={{ p: 2, display: 'block' }}>Cargando productos…</Typography>
                ) : filasVisibles.length === 0 ? (
                  <EstadoVacio titulo="Sin resultados" descripcion="Probá con otra búsqueda o cambiá el filtro." />
                ) : (
                  <>
                    <ContenidoAdaptable
                      items={filasVisibles}
                      columnas={columnas}
                      obtenerClave={(fila) => fila.producto_id}
                      etiquetaTabla="Stock actual"
                      compacta
                      acciones={acciones}
                    />
                    <CargaInfinita
                      hayMas={listado.hayMas}
                      cargando={listado.cargandoMas}
                      hayError={hayError && pagina > 1}
                      onCargarMas={hayError && pagina > 1 ? () => void cargar() : listado.cargarMas}
                    />
                  </>
                )}
              </Card>
            </>
          )}
        </Stack>
      </ContenedorSeccion>
      {puedeEditar && dialogo.abierto ? (
        <Suspense fallback={null}>
          <NuevoMovimientoDialog
            abierto
            productoId={dialogo.productoId}
            onCerrar={() => setDialogo({ abierto: false, productoId: '' })}
            onRegistrado={refrescar}
          />
        </Suspense>
      ) : null}
      {puedeEditar && edicionMinimo ? (
        <Suspense fallback={null}>
          <EditarMinimoDialog
            producto={{ id: edicionMinimo.producto_id, nombre: edicionMinimo.nombre, minimo: edicionMinimo.minimo }}
            onCerrar={() => setEdicionMinimo(null)}
            onGuardado={refrescar}
          />
        </Suspense>
      ) : null}
      {puedeEditar && traslado ? (
        <Suspense fallback={null}>
          <TrasladarDialog
            producto={{ id: traslado.producto_id, nombre: traslado.nombre, sku: traslado.sku }}
            onCerrar={() => setTraslado(null)}
            onRegistrado={refrescar}
          />
        </Suspense>
      ) : null}
    </Box>
  )
}
