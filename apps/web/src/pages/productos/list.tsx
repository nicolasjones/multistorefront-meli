import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router'
import { Alert, Box, Button, Checkbox, Chip, Snackbar, Stack, Tooltip, Typography } from '@mui/material'
import { useEsAdministrador } from '../../hooks/useEsAdministrador'
import { useNivelSeccion } from '../../hooks/useNivelSeccion'
import { useFiltroPorEmpresaActiva } from '../../hooks/useFiltroPorEmpresaActiva'
import { useCategorias } from '../../hooks/useCategorias'
import { useCapacidadesPrecios } from '../../hooks/useCapacidadesPrecios'
import { MOTIVO_PRECIOS_MASIVOS_SIN_TIENDAS } from '../../lib/capacidadesPrecios'
import { useSeleccionProductos } from '../../hooks/useSeleccionProductos'
import { useCompatibles } from '../../hooks/useCompatibles'
import { supabaseClient } from '../../lib/supabase'
import { PARAMETRO_DUPLICAR } from '../../lib/duplicarProducto'
import { firmarImagenes } from '../../lib/productoImagenes'
import {
  CONSULTA_INICIAL,
  consultarCostos,
  agruparCompatibles,
  consultarPrecios,
  formatearPrecioListado,
  type PrecioListado,
  consultarProductos,
  expandirCompatibles,
  formatearCosto,
  margenListado,
  gananciaListado,
  estaBajoMinimo,
  hayFiltrosActivos,
  type ColumnaOrdenProducto,
  type ConsultaProductos,
  type FilaProductoListado,
} from '../../lib/productosListado'
import { BarraSeleccion } from '../../components/productos/BarraSeleccion'
import { CambiarEstadoProducto } from '../../components/productos/CambiarEstadoProducto'
import { DialogoExportarProductos } from '../../components/productos/DialogoExportarProductos'
import { FiltrosListado } from '../../components/productos/FiltrosListado'
import { VistaPorCategoria } from '../../components/productos/VistaPorCategoria'
import { VistaDescuentosPorCantidad } from '../../components/productos/VistaDescuentosPorCantidad'
import { VistaPreciosCalculados } from '../../components/productos/VistaPreciosCalculados'
import { ControlSegmentado } from '../../components/base/ControlSegmentado'

// El popup de alta/edición trae el formulario completo: se carga recién al abrirlo.
const DialogoProducto = lazy(() => import('../../components/productos/DialogoProducto').then((modulo) => ({ default: modulo.DialogoProducto })))
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../../components/estados/EstadosPagina'
import { EncabezadoPagina } from '../../components/pagina/EncabezadoPagina'
import { ContenedorSeccion } from '../../components/pagina/ContenedorSeccion'
import { CargaInfinita } from '../../components/pagina/CargaInfinita'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../../components/pagina/ContenidoAdaptable'
import { ContextoOrganizacionActiva } from '../../components/pagina/ContextoOrganizacionActiva'
import { EtiquetaEstado } from '../../components/base/EtiquetaEstado'
import { MiniaturaProducto } from '../../components/base/MiniaturaProducto'
import { infoDisponibilidad } from '../../lib/productos'
import { formatearMargen } from '../../lib/precios'
import { formatearNumeroImporte } from '../../lib/formatoImporte'
import { tokens } from '../../tema/tokens'

// Diálogos de la edición masiva (F-CAT-12): carga diferida, no pesan en el recorrido principal del listado.
const MoverCategoriaDialog = lazy(() => import('../../components/productos/MoverCategoriaDialog').then((m) => ({ default: m.MoverCategoriaDialog })))
const CambiarEstadoDialog = lazy(() => import('../../components/productos/CambiarEstadoDialog').then((m) => ({ default: m.CambiarEstadoDialog })))
const CambiarEmpresasDialog = lazy(() => import('../../components/productos/CambiarEmpresasDialog').then((m) => ({ default: m.CambiarEmpresasDialog })))

type DialogoMasivo = 'categoria' | 'estado' | 'empresas'

const ESPERA_BUSQUEDA_MS = 300
const COLUMNAS_ORDENABLES: ReadonlyArray<ColumnaOrdenProducto> = ['nombre', 'sku', 'activo']

type FilaProducto = FilaProductoListado & { imagen_url?: string | null }

// Costo (F-CAT-16) y Margen solo se muestran con acceso a Rentabilidad: el margen deja deducir el costo.
const SIN_DATO = '—'

// «Precio»: siempre en pesos; si el producto está en USD, pesos a la última cotización y el USD entre paréntesis.
const columnaPrecio = (precios: ReadonlyMap<string, PrecioListado>): ColumnaAdaptable<FilaProducto> => ({
  clave: 'precio',
  encabezado: 'Precio',
  align: 'right',
  render: (producto) => {
    const precio = precios.get(producto.id)
    return <Typography variant="b" color={precio === undefined ? 'text.secondary' : undefined}>{formatearPrecioListado(precio)}</Typography>
  },
})

type EmpresaListado = { id: string; nombre: string }

// «Visible en» (F-CAT-07, FR-012): un chip por empresa, relleno si la vende y en contorno si no.
// `role="img"` + `aria-label` dicen el estado a los lectores de pantalla (no depende solo del relleno).
const columnaVisibleEn = (empresas: ReadonlyArray<EmpresaListado>): ColumnaAdaptable<FilaProducto> => ({
  clave: 'visible_en',
  encabezado: 'Visible en',
  render: (producto) =>
    empresas.length === 0 ? (
      <Typography variant="b" color="text.secondary">{SIN_DATO}</Typography>
    ) : (
      <Stack direction="row" spacing={0.5} useFlexGap flexWrap="wrap">
        {empresas.map((empresa) => {
          const vende = producto.empresa_ids.includes(empresa.id)
          return (
            <Chip
              key={empresa.id}
              size="small"
              label={empresa.nombre}
              color={vende ? 'primary' : 'default'}
              variant={vende ? 'filled' : 'outlined'}
              role="img"
              aria-label={`${empresa.nombre}: ${vende ? 'se vende' : 'no se vende'}`}
            />
          )
        })}
      </Stack>
    ),
})

// «Costo» (F-CAT-16, FR-002): sin acceso a Rentabilidad la columna no existe; con acceso muestra el costo
// de cada producto de la página («—» si no tiene cargado o mientras llega).
const columnaCosto = (costos: ReadonlyMap<string, number | string>): ColumnaAdaptable<FilaProducto> => ({
  clave: 'costo',
  encabezado: 'Costo',
  align: 'right',
  render: (producto) => {
    const costo = costos.get(producto.id)
    return <Typography variant="b" color={costo === undefined ? 'text.secondary' : undefined}>{formatearCosto(costo)}</Typography>
  },
})

// «Margen»: (precio − costo) / precio de cada producto de la página; «—» si falta el precio o el costo.
const columnaMargen = (precios: ReadonlyMap<string, PrecioListado>): ColumnaAdaptable<FilaProducto> => ({
  clave: 'margen',
  encabezado: 'Margen',
  align: 'right',
  render: (producto) => {
    const margen = margenListado(precios.get(producto.id))
    return (
      <Tooltip title="Estimado: (precio de lista − costo) / precio de lista, en pesos. No incluye impuestos ni descuentos.">
        <Typography variant="b" color={margen === null ? 'text.secondary' : undefined}>{formatearMargen(margen)}</Typography>
      </Tooltip>
    )
  },
})

// «Ganancia sobre el costo» (MSF-1090, D22): la de la empresa elegida o, con «Todas», la peor; con la marca «Bajo el mínimo» si queda bajo el
// mínimo de margen. Los datos vienen de la vista con la compuerta `rentabilidad` en el servidor; «—» si no se puede evaluar.
const columnaGanancia = (empresaId: string | null): ColumnaAdaptable<FilaProducto> => ({
  clave: 'ganancia',
  encabezado: 'Ganancia sobre el costo',
  align: 'right',
  render: (producto) => {
    const ganancia = gananciaListado(producto, empresaId)
    return (
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'flex-end' }}>
        {estaBajoMinimo(producto, empresaId) ? <Chip size="small" color="warning" label="Bajo el mínimo" /> : null}
        <Typography variant="b" color={ganancia === null ? 'text.secondary' : undefined}>{ganancia === null ? SIN_DATO : `${formatearNumeroImporte(ganancia, { centavos: 'siempre' })} %`}</Typography>
      </Stack>
    )
  },
})

// «Compatible con» (F-CAT-09, FR-004): cada valor es una etiqueta; sin valores no se muestra nada.
const etiquetasCompatible = (producto: FilaProducto) => {
  const valores = producto.compatible_con ?? []
  if (valores.length === 0) return null
  return (
    <Stack direction="row" spacing={0.5} useFlexGap flexWrap="wrap" role="list" aria-label="Compatible con">
      {valores.map((valor) => <Chip key={valor} size="small" variant="outlined" label={valor} role="listitem" />)}
    </Stack>
  )
}

const columnasBase: ColumnaAdaptable<FilaProducto>[] = [
  {
    clave: 'nombre',
    encabezado: 'Producto',
    ordenable: true,
    render: (producto) => (
      <Stack direction="row" spacing={1.5} alignItems="center">
        <MiniaturaProducto alt="" src={producto.imagen_url} />
        <Stack spacing={0}>
          <Typography variant="b" sx={{ fontWeight: tokens.tipografia.pesoEnfasis, overflowWrap: 'anywhere' }}>{producto.nombre}</Typography>
          <Typography variant="xs">{producto.sku ?? SIN_DATO}</Typography>
          {etiquetasCompatible(producto)}
        </Stack>
      </Stack>
    ),
  },
  {
    // F-CAT-17 (FR-009): etiqueta de disponibilidad, derivada en la base. La cantidad numérica queda fuera de esta historia.
    clave: 'stock',
    encabezado: 'Stock',
    render: (producto) => {
      const info = infoDisponibilidad(producto.disponibilidad)
      return info ? <EtiquetaEstado texto={info.etiqueta} variante={info.variante} /> : <Typography variant="b" color="text.secondary">{SIN_DATO}</Typography>
    },
  },
  {
    clave: 'categoria',
    encabezado: 'Categoría',
    render: (producto) => <Typography variant="b" sx={{ overflowWrap: 'anywhere' }} color={producto.categoria_ruta ? undefined : 'text.secondary'}>{producto.categoria_ruta ?? SIN_DATO}</Typography>,
  },
]

const columnaEstado: ColumnaAdaptable<FilaProducto> = {
    clave: 'activo',
    encabezado: 'Estado',
    ordenable: true,
    render: (producto) => <EtiquetaEstado texto={producto.activo ? 'Activo' : 'Inactivo'} variante={producto.activo ? 'exito' : 'neutral'} />,
}

// Listado de productos (F-CAT-01, FR-001…FR-008): búsqueda por nombre, SKU o código de barras, filtro Todos/Inactivos,
// orden por Producto/SKU/Estado y paginación, todo en el servidor sobre `v_productos_listado`.
// «Editar» y activar/desactivar solo para quien tiene edición en Productos; la autoridad es RLS.
function ListadoProductos({ selectorVista }: { selectorVista: ReactNode }) {
  const { nivel, isLoading: verificandoPermiso } = useNivelSeccion('productos')
  const puedeEditar = !verificandoPermiso && nivel === 'edicion'
  // MSF-363: «Actualizar precios» solo existe con la bandera `precios_masivos` encendida (apagada por defecto) y exige
  // edición de productos en todas las tiendas accesibles; sin eso el botón queda deshabilitado con el motivo.
  const { capacidades: capacidadesPrecios, cargando: cargandoCapacidades } = useCapacidadesPrecios()
  const navigate = useNavigate()
  const { esAdministrador } = useEsAdministrador()
  // Filtro de tienda (F-CAT-07, FR-013): sigue a la empresa activa de la barra superior y se resuelve
  // en el servidor; elegir otra tienda acá no cambia la empresa activa persistida.
  const { empresas, valor: empresaId, cambiar: elegirEmpresa, hayError: errorEmpresas } = useFiltroPorEmpresaActiva()
  // undefined = cerrado, null = producto nuevo, id = editar ese producto.
  const [productoEnDialogo, setProductoEnDialogo] = useState<string | null | undefined>(undefined)
  // «Bajo el mínimo» puede venir de la alerta de Inicio (`?bajo_minimo=1`, MSF-1090); solo se aplica con `rentabilidad`.
  const [parametros] = useSearchParams()
  const [consultaBase, setConsulta] = useState<ConsultaProductos>(() => ({ ...CONSULTA_INICIAL, bajoMinimo: parametros.get('bajo_minimo') === '1' }))
  // Exportar (F-CAT-11, FR-201): solo el Administrador; el diálogo y el aviso de resultado viven acá.
  const [exportando, setExportando] = useState(false)
  const [avisoExportacion, setAvisoExportacion] = useState<{ severidad: 'success' | 'info' | 'warning'; texto: string } | null>(null)
  // Al cambiar la tienda (desde acá o desde la barra superior) se vuelve a la página 1.
  const [empresaPrevia, setEmpresaPrevia] = useState(empresaId)
  if (empresaPrevia !== empresaId) {
    setEmpresaPrevia(empresaId)
    // FR-209 (Principio VIII): un diálogo de exportación abierto no mezcla empresas; se cierra con aviso.
    if (exportando) {
      setExportando(false)
      setAvisoExportacion({ severidad: 'info', texto: 'Cambiaste de empresa: se cerró la exportación. Volvé a abrirla para exportar con la empresa nueva.' })
    }
    setConsulta((actual) => ({ ...actual, pagina: 1 }))
  }
  const { categorias, isLoading: cargandoCategorias, isError: errorCategorias } = useCategorias()
  // Si la categoría filtrada ya no existe (se eliminó), el filtro se descarta: el selector y la consulta no se desfasan.
  const categoriaId = !cargandoCategorias && !errorCategorias && consultaBase.categoriaId && !categorias.some((c) => c.id === consultaBase.categoriaId) ? null : consultaBase.categoriaId
  // «Compatible con» (F-CAT-09): los valores se recargan al cambiar de empresa (FR-007). Las claves elegidas que
  // ya no existen se descartan; al servidor van todas las variantes de mayúsculas de las claves vigentes.
  const { valores: valoresCompatibles, cargando: cargandoCompatibles, hayError: errorCompatibles } = useCompatibles(empresaId)
  const gruposCompatibles = useMemo(() => agruparCompatibles(valoresCompatibles), [valoresCompatibles])
  const clavesCompatibles = cargandoCompatibles
    ? consultaBase.compatibles
    : consultaBase.compatibles.filter((clave) => gruposCompatibles.some((g) => g.clave === clave))
  const variantes = cargandoCompatibles ? clavesCompatibles : expandirCompatibles(clavesCompatibles, gruposCompatibles)
  // Identidad estable mientras el contenido no cambia: evita consultar de nuevo por un arreglo equivalente.
  const variantesClave = JSON.stringify(variantes)
  const variantesCompatibles = useMemo(() => variantes, [variantesClave])
  // Costo, margen y reportes de margen (MSF-1090): solo con `rentabilidad` ≥ lectura; el servidor aplica la misma compuerta.
  const { nivel: nivelRentabilidad, isLoading: cargandoRentabilidad } = useNivelSeccion('rentabilidad')
  const veCosto = !cargandoRentabilidad && (nivelRentabilidad === 'lectura' || nivelRentabilidad === 'edicion')
  const { nivel: nivelStock, isLoading: cargandoStock } = useNivelSeccion('stock')
  // El estado de stock lo calcula la base solo para quien ve Stock (RLS de las existencias): sin acceso no se ofrece el filtro.
  const veStock = !cargandoStock && (nivelStock === 'lectura' || nivelStock === 'edicion')
  const consulta = useMemo<ConsultaProductos>(
    () => ({ ...consultaBase, empresaId, categoriaId, compatibles: variantesCompatibles, stockBajo: consultaBase.stockBajo && veStock, bajoMinimo: consultaBase.bajoMinimo && veCosto, conMargen: veCosto }),
    [consultaBase, empresaId, categoriaId, variantesCompatibles, veStock, veCosto],
  )
  const [costos, setCostos] = useState<ReadonlyMap<string, number | string>>(new Map())
  const [precios, setPrecios] = useState<ReadonlyMap<string, PrecioListado>>(new Map())
  const [textoEscrito, setTextoEscrito] = useState('')
  const [filas, setFilas] = useState<FilaProducto[] | null>(null)
  const [total, setTotal] = useState(0)
  const [hayError, setHayError] = useState(false)
  const [errorEstado, setErrorEstado] = useState<string | null>(null)
  const [falloCostos, setFalloCostos] = useState(false)
  const [falloPrecios, setFalloPrecios] = useState(false)
  // Carga infinita: la página 1 reemplaza la lista y las siguientes se suman; `cargandoMas`/`errorMas` son solo de la tanda.
  const [cargandoMas, setCargandoMas] = useState(false)
  const [errorMas, setErrorMas] = useState(false)
  const ultimaPeticion = useRef(0)
  const mostradas = useRef(0)

  // Edición masiva (F-CAT-12): la selección y el diálogo viven mientras no cambie nada de lo que define la
  // lista (empresa activa, filtros, búsqueda u orden); si cambia, se descartan (Principio VIII).
  const contextoLista = JSON.stringify({ ...consulta, pagina: 0 })
  const idsVisibles = useMemo(() => (filas ?? []).map((fila) => fila.id), [filas])
  const { ids: idsMarcados, cantidad: cantidadMarcados, todosMarcados, alternar, alternarTodos, limpiar: limpiarSeleccion } =
    useSeleccionProductos(contextoLista, idsVisibles)
  const [dialogo, setDialogo] = useState<DialogoMasivo | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [contextoPrevio, setContextoPrevio] = useState(contextoLista)
  if (contextoPrevio !== contextoLista) {
    setContextoPrevio(contextoLista)
    if (dialogo !== null) {
      setDialogo(null)
      setAviso('Cerramos el cambio masivo porque la lista cambió. Volvé a elegir los productos.')
    }
  }
  const idsSeleccionados = useMemo(() => [...idsMarcados], [idsMarcados])

  const columnas = useMemo(() => {
    const [producto, ...resto] = columnasBase
    const columnaSeleccion: ColumnaAdaptable<FilaProducto> = {
      clave: 'seleccion',
      // Sin texto visible: el «Seleccionar todos» va en el encabezado de esta columna (como el prototipo).
      encabezado: '',
      render: (fila) => (
        <Checkbox
          checked={idsMarcados.has(fila.id)}
          onChange={() => alternar(fila.id)}
          slotProps={{ input: { 'aria-label': 'Seleccionar producto' } }}
        />
      ),
    }
    return [
      ...(puedeEditar ? [columnaSeleccion] : []),
      producto,
      columnaPrecio(precios),
      ...(veCosto ? [columnaCosto(costos), columnaMargen(precios), columnaGanancia(empresaId)] : []),
      ...resto,
      columnaVisibleEn(empresas),
      columnaEstado,
    ]
  }, [empresas, empresaId, veCosto, costos, precios, puedeEditar, idsMarcados, alternar])

  // Espera de tipeo: el texto se aplica a la consulta tras una pausa y vuelve a la página 1.
  useEffect(() => {
    const espera = setTimeout(() => {
      setConsulta((actual) => (actual.texto === textoEscrito ? actual : { ...actual, texto: textoEscrito, pagina: 1 }))
    }, ESPERA_BUSQUEDA_MS)
    return () => clearTimeout(espera)
  }, [textoEscrito])

  // Enter (lector de códigos de barras): aplica el texto ya, sin la espera de tipeo. El campo no se
  // desmonta, así que conserva el foco para el siguiente escaneo.
  const buscarYa = () => setConsulta((actual) => (actual.texto === textoEscrito ? actual : { ...actual, texto: textoEscrito, pagina: 1 }))

  const cargar = useCallback(async () => {
    const peticion = ++ultimaPeticion.current
    setHayError(false)
    setFalloCostos(false)
    setFalloPrecios(false)
    setErrorMas(false)
    const esTandaSiguiente = consulta.pagina > 1
    setCargandoMas(esTandaSiguiente)
    try {
      const resultado = await consultarProductos(supabaseClient, consulta)
      if (peticion !== ultimaPeticion.current) return
      // Una tanda siguiente vacía (se borraron productos mientras tanto): no hay más, sin tocar lo ya mostrado.
      if (resultado.filas.length === 0 && esTandaSiguiente) {
        setTotal((anterior) => Math.min(anterior, mostradas.current))
        setCargandoMas(false)
        return
      }
      // Las imágenes viven en un bucket privado: se firman las del conjunto visible. Si falla la
      // firma, el listado se muestra igual con la miniatura vacía.
      const conRuta = resultado.filas.filter((fila) => fila.imagen_ruta)
      const firmadas = await firmarImagenes(
        supabaseClient,
        conRuta.map((fila) => ({ id: fila.id, posicion: 1, ruta: fila.imagen_ruta as string })),
      )
      if (peticion !== ultimaPeticion.current) return
      const urls = new Map(firmadas.map((imagen) => [imagen.id, imagen.url]))
      // Costo (F-CAT-16): segunda consulta por los ids de la página, solo con acceso a Rentabilidad.
      // Si falla, el listado se muestra igual con «—» en Costo y un aviso, para no confundirlo con «sin costo».
      let costosPagina = new Map<string, number | string>()
      if (veCosto) {
        try {
          costosPagina = await consultarCostos(supabaseClient, resultado.filas.map((fila) => fila.id))
        } catch (errorCosto) {
          console.error('No pudimos cargar los costos de los productos.', errorCosto)
          setFalloCostos(true)
        }
        if (peticion !== ultimaPeticion.current) return
      }
      // Precio (F-PRE-01): segunda consulta por los ids de la página. Si falla, «—» en Precio y un aviso.
      let preciosPagina = new Map<string, PrecioListado>()
      try {
        preciosPagina = await consultarPrecios(supabaseClient, resultado.filas.map((fila) => fila.id))
      } catch (errorPrecio) {
        console.error('No pudimos cargar los precios de los productos.', errorPrecio)
        setFalloPrecios(true)
      }
      if (peticion !== ultimaPeticion.current) return
      const nuevas = resultado.filas.map((fila) => ({ ...fila, imagen_url: urls.get(fila.id) ?? null }))
      setPrecios((anterior) => (esTandaSiguiente ? new Map([...anterior, ...preciosPagina]) : preciosPagina))
      setCostos((anterior) => (esTandaSiguiente ? new Map([...anterior, ...costosPagina]) : costosPagina))
      setFilas((anterior) => (esTandaSiguiente && anterior ? [...anterior, ...nuevas] : nuevas))
      setTotal(resultado.total)
      setCargandoMas(false)
    } catch (error) {
      console.error('No pudimos cargar los productos.', error)
      if (peticion === ultimaPeticion.current) {
        setCargandoMas(false)
        // Una tanda siguiente que falla no tira abajo lo ya cargado: error y «Reintentar» al pie.
        if (esTandaSiguiente) setErrorMas(true)
        else setHayError(true)
      }
    }
  }, [consulta, veCosto])

  useEffect(() => {
    if (cargandoRentabilidad) return
    void cargar()
  }, [cargar, cargandoRentabilidad])

  mostradas.current = filas?.length ?? 0
  const hayMas = filas !== null && filas.length < total
  const cargarMas = () => {
    if (cargandoMas) return
    if (errorMas) {
      void cargar()
      return
    }
    setConsulta((actual) => ({ ...actual, pagina: actual.pagina + 1 }))
  }
  // Cambiar el estado de un producto recarga la lista desde el principio (no se mezcla con las tandas ya sumadas).
  const recargarDesdeElPrincipio = () => {
    if (consulta.pagina === 1) void cargar()
    else setConsulta((actual) => ({ ...actual, pagina: 1 }))
  }

  const terminarMasivo = (mensaje: string) => {
    setDialogo(null)
    limpiarSeleccion()
    setAviso(mensaje)
    recargarDesdeElPrincipio()
  }

  const hayFiltros = hayFiltrosActivos(consulta) || textoEscrito.trim() !== ''
  const limpiar = () => {
    setTextoEscrito('')
    setConsulta(CONSULTA_INICIAL)
    elegirEmpresa(null)
  }
  const ordenar = (clave: string) => {
    if (!COLUMNAS_ORDENABLES.includes(clave as ColumnaOrdenProducto)) return
    setConsulta((actual) => ({
      ...actual,
      columnaOrden: clave as ColumnaOrdenProducto,
      direccion: actual.columnaOrden === clave && actual.direccion === 'asc' ? 'desc' : 'asc',
      pagina: 1,
    }))
  }

  const catalogoVacio = filas !== null && filas.length === 0 && !hayFiltros

  return (
    <Box>
      {selectorVista}
      <EncabezadoPagina
        titulo="Productos"
        accion={puedeEditar || esAdministrador ? (
          <Stack direction="row" spacing={1}>
            {puedeEditar && !cargandoCapacidades && capacidadesPrecios.preciosMasivos ? (
              capacidadesPrecios.edicionEnTodasLasTiendas ? (
                <Button component={RouterLink} to="/productos/precios-masivos" variant="outlined">Actualizar precios</Button>
              ) : (
                <Tooltip title={MOTIVO_PRECIOS_MASIVOS_SIN_TIENDAS}>
                  {/* El span deja que el tooltip responda aunque el botón esté deshabilitado. */}
                  <span><Button variant="outlined" disabled>Actualizar precios</Button></span>
                </Tooltip>
              )
            ) : null}
            {esAdministrador ? <Button component={RouterLink} to="/productos/carga" variant="outlined">Importar CSV</Button> : null}
            {esAdministrador ? <Button variant="outlined" onClick={() => { setAvisoExportacion(null); setExportando(true) }}>Exportar</Button> : null}
            {puedeEditar ? <Button variant="contained" onClick={() => setProductoEnDialogo(null)}>Nuevo producto</Button> : null}
          </Stack>
        ) : undefined}
        contexto={<ContextoOrganizacionActiva />}
      />
      <ContenedorSeccion>
        <Stack spacing={2}>
          {errorEstado ? <Alert severity="error">{errorEstado}</Alert> : null}
          {avisoExportacion ? <Alert severity={avisoExportacion.severidad} onClose={() => setAvisoExportacion(null)}>{avisoExportacion.texto}</Alert> : null}
          {veCosto && falloCostos && !hayError ? (
            <Alert severity="warning">No pudimos cargar los costos: la columna Costo puede no estar completa.</Alert>
          ) : null}
          {falloPrecios && !hayError ? (
            <Alert severity="warning">No pudimos cargar los precios: la columna Precio puede no estar completa.</Alert>
          ) : null}
          {hayError ? (
            <EstadoError descripcion="No pudimos cargar los productos." reintentar={() => void cargar()} />
          ) : filas === null ? (
            <EstadoCargaPagina />
          ) : catalogoVacio ? (
            <EstadoVacio titulo="Todavía no hay productos cargados." />
          ) : (
            <>
              <FiltrosListado
                texto={textoEscrito}
                onTexto={setTextoEscrito}
                onBuscar={buscarYa}
                estado={consulta.estado}
                onEstado={(estado) => setConsulta((actual) => ({ ...actual, estado, pagina: 1 }))}
                columnaOrden={consulta.columnaOrden}
                direccion={consulta.direccion}
                onOrden={(columnaOrden, direccion) => setConsulta((actual) => ({ ...actual, columnaOrden, direccion, pagina: 1 }))}
                hayFiltros={hayFiltros}
                onLimpiar={limpiar}
                empresas={empresas}
                empresaId={empresaId}
                onEmpresa={(id) => {
                  elegirEmpresa(id)
                  setConsulta((actual) => ({ ...actual, pagina: 1 }))
                }}
                errorEmpresas={errorEmpresas}
                stockBajo={consulta.stockBajo}
                onStockBajo={veStock ? (stockBajo) => setConsulta((actual) => ({ ...actual, stockBajo, pagina: 1 })) : undefined}
                bajoMinimo={consulta.bajoMinimo}
                onBajoMinimo={veCosto ? (bajoMinimo) => setConsulta((actual) => ({ ...actual, bajoMinimo, pagina: 1 })) : undefined}
                categorias={categorias}
                categoriaId={consulta.categoriaId}
                onCategoria={(categoriaId) => setConsulta((actual) => ({ ...actual, categoriaId, pagina: 1 }))}
                disponibilidad={consulta.disponibilidad}
                onDisponibilidad={(disponibilidad) => setConsulta((actual) => ({ ...actual, disponibilidad, pagina: 1 }))}
                grupoCompatibles={gruposCompatibles}
                compatibles={clavesCompatibles}
                onCompatibles={(claves) => setConsulta((actual) => ({ ...actual, compatibles: claves, pagina: 1 }))}
                errorCompatibles={errorCompatibles}
                contador={`${total} ${total === 1 ? 'producto' : 'productos'}`}
                ayuda="El catálogo es compartido: cada producto se publica en las tiendas que elijas. Un producto nuevo no está en ninguna tienda hasta que la marques: para verlo, elegí «Todas las tiendas»."
              />
              {puedeEditar ? (
                <BarraSeleccion
                  cantidad={cantidadMarcados}
                  onMoverCategoria={() => setDialogo('categoria')}
                  onCambiarEstado={() => setDialogo('estado')}
                  onCambiarEmpresas={() => setDialogo('empresas')}
                  onQuitar={limpiarSeleccion}
                />
              ) : null}
              {filas.length === 0 ? (
                <EstadoVacio titulo="No hay productos que coincidan" descripcion="Probá con otra búsqueda o limpiá los filtros." />
              ) : (
                <ContenidoAdaptable
                  items={filas}
                  columnas={columnas}
                  obtenerClave={(producto) => producto.id}
                  etiquetaTabla="Productos"
                  compacta
                  orden={{ clave: consulta.columnaOrden, direccion: consulta.direccion }}
                  alOrdenar={ordenar}
                  seleccionEnCabecera={puedeEditar ? (
                    <Checkbox
                      checked={todosMarcados}
                      indeterminate={!todosMarcados && cantidadMarcados > 0}
                      onChange={alternarTodos}
                      slotProps={{ input: { 'aria-label': 'Seleccionar todos' } }}
                    />
                  ) : undefined}
                  acciones={
                    puedeEditar
                      ? (producto) => (
                          <Stack direction="row" spacing={1} alignItems="center" justifyContent="flex-end" flexWrap="wrap" useFlexGap>
                            <Button onClick={() => setProductoEnDialogo(producto.id)} aria-label={`Editar ${producto.nombre}`}>Editar</Button>
                            <Button onClick={() => navigate(`/productos/create?${PARAMETRO_DUPLICAR}=${encodeURIComponent(producto.id)}`)} aria-label={`Duplicar ${producto.nombre}`}>Duplicar</Button>
                            <CambiarEstadoProducto
                              id={producto.id}
                              nombre={producto.nombre}
                              activo={producto.activo}
                              onCambiado={recargarDesdeElPrincipio}
                              onError={setErrorEstado}
                            />
                          </Stack>
                        )
                      : undefined
                  }
                />
              )}
              <CargaInfinita hayMas={hayMas} cargando={cargandoMas} hayError={errorMas} onCargarMas={cargarMas} mostrarFin={filas.length > 0} />
            </>
          )}
        </Stack>
      </ContenedorSeccion>
      {exportando && esAdministrador ? (
        <DialogoExportarProductos
          consulta={consulta}
          totalFiltrado={total}
          veRentabilidad={veCosto}
          onCerrar={() => setExportando(false)}
          onExportado={(productos, columnas, recortadoA) => {
            setExportando(false)
            const texto = `Exportación CSV lista: ${productos} ${productos === 1 ? 'producto' : 'productos'}, ${columnas} ${columnas === 1 ? 'columna' : 'columnas'}`
            setAvisoExportacion(recortadoA
              ? { severidad: 'warning', texto: `${texto}. El archivo se recortó a los primeros ${recortadoA.toLocaleString('es-AR')} productos: había más con ese filtro. Acotá el filtro para exportar el resto.` }
              : { severidad: 'success', texto })
          }}
        />
      ) : null}
      {productoEnDialogo !== undefined ? (
        <Suspense fallback={null}>
          <DialogoProducto productoId={productoEnDialogo} onCerrar={() => setProductoEnDialogo(undefined)} onGuardado={recargarDesdeElPrincipio} />
        </Suspense>
      ) : null}
      {puedeEditar && dialogo !== null && cantidadMarcados > 0 ? (
        <Suspense fallback={null}>
          {dialogo === 'categoria' ? (
            <MoverCategoriaDialog open ids={idsSeleccionados} categorias={categorias} onCerrar={() => setDialogo(null)} onHecho={terminarMasivo} />
          ) : null}
          {dialogo === 'estado' ? (
            <CambiarEstadoDialog open ids={idsSeleccionados} onCerrar={() => setDialogo(null)} onHecho={terminarMasivo} />
          ) : null}
          {dialogo === 'empresas' ? (
            <CambiarEmpresasDialog
              open
              ids={idsSeleccionados}
              empresas={empresas}
              errorEmpresas={errorEmpresas}
              onCerrar={() => setDialogo(null)}
              onHecho={terminarMasivo}
            />
          ) : null}
        </Suspense>
      ) : null}
      <Snackbar open={aviso !== null} autoHideDuration={6000} onClose={() => setAviso(null)}>
        <Alert severity="info" onClose={() => setAviso(null)}>{aviso}</Alert>
      </Snackbar>
    </Box>
  )
}

type VistaProductos = 'listado' | 'categoria' | 'precios' | 'descuentos'

const VISTAS_TODAS: ReadonlyArray<{ valor: VistaProductos; etiqueta: string }> = [
  { valor: 'listado', etiqueta: 'Listado' },
  { valor: 'categoria', etiqueta: 'Por categoría' },
  { valor: 'precios', etiqueta: 'Precios calculados' },
  { valor: 'descuentos', etiqueta: 'Descuentos por cantidad' },
]

// Productos (F-CAT-01) con selector de vista arriba del título (MSF-1106, F-CAT-19, F-PRE-29): «Listado» (la vista de siempre, la que
// abre por defecto), «Por categoría» (stock real, tomado y disponible por categoría; necesita ver Stock) y «Descuentos por cantidad»
// (una fila por producto y una columna por concepto; solo necesita ver Productos).
export function ProductoList() {
  const [vista, setVista] = useState<VistaProductos>('listado')
  const { nivel: nivelStock, isLoading: cargandoStock } = useNivelSeccion('stock')
  const { nivel: nivelProductos } = useNivelSeccion('productos')
  const { nivel: nivelRentabilidad } = useNivelSeccion('rentabilidad')
  const veStock = nivelStock === 'lectura' || nivelStock === 'edicion'
  const veRentabilidad = nivelRentabilidad === 'lectura' || nivelRentabilidad === 'edicion'
  const vistas = VISTAS_TODAS.filter((v) => (v.valor !== 'categoria' || veStock) && (v.valor !== 'precios' || veRentabilidad))
  // Sin selector mientras se confirma el acceso a Stock: así «Por categoría» no aparece de golpe después de las otras opciones.
  const selector = cargandoStock ? null : (
    <Stack sx={{ mb: 1.75 }}>
      <ControlSegmentado etiqueta="Vista de productos" valor={vista} opciones={vistas} onCambiar={setVista} />
    </Stack>
  )

  if (vista === 'descuentos' || (vista === 'categoria' && veStock) || (vista === 'precios' && veRentabilidad)) {
    return (
      <Box>
        {selector}
        <EncabezadoPagina
          titulo="Productos"
          descripcion={vista === 'categoria' ? 'Stock real, unidades tomadas por pedidos que esperan mercadería y lo que queda para ofrecer.' : undefined}
          contexto={<ContextoOrganizacionActiva />}
        />
        {vista === 'precios' ? (
          <ContenedorSeccion>
            <VistaPreciosCalculados puedeEditar={nivelRentabilidad === 'edicion'} />
          </ContenedorSeccion>
        ) : vista === 'descuentos' ? (
          <ContenedorSeccion>
            <VistaDescuentosPorCantidad soloLectura={nivelProductos !== 'edicion'} />
          </ContenedorSeccion>
        ) : (
          <VistaPorCategoria />
        )}
      </Box>
    )
  }
  return <ListadoProductos selectorVista={selector} />
}
