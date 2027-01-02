import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert, Autocomplete, Box, Button, Card, CardContent, Chip, Link, Snackbar, Stack, TextField, Typography,
} from '@mui/material'
import { Link as RouterLink } from 'react-router'
import { avisoCatalogoTruncado, useBuscadorCatalogo } from '../../hooks/useBuscadorCatalogo'
import { supabaseClient } from '../../lib/supabase'
import { TAMANO_PAGINA_INGRESOS, useIngresos, type IngresoFila } from '../../hooks/useIngresos'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../../components/estados/EstadosPagina'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../../components/pagina/ContenidoAdaptable'
import { BarraHerramientas } from '../../components/pagina/BarraHerramientas'
import { FiltroEmpresa } from '../../components/pagina/FiltroEmpresa'
import { useNivelSeccion } from '../../hooks/useNivelSeccion'
import { useOpcionesCompra } from '../../hooks/useOpcionesCompra'
import { useEmpresasAccesibles } from '../../hooks/useEmpresasAccesibles'
import { MiniaturaProducto } from '../base/MiniaturaProducto'
import { renderOpcionProducto } from '../base/OpcionProducto'
import { CargaInfinita } from '../pagina/CargaInfinita'
import { useListadoAcumulado } from '../../hooks/useListadoAcumulado'
import { useImagenesProductos } from '../../hooks/useImagenesProductos'
import { AnularIngresoDialog, type IngresoAAnular } from './AnularIngresoDialog'

type ProveedorOpcion = { id: string; razon_social: string }
type ProductoOpcion = { id: string; nombre: string; sku: string | null }
type OperadorOpcion = { actor_id: string; actor_nombre: string }

const SIN_FILAS: IngresoFila[] = []

const formatearFecha = (fecha: string) => fecha.split('-').reverse().join('/')
const etiquetaProducto = (producto: ProductoOpcion) => (producto.sku ? `${producto.nombre} · ${producto.sku}` : producto.nombre)

type Props = {
  // Cambia cuando se registra un ingreso para volver a leer el historial.
  revision: number
  // Anular mueve stock: quien muestre stock en la misma pantalla tiene que volver a leerlo.
  onAnulado?: () => void
}

// Historial de ingresos (F-PRV-05): filtros por fechas, proveedor, empresa, producto y
// operador; carga infinita sobre la consulta paginada del servidor; estado de anulación visible. La RLS decide qué filas
// ve cada rol; el formulario de alta vive en la misma pantalla.
export function HistorialIngresos({ revision, onAnulado }: Props) {
  const [pagina, setPagina] = useState(1)
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [proveedorId, setProveedorId] = useState('')
  const [aNombreId, setANombreId] = useState('')
  const [productoId, setProductoId] = useState('')
  const [operadorId, setOperadorId] = useState('')

  const [proveedorElegido, setProveedorElegido] = useState<ProveedorOpcion | null>(null)
  const [productoElegido, setProductoElegido] = useState<ProductoOpcion | null>(null)
  const [proveedorAbierto, setProveedorAbierto] = useState(false)
  const [productoAbierto, setProductoAbierto] = useState(false)
  const proveedores = useBuscadorCatalogo<ProveedorOpcion>({
    tabla: 'proveedores', columnas: 'id, razon_social', columnasBusqueda: 'razon_social', orden: 'razon_social', habilitado: proveedorAbierto,
  })
  const productos = useBuscadorCatalogo<ProductoOpcion>({
    tabla: 'productos', columnas: 'id, nombre, sku', columnasBusqueda: 'nombre,sku', orden: 'nombre', habilitado: productoAbierto,
  })
  // «Ver compras de»: empresas y nombres de compra (F-STK-20). Se vuelve a leer al cambiar la empresa activa.
  const opcionesCompra = useOpcionesCompra()
  const { empresas, empresaActivaId, isLoading: cargandoEmpresas } = useEmpresasAccesibles()
  // Nombre de lo elegido: la lista visible cambia con cada búsqueda en el servidor.
  const [nombreElegido, setNombreElegido] = useState<{ id: string; nombre: string } | null>(null)
  const [operadores, setOperadores] = useState<OperadorOpcion[]>([])
  const [errorFiltros, setErrorFiltros] = useState(false)
  const [ingresoAAnular, setIngresoAAnular] = useState<IngresoAAnular | null>(null)
  useEffect(() => { anulandoRef.current = ingresoAAnular !== null }, [ingresoAAnular])
  const [aviso, setAviso] = useState<string | null>(null)
  const anulandoRef = useRef(false)
  const { nivel } = useNivelSeccion('stock')
  const puedeAnular = nivel === 'edicion'

  const { filas, total, hayError, cargando, recargar } = useIngresos({
    desde: desde || null,
    hasta: hasta || null,
    proveedorId: proveedorId || null,
    aNombreId: aNombreId || null,
    productoId: productoId || null,
    operadorId: operadorId || null,
    pagina,
    tamano: TAMANO_PAGINA_INGRESOS,
  })

  useEffect(() => {
    let vigente = true
    void (async () => {
      const respuestaOperadores = await supabaseClient.rpc('operadores_ingresos_mercaderia')
      if (!vigente) return
      if (respuestaOperadores.error) {
        console.error('No pudimos cargar los filtros del historial de ingresos.', { operadores: respuestaOperadores.error })
        setErrorFiltros(true)
        return
      }
      setOperadores((respuestaOperadores.data ?? []) as unknown as OperadorOpcion[])
    })()
    return () => { vigente = false }
  }, [])

  // «Ver compras de» parte de la empresa activa y la sigue al cambiarla; con «Todas mis empresas» queda en «Todas».
  useEffect(() => {
    if (cargandoEmpresas) return
    setANombreId(empresaActivaId ?? '')
    // Un diálogo de anulación abierto se cierra con aviso: nunca anula un ingreso de la empresa anterior.
    if (anulandoRef.current) {
      setIngresoAAnular(null)
      setAviso('Cambiaste de tienda: cerramos la anulación que tenías abierta.')
    }
  }, [empresaActivaId, cargandoEmpresas])

  // Si al cambiar la empresa activa la opción elegida ya no existe en la lista, el filtro vuelve a «Todas». Solo se
  // decide con la lista entera: una búsqueda o el tope de 50 no prueban que haya dejado de existir.
  useEffect(() => {
    if (aNombreId === '' || !opcionesCompra.completa || opcionesCompra.cargando || opcionesCompra.hayError) return
    if (!opcionesCompra.opciones.some((opcion) => opcion.id === aNombreId)) setANombreId('')
  }, [aNombreId, opcionesCompra.opciones, opcionesCompra.completa, opcionesCompra.cargando, opcionesCompra.hayError])

  const listado = useListadoAcumulado({
    items: filas ?? SIN_FILAS, pagina, setPagina, total, cargando,
    reinicio: [desde, hasta, proveedorId, aNombreId, productoId, operadorId],
  })
  const imagenes = useImagenesProductos(listado.filas.map((fila) => fila.producto_id))
  const imagenesOpciones = useImagenesProductos(productos.opciones.map((opcion) => opcion.id))
  const falloTanda = hayError && pagina > 1

  // Lo que cambia filas (un ingreso nuevo, una anulación) recarga desde la primera tanda.
  const recargarDesdeInicio = useCallback(() => {
    if (pagina !== 1) setPagina(1)
    else void recargar()
  }, [pagina, recargar])
  const revisionVista = useRef(revision)
  useEffect(() => {
    if (revisionVista.current === revision) return
    revisionVista.current = revision
    recargarDesdeInicio()
  }, [revision, recargarDesdeInicio])

  const cambiarFiltro = (aplicar: () => void) => {
    aplicar()
    setPagina(1)
  }

  const limpiarFiltros = () => {
    setDesde('')
    setHasta('')
    setProveedorId('')
    setANombreId('')
    setProductoId('')
    setOperadorId('')
    setPagina(1)
  }

  const hayFiltros = Boolean(desde || hasta || proveedorId || aNombreId || productoId || operadorId)

  const columnas: ColumnaAdaptable<IngresoFila>[] = useMemo(() => [
    { clave: 'fecha', encabezado: 'Fecha', render: (fila) => <Typography variant="b">{formatearFecha(fila.fecha)}</Typography> },
    {
      clave: 'producto',
      encabezado: 'Producto',
      render: (fila) => (
        <Stack direction="row" spacing={1.5} alignItems="center">
          <MiniaturaProducto alt="" src={imagenes.get(fila.producto_id)} />
          <Stack spacing={0}>
            <Typography variant="b">{fila.producto_nombre}</Typography>
            <Typography variant="xs">{fila.producto_sku ?? '—'}</Typography>
          </Stack>
        </Stack>
      ),
    },
    { clave: 'cantidad', encabezado: 'Cantidad', align: 'right', render: (fila) => <Typography variant="b">{`+${fila.cantidad}`}</Typography> },
    { clave: 'destino', encabezado: 'Destino', render: (fila) => <Typography variant="b">{fila.destino}</Typography> },
    { clave: 'a_nombre', encabezado: 'A nombre de', render: (fila) => <Chip size="small" label={fila.a_nombre} /> },
    {
      clave: 'proveedor',
      encabezado: 'Proveedor',
      render: (fila) => (
        <Stack spacing={0}>
          <Typography variant="b">{fila.proveedor}</Typography>
          {fila.orden_compra_id && fila.orden_numero !== null ? (
            <Link component={RouterLink} to={`/stock/ordenes-compra?orden=${fila.orden_compra_id}`} variant="xs" underline="hover">
              {`Orden ${fila.orden_numero}`}
            </Link>
          ) : null}
        </Stack>
      ),
    },
    { clave: 'operador', encabezado: 'Operador', render: (fila) => <Typography variant="b">{fila.operador}</Typography> },
    {
      clave: 'estado',
      encabezado: 'Estado',
      render: (fila) => (
        <Stack spacing={0.5} alignItems="flex-start">
          <Chip size="small" label={fila.estado === 'anulado' ? 'Anulado' : 'Registrado'} color={fila.estado === 'anulado' ? 'warning' : 'success'} variant="outlined" />
          {fila.estado === 'anulado' && fila.motivo_anulacion ? <Typography variant="xs">{fila.motivo_anulacion}</Typography> : null}
        </Stack>
      ),
    },
  ], [imagenes])

  const acciones = puedeAnular
    ? (fila: IngresoFila) => {
        // Una fila por producto: la anulación es del ingreso completo y se ofrece
        // una sola vez, en la primera línea que se muestra.
        const esPrimera = listado.filas.find((otra) => otra.ingreso_id === fila.ingreso_id) === fila
        if (!esPrimera || fila.estado !== 'registrado') return null
        return (
          <Button
            size="small"
            color="warning"
            onClick={() => setIngresoAAnular({ ingreso_id: fila.ingreso_id, proveedor: fila.proveedor, fecha: fila.fecha })}
          >
            Anular
          </Button>
        )
      }
    : undefined

  const proveedorActual = proveedorId !== '' ? proveedorElegido : null
  const productoActual = productoId !== '' ? productoElegido : null
  const conActual = <T extends { id: string }>(opciones: T[], actual: T | null) => (actual && !opciones.some((opcion) => opcion.id === actual.id) ? [actual, ...opciones] : opciones)
  const nombreFiltrado = opcionesCompra.opciones.find((opcion) => opcion.id === aNombreId)?.nombre
    ?? (nombreElegido?.id === aNombreId ? nombreElegido.nombre : undefined)
    ?? empresas.find((empresa) => empresa.id === aNombreId)?.nombre
  const operadorActual = operadores.find((opcion) => opcion.actor_id === operadorId) ?? null

  return (
    <Card variant="outlined">
     <CardContent>
      <Stack spacing={1.5}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2} useFlexGap flexWrap="wrap">
        <Stack direction="row" alignItems="baseline" spacing={1.5}>
          <Typography variant="t3" component="h2">Últimos ingresos</Typography>
          <Typography variant="xs">{total} {total === 1 ? 'línea' : 'líneas'}</Typography>
        </Stack>
        <FiltroEmpresa
          variante="chip"
          etiqueta="Ver compras de"
          ariaLabel="Ver compras de"
          etiquetaTodas="Todas las compras"
          empresas={opcionesCompra.opciones.map((opcion) => ({ id: opcion.id, nombre: opcion.nombre }))}
          cargando={opcionesCompra.cargando}
          hayError={opcionesCompra.hayError}
          textoAyuda={opcionesCompra.truncado ? 'Se muestran las primeras 50 opciones.' : undefined}
          valor={aNombreId === '' ? null : aNombreId}
          nombreElegido={nombreFiltrado}
          onBuscar={opcionesCompra.buscar}
          onCambiar={(nuevo) => cambiarFiltro(() => {
            const opcion = opcionesCompra.opciones.find((otra) => otra.id === nuevo)
            setNombreElegido(opcion ? { id: opcion.id, nombre: opcion.nombre } : null)
            setANombreId(nuevo ?? '')
          })}
        />
      </Stack>

      <BarraHerramientas ayuda="El historial no se edita: una corrección es una anulación con motivo.">
        <TextField
          size="small" type="date" label="Desde" value={desde}
          onChange={(evento) => cambiarFiltro(() => setDesde(evento.target.value))}
          slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 160 }}
        />
        <TextField
          size="small" type="date" label="Hasta" value={hasta}
          onChange={(evento) => cambiarFiltro(() => setHasta(evento.target.value))}
          slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 160 }}
        />
        <Autocomplete
          size="small" sx={{ width: 200 }} options={conActual(proveedores.opciones, proveedorActual)} value={proveedorActual}
          loading={proveedores.cargando} loadingText="Buscando proveedores…" filterOptions={(opciones) => opciones} onOpen={() => setProveedorAbierto(true)}
          onClose={() => proveedores.buscar('')}
          onInputChange={(_, texto, motivo) => { if (motivo === 'input') proveedores.buscar(texto); else if (motivo === 'clear') proveedores.buscar('') }}
          getOptionLabel={(opcion) => opcion.razon_social}
          isOptionEqualToValue={(opcion, valor) => opcion.id === valor.id}
          onChange={(_, nueva) => cambiarFiltro(() => { setProveedorElegido(nueva); setProveedorId(nueva?.id ?? ''); proveedores.buscar('') })}
          noOptionsText={proveedores.error ? 'No pudimos buscar proveedores. Probá de nuevo.' : 'Sin proveedores'}
          renderInput={(params) => <TextField {...params} label="Proveedor" error={proveedores.error} helperText={proveedores.error ? 'No pudimos buscar proveedores. Probá de nuevo.' : proveedores.truncado ? avisoCatalogoTruncado('proveedores') : undefined} />}
        />
        <Autocomplete
          size="small" sx={{ width: 240 }} options={conActual(productos.opciones, productoActual)} value={productoActual}
          loading={productos.cargando} loadingText="Buscando productos…" filterOptions={(opciones) => opciones} onOpen={() => setProductoAbierto(true)}
          onClose={() => productos.buscar('')}
          onInputChange={(_, texto, motivo) => { if (motivo === 'input') productos.buscar(texto); else if (motivo === 'clear') productos.buscar('') }}
          getOptionLabel={etiquetaProducto}
          renderOption={renderOpcionProducto<ProductoOpcion>(imagenesOpciones)}
          isOptionEqualToValue={(opcion, valor) => opcion.id === valor.id}
          onChange={(_, nueva) => cambiarFiltro(() => { setProductoElegido(nueva); setProductoId(nueva?.id ?? ''); productos.buscar('') })}
          noOptionsText={productos.error ? 'No pudimos buscar productos. Probá de nuevo.' : 'Sin productos'}
          renderInput={(params) => <TextField {...params} label="Producto" error={productos.error} helperText={productos.error ? 'No pudimos buscar productos. Probá de nuevo.' : productos.truncado ? avisoCatalogoTruncado('productos') : undefined} />}
        />
        <Autocomplete
          size="small" sx={{ width: 200 }} options={operadores} value={operadorActual}
          getOptionLabel={(opcion) => opcion.actor_nombre}
          isOptionEqualToValue={(opcion, valor) => opcion.actor_id === valor.actor_id}
          onChange={(_, nueva) => cambiarFiltro(() => setOperadorId(nueva?.actor_id ?? ''))}
          noOptionsText="Sin operadores"
          renderInput={(params) => <TextField {...params} label="Operador" />}
        />
        <Button onClick={limpiarFiltros} disabled={!hayFiltros}>Limpiar filtros</Button>
      </BarraHerramientas>

      {errorFiltros ? (
        <Typography variant="xs" color="error">No pudimos cargar todas las opciones de filtro; el historial sigue disponible.</Typography>
      ) : null}

      {hayError && !falloTanda ? (
        <EstadoError descripcion="No pudimos cargar el historial de ingresos." reintentar={() => void recargar()} />
      ) : filas === null ? (
        <EstadoCargaPagina />
      ) : listado.filas.length === 0 ? (
        <EstadoVacio
          titulo={hayFiltros ? 'No hay ingresos con esos filtros.' : 'Todavía no hay ingresos de mercadería.'}
          descripcion={hayFiltros ? 'Probá con otro rango de fechas o limpiá los filtros.' : 'Cuando registres el primero, lo vas a ver acá.'}
        />
      ) : (
        <Box aria-busy={cargando} sx={{ opacity: cargando && pagina === 1 ? 0.5 : 1, transition: 'opacity 150ms' }}>
          <ContenidoAdaptable
            items={listado.filas}
            columnas={columnas}
            obtenerClave={(fila) => `${fila.ingreso_id}-${fila.producto_id}`}
            acciones={acciones}
            etiquetaTabla="Historial de ingresos de mercadería"
          />
          <CargaInfinita
            hayMas={listado.hayMas}
            cargando={listado.cargandoMas}
            hayError={falloTanda}
            onCargarMas={falloTanda ? () => void recargar() : listado.cargarMas}
          />
        </Box>
      )}

      <AnularIngresoDialog
        abierto={ingresoAAnular !== null}
        ingreso={ingresoAAnular}
        onCerrar={() => setIngresoAAnular(null)}
        onAnulado={() => {
          setIngresoAAnular(null)
          setAviso('Ingreso anulado')
          recargarDesdeInicio()
          onAnulado?.()
        }}
      />
      <Snackbar open={aviso !== null} autoHideDuration={3000} onClose={() => setAviso(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity="success" onClose={() => setAviso(null)} variant="filled">{aviso}</Alert>
      </Snackbar>
      </Stack>
     </CardContent>
    </Card>
  )
}
