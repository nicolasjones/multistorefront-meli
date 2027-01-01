import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { useCategorias } from '../../hooks/useCategorias'
import { useFiltroPorEmpresaActiva } from '../../hooks/useFiltroPorEmpresaActiva'
import { opcionesCategoriaProducto } from '../../lib/categorias'
import { supabaseClient } from '../../lib/supabase'
import {
  OPCIONES_ORDEN,
  TAMANO_TANDA_POR_CATEGORIA,
  categoriasConProductos,
  contarPorCategoria,
  filtroDe,
  listarPorCategoria,
  type CategoriaElegida,
  type ConsultaPorCategoria,
  type ContadoresPorCategoria,
  type DireccionOrden,
  type FilaPorCategoria,
  type OrdenPorCategoria,
} from '../../lib/productosPorCategoria'
import { EtiquetaEstado } from '../base/EtiquetaEstado'
import { ControlSegmentado } from '../base/ControlSegmentado'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../estados/EstadosPagina'
import { CargaInfinita } from '../pagina/CargaInfinita'
import { ContenedorSeccion } from '../pagina/ContenedorSeccion'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../pagina/ContenidoAdaptable'
import { FiltroEmpresa } from '../pagina/FiltroEmpresa'
import { tokens } from '../../tema/tokens'

const ESPERA_BUSQUEDA_MS = 300
const SIN_DATO = '—'
const VALOR_TODAS = '__todas__'
const VALOR_SIN_CATEGORIA = '__sin_categoria__'
const SIN_FILAS: FilaPorCategoria[] = []
const TODAS_LAS_CATEGORIAS: CategoriaElegida = { tipo: 'todas' }

const aValorCategoria = (categoria: CategoriaElegida) =>
  categoria.tipo === 'todas' ? VALOR_TODAS : categoria.tipo === 'sin_categoria' ? VALOR_SIN_CATEGORIA : categoria.id
const aCategoria = (valor: string): CategoriaElegida =>
  valor === VALOR_TODAS ? { tipo: 'todas' } : valor === VALOR_SIN_CATEGORIA ? { tipo: 'sin_categoria' } : { tipo: 'categoria', id: valor }

// Chip junto al disponible: sale del estado de stock del servidor (mínimo de cada producto).
const NIVEL_DISPONIBLE = {
  sin_stock: { texto: 'Sin stock', variante: 'error' },
  stock_bajo: { texto: 'Bajo', variante: 'aviso' },
  disponible: { texto: 'Hay', variante: 'exito' },
} as const

const columnas: Array<ColumnaAdaptable<FilaPorCategoria>> = [
  {
    clave: 'producto',
    encabezado: 'Producto',
    render: (fila) => (
      <Stack>
        <Typography variant="b" sx={{ fontWeight: tokens.tipografia.pesoEnfasis }}>{fila.nombre}</Typography>
        {fila.categoria === undefined ? null : <Typography variant="xs">{fila.categoria ?? 'Sin categoría'}</Typography>}
      </Stack>
    ),
  },
  { clave: 'sku', encabezado: 'SKU', render: (fila) => <Typography variant="b" color="text.secondary">{fila.sku ?? SIN_DATO}</Typography> },
  { clave: 'codigo_web', encabezado: 'Código web', render: (fila) => <Typography variant="b" sx={{ fontWeight: tokens.tipografia.pesoEnfasis }}>{fila.codigo_web ?? SIN_DATO}</Typography> },
  { clave: 'stock', encabezado: 'Stock real', align: 'right', render: (fila) => <Typography variant="b">{fila.stock}</Typography> },
  {
    clave: 'tomado',
    encabezado: 'Tomado',
    align: 'right',
    render: (fila) => <EtiquetaEstado texto={String(fila.tomado)} variante={fila.tomado ? 'aviso' : 'neutral'} />,
  },
  {
    clave: 'disponible',
    encabezado: 'Disponible',
    align: 'right',
    render: (fila) => (
      <Stack direction="row" spacing={0.75} alignItems="center" justifyContent="flex-end">
        <Typography variant="t2" component="span">{fila.disponible}</Typography>
        <EtiquetaEstado {...NIVEL_DISPONIBLE[fila.estado_stock]} />
      </Stack>
    ),
  },
  { clave: 'vendidos', encabezado: 'Vendidos 30 días', align: 'right', render: (fila) => <Typography variant="b">{fila.vendidos_30d}</Typography> },
  {
    clave: 'estado',
    encabezado: 'Estado',
    render: (fila) => <EtiquetaEstado texto={fila.activo ? 'Activo' : 'Inactivo'} variante={fila.activo ? 'exito' : 'neutral'} />,
  },
]

type Seleccion = { base: string | null; categoria: CategoriaElegida; inactivos: boolean; stockBajo: boolean }
const seleccionInicial = (base: string | null): Seleccion => ({ base, categoria: TODAS_LAS_CATEGORIAS, inactivos: false, stockBajo: false })

// `desde` cuenta las filas pedidas al servidor: no baja al descartar repetidas.
type Tandas = { clave: string; filas: FilaPorCategoria[]; desde: number; hayMas: boolean; cargando: boolean; error: 'primera' | 'mas' | null }

// Vista «Por categoría» de Productos (F-CAT-19 y F-CAT-20): productos de una categoría (toda su rama) de una tienda o de
// «Todas», con stock real, tomado, disponible y vendidos de 30 días. Carga infinita por tandas desde el servidor.
// Empresa activa: sigue a la de la barra superior; al cambiarla se descarta la categoría elegida, se reinicia la lista
// y se vuelven a pedir los contadores (todas las consultas llevan la empresa en su clave).
export function VistaPorCategoria() {
  const { empresas, valor: empresaId, cambiar: elegirEmpresa, cargando: cargandoEmpresas, hayError: errorEmpresas } = useFiltroPorEmpresaActiva()
  const { categorias, isLoading: cargandoCategorias, isError: errorCategorias } = useCategorias()
  const opcionesCategoria = useMemo(() => opcionesCategoriaProducto(categorias), [categorias])
  // Chips de la tienda elegida; guardan de qué tienda son para no mostrar los de la anterior.
  const [chipsDe, setChips] = useState<{ empresaId: string | null; ids: ReadonlySet<string | null> | null } | null>(null)
  const peticionChips = useRef(0)
  useEffect(() => {
    const mia = ++peticionChips.current
    setChips(null)
    categoriasConProductos(supabaseClient, empresaId)
      .then((ids) => { if (mia === peticionChips.current) setChips({ empresaId, ids: new Set(ids) }) })
      .catch((error) => {
        console.error('No pudimos cargar las categorías de la tienda.', error)
        if (mia === peticionChips.current) setChips({ empresaId, ids: null })
      })
  }, [empresaId])
  const chips = chipsDe?.empresaId === empresaId ? chipsDe : null
  const errorChips = errorCategorias || chips?.ids === null
  // La categoría y los accesos valen para la tienda con la que se eligieron: si la tienda cambia (barra superior o filtro de la
  // pantalla) se descartan, porque la categoría puede no ser visible en la nueva (ajuste durante el render, sin efecto).
  // Al cambiar de categoría los accesos se mantienen.
  const [guardada, setSeleccion] = useState(() => seleccionInicial(empresaId))
  const seleccion = guardada.base === empresaId ? guardada : seleccionInicial(empresaId)
  if (guardada.base !== empresaId) setSeleccion(seleccion)
  const { categoria, inactivos, stockBajo } = seleccion
  const filtro = filtroDe(inactivos, stockBajo)
  const cambiarSeleccion = (cambio: Partial<Seleccion>) => setSeleccion({ ...seleccion, ...cambio })
  const [textoBusqueda, setTextoBusqueda] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [orden, setOrden] = useState<OrdenPorCategoria>('vendidos')
  const [direccion, setDireccion] = useState<DireccionOrden>('desc')
  // Los contadores guardan la consulta a la que responden: nunca se muestran los de otra tienda o categoría.
  const [contadoresDe, setContadores] = useState<{ clave: string; datos: ContadoresPorCategoria } | null>(null)
  const [tandas, setTandas] = useState<Tandas>({ clave: '', filas: SIN_FILAS, desde: 0, hayMas: false, cargando: true, error: null })
  const peticion = useRef(0)
  const peticionContadores = useRef(0)

  useEffect(() => {
    const espera = setTimeout(() => setBusqueda(textoBusqueda), ESPERA_BUSQUEDA_MS)
    return () => clearTimeout(espera)
  }, [textoBusqueda])

  const consulta = useMemo<ConsultaPorCategoria>(
    () => ({ empresaId, categoria, filtro, busqueda, orden, direccion }),
    [empresaId, categoria, filtro, busqueda, orden, direccion],
  )
  const clave = JSON.stringify(consulta)

  const cargarPrimera = useCallback(async () => {
    const mia = ++peticion.current
    setTandas({ clave, filas: SIN_FILAS, desde: 0, hayMas: false, cargando: true, error: null })
    try {
      const filas = await listarPorCategoria(supabaseClient, consulta, 0)
      if (mia !== peticion.current) return
      setTandas({ clave, filas, desde: filas.length, hayMas: filas.length === TAMANO_TANDA_POR_CATEGORIA, cargando: false, error: null })
    } catch (error) {
      console.error('No pudimos cargar los productos por categoría.', error)
      if (mia === peticion.current) setTandas({ clave, filas: SIN_FILAS, desde: 0, hayMas: false, cargando: false, error: 'primera' })
    }
  }, [clave, consulta])

  useEffect(() => {
    void cargarPrimera()
  }, [cargarPrimera])

  const cargarMas = useCallback(async () => {
    if (tandas.clave !== clave || tandas.cargando || !tandas.hayMas) return
    const mia = ++peticion.current
    const { filas: previas, desde } = tandas
    setTandas((actual) => ({ ...actual, cargando: true, error: null }))
    try {
      const nuevas = await listarPorCategoria(supabaseClient, consulta, desde)
      if (mia !== peticion.current) return
      // Si el orden cambió entre tandas (ventas o altas mientras tanto), una fila puede volver a llegar: no se repite.
      const vistas = new Set(previas.map((fila) => fila.producto_id))
      const filas = [...previas, ...nuevas.filter((fila) => !vistas.has(fila.producto_id))]
      setTandas({ clave, filas, desde: desde + nuevas.length, hayMas: nuevas.length === TAMANO_TANDA_POR_CATEGORIA, cargando: false, error: null })
    } catch (error) {
      console.error('No pudimos cargar más productos.', error)
      if (mia === peticion.current) setTandas({ clave, filas: previas, desde, hayMas: true, cargando: false, error: 'mas' })
    }
  }, [clave, consulta, tandas])

  // Los contadores no dependen de los accesos ni del orden: son los de la categoría y la tienda.
  const claveContadores = JSON.stringify({ empresaId, categoria, busqueda })
  useEffect(() => {
    const mia = ++peticionContadores.current
    setContadores(null)
    contarPorCategoria(supabaseClient, { empresaId, categoria, busqueda })
      .then((datos) => { if (mia === peticionContadores.current) setContadores({ clave: claveContadores, datos }) })
      .catch((error) => {
        console.error('No pudimos calcular los contadores de la categoría.', error)
        if (mia === peticionContadores.current) setContadores(null)
      })
  }, [empresaId, categoria, busqueda, claveContadores])

  const contadores = contadoresDe?.clave === claveContadores ? contadoresDe.datos : null
  // Hasta que arranque el pedido de la consulta nueva no se dibujan las filas de la anterior.
  const vigentes: Tandas = tandas.clave === clave ? tandas : { clave, filas: SIN_FILAS, desde: 0, hayMas: false, cargando: true, error: null }
  const hayTomado = vigentes.filas.some((fila) => fila.tomado > 0)
  const hayFiltros = busqueda.trim() !== '' || filtro !== 'todos' || categoria.tipo !== 'todas'
  const cambiarOrden = (valor: OrdenPorCategoria) => {
    setOrden(valor)
    setDireccion(OPCIONES_ORDEN.find((opcion) => opcion.valor === valor)?.direccion ?? 'asc')
  }
  // La cantidad es la de lo que se está listando (el prototipo no la dibuja): con los accesos marcados, la de esos accesos.
  const cantidad = contadores
    ? { todos: contadores.total, inactivos: contadores.inactivos, stock_bajo: contadores.stock_bajo, inactivos_stock_bajo: 0 }[filtro]
    : null
  const sufijo = (n: number | undefined) => (n === undefined ? '' : ` · ${n}`)

  return (
    <Stack spacing={1.75}>
      <FiltroEmpresa
        variante="desplegable"
        empresas={empresas}
        valor={empresaId}
        onCambiar={elegirEmpresa}
        cargando={cargandoEmpresas}
        hayError={errorEmpresas}
      />
      <ToggleButtonGroup
        exclusive
        size="small"
        aria-label="Categoría"
        value={aValorCategoria(categoria)}
        onChange={(_, valor: string | null) => { if (valor) cambiarSeleccion({ categoria: aCategoria(valor) }) }}
        sx={{ flexWrap: 'wrap', rowGap: 1, columnGap: 1 }}
      >
        <ToggleButton value={VALOR_TODAS}>Todas las categorías</ToggleButton>
        {opcionesCategoria.filter((opcion) => chips?.ids?.has(opcion.id)).map((opcion) => <ToggleButton key={opcion.id} value={opcion.id}>{opcion.ruta}</ToggleButton>)}
        {chips?.ids?.has(null) ? <ToggleButton value={VALOR_SIN_CATEGORIA}>Sin categoría</ToggleButton> : null}
      </ToggleButtonGroup>
      {cargandoCategorias || chips === null ? <Typography variant="xs">Cargando categorías…</Typography> : null}
      {errorChips ? <Typography variant="xs" color="error">No pudimos cargar las categorías.</Typography> : null}
      {hayTomado ? (
        <Alert severity="info">Hay unidades tomadas: son ventas «a pedido» que esperan mercadería y no están disponibles para vender.</Alert>
      ) : null}
      <ContenedorSeccion>
        <Stack spacing={2}>
          <Stack direction="row" spacing={1.25} useFlexGap flexWrap="wrap" alignItems="center">
            <ToggleButton size="small" value="inactivos" selected={inactivos} onChange={() => cambiarSeleccion({ inactivos: !inactivos })}>
              {`Inactivos${sufijo(contadores?.inactivos)}`}
            </ToggleButton>
            <ToggleButton size="small" value="stock_bajo" selected={stockBajo} onChange={() => cambiarSeleccion({ stockBajo: !stockBajo })}>
              {`Stock bajo${sufijo(contadores?.stock_bajo)}`}
            </ToggleButton>
            <TextField
              size="small"
              label="Buscar producto o código"
              value={textoBusqueda}
              onChange={(evento) => setTextoBusqueda(evento.target.value)}
              slotProps={{ htmlInput: { maxLength: 100 } }}
              sx={{ minWidth: { xs: '100%', sm: 300 } }}
            />
            <Stack direction="row" spacing={1.25} useFlexGap flexWrap="wrap" alignItems="center" sx={{ ml: 'auto', maxWidth: '100%' }}>
              <Typography component="span" variant="s" sx={{ fontWeight: tokens.tipografia.pesoEnfasis }}>Ordenar por</Typography>
              <ControlSegmentado etiqueta="Ordenar por" valor={orden} opciones={OPCIONES_ORDEN} onCambiar={cambiarOrden} />
            </Stack>
          </Stack>
          {cantidad !== null ? <Typography variant="xs">{`${cantidad} ${cantidad === 1 ? 'producto' : 'productos'}`}</Typography> : null}
          {vigentes.error === 'primera' ? (
            <EstadoError descripcion="No pudimos cargar los productos." reintentar={() => void cargarPrimera()} />
          ) : vigentes.cargando && vigentes.filas.length === 0 ? (
            <EstadoCargaPagina />
          ) : vigentes.filas.length === 0 ? (
            <EstadoVacio titulo={hayFiltros ? 'No hay productos con esos filtros.' : 'Todavía no hay productos en esta tienda.'} />
          ) : (
            <ContenidoAdaptable
              items={vigentes.filas}
              columnas={columnas}
              obtenerClave={(fila) => fila.producto_id}
              etiquetaTabla="Productos por categoría"
            />
          )}
          <CargaInfinita
            hayMas={vigentes.hayMas}
            cargando={vigentes.cargando && vigentes.filas.length > 0}
            hayError={vigentes.error === 'mas'}
            onCargarMas={() => void cargarMas()}
            mostrarFin={vigentes.filas.length > 0}
            cargados={vigentes.filas.length}
          />
        </Stack>
      </ContenedorSeccion>
      <Alert severity="info" icon={false}>Disponible = stock real menos lo tomado.</Alert>
    </Stack>
  )
}
