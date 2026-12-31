import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { useCategorias } from '../../hooks/useCategorias'
import { useFiltroPorEmpresaActiva } from '../../hooks/useFiltroPorEmpresaActiva'
import { useImagenesProductos } from '../../hooks/useImagenesProductos'
import { opcionesCategoriaProducto } from '../../lib/categorias'
import { supabaseClient } from '../../lib/supabase'
import {
  OPCIONES_ORDEN,
  TAMANO_TANDA_POR_CATEGORIA,
  contarPorCategoria,
  listarPorCategoria,
  type CategoriaElegida,
  type ConsultaPorCategoria,
  type ContadoresPorCategoria,
  type DireccionOrden,
  type FilaPorCategoria,
  type FiltroPorCategoria,
  type OrdenPorCategoria,
} from '../../lib/productosPorCategoria'
import { EtiquetaEstado } from '../base/EtiquetaEstado'
import { MiniaturaProducto } from '../base/MiniaturaProducto'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../estados/EstadosPagina'
import { CargaInfinita } from '../pagina/CargaInfinita'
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

const estadoDe = (fila: FilaPorCategoria) => {
  if (!fila.activo) return { texto: 'Inactivo', variante: 'neutral' as const }
  if (fila.estado_stock === 'sin_stock') return { texto: 'Sin stock', variante: 'error' as const }
  if (fila.estado_stock === 'stock_bajo') return { texto: 'Stock bajo', variante: 'aviso' as const }
  return { texto: 'Activo', variante: 'exito' as const }
}

const columnas = (imagenes: ReadonlyMap<string, string>): Array<ColumnaAdaptable<FilaPorCategoria>> => [
  {
    clave: 'producto',
    encabezado: 'Producto',
    render: (fila) => (
      <Stack direction="row" spacing={1.5} alignItems="center">
        <MiniaturaProducto alt="" src={imagenes.get(fila.producto_id)} />
        <Typography variant="b" sx={{ fontWeight: tokens.tipografia.pesoEnfasis }}>{fila.nombre}</Typography>
      </Stack>
    ),
  },
  { clave: 'sku', encabezado: 'SKU', render: (fila) => <Typography variant="b">{fila.sku ?? SIN_DATO}</Typography> },
  { clave: 'codigo_web', encabezado: 'Código web', render: (fila) => <Typography variant="b">{fila.codigo_web ?? SIN_DATO}</Typography> },
  { clave: 'stock', encabezado: 'Stock real', align: 'right', render: (fila) => <Typography variant="b">{fila.stock}</Typography> },
  { clave: 'tomado', encabezado: 'Tomado', align: 'right', render: (fila) => <Typography variant="b">{fila.tomado}</Typography> },
  { clave: 'disponible', encabezado: 'Disponible', align: 'right', render: (fila) => <Typography variant="b">{fila.disponible}</Typography> },
  { clave: 'vendidos', encabezado: 'Vendidos 30 días', align: 'right', render: (fila) => <Typography variant="b">{fila.vendidos_30d}</Typography> },
  {
    clave: 'estado',
    encabezado: 'Estado',
    render: (fila) => {
      const estado = estadoDe(fila)
      return <EtiquetaEstado texto={estado.texto} variante={estado.variante} />
    },
  },
]

type Tandas = { clave: string; filas: FilaPorCategoria[]; hayMas: boolean; cargando: boolean; error: 'primera' | 'mas' | null }

// Vista «Por categoría» de Productos (F-CAT-19 y F-CAT-20): productos de una categoría (toda su rama) de una tienda o de
// «Todas», con stock real, tomado, disponible y vendidos de 30 días. Carga infinita por tandas desde el servidor.
// Empresa activa: sigue a la de la barra superior; al cambiarla se descarta la categoría elegida, se reinicia la lista
// y se vuelven a pedir los contadores (todas las consultas llevan la empresa en su clave).
export function VistaPorCategoria() {
  const { empresas, valor: empresaId, cambiar: elegirEmpresa, cargando: cargandoEmpresas, hayError: errorEmpresas } = useFiltroPorEmpresaActiva()
  const { categorias, isLoading: cargandoCategorias, isError: errorCategorias } = useCategorias()
  const opcionesCategoria = useMemo(() => opcionesCategoriaProducto(categorias), [categorias])
  // La categoría y el filtro valen para la tienda con la que se eligieron: si la tienda cambia (barra superior o filtro de la
  // pantalla) se descartan, porque la categoría puede no ser visible en la nueva (sin setState dentro de un efecto).
  const [seleccion, setSeleccion] = useState<{ base: string | null; categoria: CategoriaElegida; filtro: FiltroPorCategoria }>({ base: empresaId, categoria: { tipo: 'todas' }, filtro: 'todos' })
  const vigente = seleccion.base === empresaId
  const categoria: CategoriaElegida = vigente ? seleccion.categoria : TODAS_LAS_CATEGORIAS
  const filtro: FiltroPorCategoria = vigente ? seleccion.filtro : 'todos'
  const setCategoria = (nueva: CategoriaElegida) => setSeleccion({ base: empresaId, categoria: nueva, filtro: 'todos' })
  const setFiltro = (nuevo: FiltroPorCategoria) => setSeleccion({ base: empresaId, categoria, filtro: nuevo })
  const [textoBusqueda, setTextoBusqueda] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [orden, setOrden] = useState<OrdenPorCategoria>('producto')
  const [direccion, setDireccion] = useState<DireccionOrden>('asc')
  const [contadores, setContadores] = useState<ContadoresPorCategoria | null>(null)
  const [tandas, setTandas] = useState<Tandas>({ clave: '', filas: SIN_FILAS, hayMas: false, cargando: true, error: null })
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
    setTandas({ clave, filas: SIN_FILAS, hayMas: false, cargando: true, error: null })
    try {
      const filas = await listarPorCategoria(supabaseClient, consulta, 0)
      if (mia !== peticion.current) return
      setTandas({ clave, filas, hayMas: filas.length === TAMANO_TANDA_POR_CATEGORIA, cargando: false, error: null })
    } catch (error) {
      console.error('No pudimos cargar los productos por categoría.', error)
      if (mia === peticion.current) setTandas({ clave, filas: SIN_FILAS, hayMas: false, cargando: false, error: 'primera' })
    }
  }, [clave, consulta])

  useEffect(() => {
    void cargarPrimera()
  }, [cargarPrimera])

  const cargarMas = useCallback(async () => {
    if (tandas.cargando || !tandas.hayMas) return
    const mia = ++peticion.current
    const previas = tandas.filas
    setTandas((actual) => ({ ...actual, cargando: true, error: null }))
    try {
      const nuevas = await listarPorCategoria(supabaseClient, consulta, previas.length)
      if (mia !== peticion.current) return
      setTandas({ clave, filas: [...previas, ...nuevas], hayMas: nuevas.length === TAMANO_TANDA_POR_CATEGORIA, cargando: false, error: null })
    } catch (error) {
      console.error('No pudimos cargar más productos.', error)
      if (mia === peticion.current) setTandas({ clave, filas: previas, hayMas: true, cargando: false, error: 'mas' })
    }
  }, [clave, consulta, tandas])

  // Los contadores no dependen del filtro ni del orden: son los de la categoría y la tienda.
  useEffect(() => {
    const mia = ++peticionContadores.current
    setContadores(null)
    contarPorCategoria(supabaseClient, { empresaId, categoria, busqueda })
      .then((resultado) => { if (mia === peticionContadores.current) setContadores(resultado) })
      .catch((error) => {
        console.error('No pudimos calcular los contadores de la categoría.', error)
        if (mia === peticionContadores.current) setContadores(null)
      })
  }, [empresaId, categoria, busqueda])

  const imagenes = useImagenesProductos(tandas.filas.map((fila) => fila.producto_id))
  const hayTomado = tandas.filas.some((fila) => fila.tomado > 0)
  const hayFiltros = busqueda.trim() !== '' || filtro !== 'todos' || categoria.tipo !== 'todas'
  const cambiarOrden = (valor: OrdenPorCategoria) => {
    setOrden(valor)
    setDireccion(OPCIONES_ORDEN.find((opcion) => opcion.valor === valor)?.direccion ?? 'asc')
  }
  const sufijo = (n: number | undefined) => (n === undefined ? '' : ` · ${n}`)

  return (
    <Stack spacing={2}>
      <FiltroEmpresa
        variante="desplegable"
        empresas={empresas}
        valor={empresaId}
        onCambiar={elegirEmpresa}
        cargando={cargandoEmpresas}
        hayError={errorEmpresas}
      />
      <Stack direction="row" spacing={1.5} useFlexGap flexWrap="wrap" alignItems="center">
        <TextField
          select
          size="small"
          label="Categoría"
          value={aValorCategoria(categoria)}
          onChange={(evento) => setCategoria(aCategoria(evento.target.value))}
          disabled={cargandoCategorias}
          error={errorCategorias}
          helperText={errorCategorias ? 'No pudimos cargar las categorías.' : undefined}
          sx={{ minWidth: { xs: '100%', sm: 280 } }}
        >
          <MenuItem value={VALOR_TODAS}>Todas las categorías</MenuItem>
          <MenuItem value={VALOR_SIN_CATEGORIA}>Sin categoría</MenuItem>
          {opcionesCategoria.map((opcion) => (
            <MenuItem key={opcion.id} value={opcion.id} sx={{ pl: opcion.nivel === 1 ? 4 : opcion.nivel === 2 ? 7 : undefined }}>{opcion.ruta}</MenuItem>
          ))}
        </TextField>
        <TextField
          size="small"
          label="Buscar por nombre, SKU o código web"
          value={textoBusqueda}
          onChange={(evento) => setTextoBusqueda(evento.target.value)}
          slotProps={{ htmlInput: { maxLength: 100 } }}
        />
        <TextField select size="small" label="Ordenar por" value={orden} onChange={(evento) => cambiarOrden(evento.target.value as OrdenPorCategoria)} sx={{ minWidth: 200 }}>
          {OPCIONES_ORDEN.map((opcion) => <MenuItem key={opcion.valor} value={opcion.valor}>{opcion.etiqueta}</MenuItem>)}
        </TextField>
        <ToggleButtonGroup
          exclusive
          size="small"
          aria-label="Filtrar productos de la categoría"
          value={filtro === 'todos' ? null : filtro}
          onChange={(_, valor: FiltroPorCategoria | null) => setFiltro(valor ?? 'todos')}
        >
          <ToggleButton value="inactivos">{`Inactivos${sufijo(contadores?.inactivos)}`}</ToggleButton>
          <ToggleButton value="stock_bajo">{`Stock bajo${sufijo(contadores?.stock_bajo)}`}</ToggleButton>
        </ToggleButtonGroup>
      </Stack>
      <Typography variant="xs">
        {contadores ? `${contadores.total} ${contadores.total === 1 ? 'producto' : 'productos'}. ` : ''}
        Disponible = stock real menos lo tomado.
      </Typography>
      {hayTomado ? (
        <Alert severity="info">Hay unidades tomadas: son ventas «a pedido» que esperan mercadería y no están disponibles para vender.</Alert>
      ) : null}
      {tandas.error === 'primera' ? (
        <EstadoError descripcion="No pudimos cargar los productos." reintentar={() => void cargarPrimera()} />
      ) : tandas.cargando && tandas.filas.length === 0 ? (
        <EstadoCargaPagina />
      ) : tandas.filas.length === 0 ? (
        <EstadoVacio titulo={hayFiltros ? 'No hay productos con esos filtros.' : 'Todavía no hay productos en esta tienda.'} />
      ) : (
        <ContenidoAdaptable
          items={tandas.filas}
          columnas={columnas(imagenes)}
          obtenerClave={(fila) => fila.producto_id}
          etiquetaTabla="Productos por categoría"
        />
      )}
      <CargaInfinita
        hayMas={tandas.hayMas}
        cargando={tandas.cargando && tandas.filas.length > 0}
        hayError={tandas.error === 'mas'}
        onCargarMas={() => void cargarMas()}
        mostrarFin={tandas.filas.length > 0}
        cargados={tandas.filas.length}
      />
    </Stack>
  )
}
