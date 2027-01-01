import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert, Autocomplete, Box, Button, Card, CardContent, Checkbox, FormControlLabel, IconButton, Snackbar,
  Stack, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import RemoveIcon from '@mui/icons-material/Remove'
import { renderOpcionProducto } from '../base/OpcionProducto'
import { ListaEnChip } from '../pagina/ListaEnChip'
import { StockResultante } from './StockResultante'
import { useDepositosDestino } from '../../hooks/useDepositosDestino'
import { useImagenesProductos } from '../../hooks/useImagenesProductos'
import { avisoCatalogoTruncado, useBuscadorCatalogo } from '../../hooks/useBuscadorCatalogo'
import { useEmpresasAccesibles } from '../../hooks/useEmpresasAccesibles'
import { useNivelSeccion } from '../../hooks/useNivelSeccion'
import { useOpcionesCompra, type OpcionCompra } from '../../hooks/useOpcionesCompra'
import { useRegistrarIngreso } from '../../hooks/useRegistrarIngreso'
import {
  MAXIMO_CANTIDAD, MENSAJE_INGRESO_REGISTRADO, esIngresoEnOtroDeposito, formularioIngresoVacio, generarClaveIdempotencia, lineaVacia,
  mensajeDeErrorIngreso, validarIngreso, type ErroresIngreso, type FormularioIngreso, type LineaIngreso,
} from '../../lib/ingresos'

type ProveedorOpcion = { id: string; razon_social: string }
type ProductoOpcion = { id: string; nombre: string; sku: string | null; proveedor_id: string | null }

const etiquetaProducto = (producto: ProductoOpcion) => (producto.sku ? `${producto.nombre} · ${producto.sku}` : producto.nombre)

function mensajeDeErrorNombreCompra(error: unknown): string {
  console.error('No pudimos agregar el nombre de compra.', error)
  const mensaje = String((error as { message?: string } | null)?.message ?? '')
  if (mensaje.includes('ya es el de una empresa')) return 'Ese nombre ya es el de una empresa: elegila de la lista.'
  if (mensaje.includes('máximo de 200')) return 'Llegaste al máximo de 200 nombres agregados.'
  if (mensaje.includes('100 caracteres')) return 'El nombre admite hasta 100 caracteres.'
  if (mensaje.includes('Tu rol')) return 'Tu rol no puede agregar nombres de compra.'
  return 'No pudimos agregar el nombre. Intentá de nuevo.'
}

const MENSAJE_ERROR_BUSQUEDA = 'No pudimos buscar productos. Probá de nuevo.'
const MENSAJE_ERROR_BUSQUEDA_PROVEEDOR = 'No pudimos buscar proveedores. Probá de nuevo.'

type SelectorProductoProps = {
  indice: number
  producto: ProductoOpcion | null
  proveedorId: string
  error: string | undefined
  onElegir: (producto: ProductoOpcion | null) => void
}

// Producto de una línea: busca en el servidor mientras se escribe (no hay tope de 500
// elegibles) y avisa cuando el catálogo se cortó.
function SelectorProducto({ indice, producto, proveedorId, error, onElegir }: SelectorProductoProps) {
  const [abierto, setAbierto] = useState(false)
  const productos = useBuscadorCatalogo<ProductoOpcion>({
    tabla: 'productos', columnas: 'id, nombre, sku, proveedor_id', columnasBusqueda: 'nombre,sku',
    orden: 'nombre', soloActivos: true, habilitado: abierto,
  })
  const imagenes = useImagenesProductos(productos.opciones.map((opcion) => opcion.id))
  const ayudas = [
    producto && producto.proveedor_id === proveedorId ? 'Proveedor del producto: coincide' : null,
    productos.truncado ? avisoCatalogoTruncado('productos') : null,
  ].filter(Boolean)
  return (
    <Autocomplete
      size="small"
      sx={{ flex: 1, minWidth: 0, width: { xs: '100%', md: 'auto' } }}
      options={producto && !productos.opciones.some((opcion) => opcion.id === producto.id) ? [producto, ...productos.opciones] : productos.opciones}
      value={producto}
      loading={productos.cargando}
      loadingText="Buscando productos…"
      filterOptions={(opciones) => opciones}
      onOpen={() => setAbierto(true)}
      onClose={() => productos.buscar('')}
      onInputChange={(_, texto, motivo) => { if (motivo === 'input') productos.buscar(texto); else if (motivo === 'clear') productos.buscar('') }}
      getOptionLabel={etiquetaProducto}
      renderOption={renderOpcionProducto<ProductoOpcion>(imagenes)}
      isOptionEqualToValue={(opcion, valor) => opcion.id === valor.id}
      onChange={(_, nueva) => {
        onElegir(nueva)
        // Al elegir se vuelve a la lista completa: el texto buscado ya no aplica.
        productos.buscar('')
      }}
      noOptionsText={productos.error ? MENSAJE_ERROR_BUSQUEDA : 'No hay productos activos que coincidan'}
      renderInput={(params) => (
        <TextField
          {...params}
          label={`Producto ${indice + 1}`}
          error={Boolean(error) || productos.error}
          helperText={error ?? (productos.error ? MENSAJE_ERROR_BUSQUEDA : ayudas.length > 0 ? ayudas.join(' · ') : undefined)}
        />
      )}
    />
  )
}

type Props = {
  onRegistrado: () => void
  // Cambia cuando el stock se movió fuera del formulario (se anuló un ingreso).
  revisionExterna?: number
}

// Formulario «Nuevo ingreso» del prototipo (F-PRV-04, FR-001/FR-002/FR-006).
// No calcula stock: la RPC atómica lo mueve por línea. La casilla de costo solo
// aparece con edición en Rentabilidad; la base vuelve a validarlo.
export function IngresoMercaderiaForm({ onRegistrado, revisionExterna = 0 }: Props) {
  const { empresas, empresaActivaId, isLoading: cargandoEmpresas, isError: errorEmpresas } = useEmpresasAccesibles()
  const { nivel: nivelStock } = useNivelSeccion('stock')
  const { nivel: nivelRentabilidad } = useNivelSeccion('rentabilidad')
  const puedeEditar = nivelStock === 'edicion'
  const puedeActualizarCosto = nivelRentabilidad === 'edicion'
  const { registrar, enviando } = useRegistrarIngreso()
  const opcionesCompra = useOpcionesCompra()
  const destinos = useDepositosDestino()
  // Revisión del stock mostrado en «Stock resultante»: se vuelve a leer después de cada envío, haya salido bien o no.
  const [revisionStock, setRevisionStock] = useState(0)
  // «Compra a nombre de»: una empresa o un nombre de compra. Mientras la persona no elija, sigue a la empresa activa.
  const [compraA, setCompraA] = useState<OpcionCompra | null>(null)
  const elegidoAMano = useRef(false)
  const [errorNombre, setErrorNombre] = useState<string | null>(null)

  const [formulario, setFormulario] = useState<FormularioIngreso>(() => formularioIngresoVacio())
  // Lo elegido se guarda aparte: la lista visible cambia con cada búsqueda en el servidor.
  const [proveedorElegido, setProveedorElegido] = useState<ProveedorOpcion | null>(null)
  const [productosElegidos, setProductosElegidos] = useState<Record<string, ProductoOpcion>>({})
  const [proveedorAbierto, setProveedorAbierto] = useState(false)
  const proveedores = useBuscadorCatalogo<ProveedorOpcion>({
    tabla: 'proveedores', columnas: 'id, razon_social', columnasBusqueda: 'razon_social',
    orden: 'razon_social', soloActivos: true, habilitado: proveedorAbierto,
  })
  const [intento, setIntento] = useState(false)
  const [actualizarCosto, setActualizarCosto] = useState(false)
  const [claveIdempotencia, setClaveIdempotencia] = useState(generarClaveIdempotencia)
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const aplicarCompra = (opcion: OpcionCompra | null) => {
    setCompraA(opcion)
    setFormulario((previo) => ({
      ...previo,
      empresa_id: opcion?.tipo === 'empresa' ? opcion.id : '',
      nombre_compra_id: opcion && opcion.tipo !== 'empresa' ? opcion.id : '',
    }))
  }

  // La empresa activa de la barra superior es el valor inicial de «Compra a nombre de» y lo sigue mientras la persona no
  // elija otra cosa; con «Todas mis empresas» queda sin valor inicial. Lo elegido a mano no se pisa, salvo que la empresa
  // elegida ya no sea accesible.
  useEffect(() => {
    if (cargandoEmpresas) return
    if (elegidoAMano.current && !(compraA?.tipo === 'empresa' && !empresas.some((opcion) => opcion.id === compraA.id))) return
    elegidoAMano.current = false
    const activa = empresaActivaId ? empresas.find((opcion) => opcion.id === empresaActivaId) : undefined
    aplicarCompra(activa ? { id: activa.id, tipo: 'empresa', nombre: activa.nombre } : null)
  }, [empresaActivaId, empresas, cargandoEmpresas])

  const errores: ErroresIngreso = intento ? validarIngreso(formulario) : {}
  const proveedor = formulario.proveedor_id !== '' && proveedorElegido?.id === formulario.proveedor_id ? proveedorElegido : null

  const unidades = useMemo(
    () => formulario.lineas.reduce((total, linea) => total + (Number(linea.cantidad) || 0), 0),
    [formulario.lineas],
  )

  const cambiar = <C extends keyof FormularioIngreso>(campo: C, valor: FormularioIngreso[C]) => {
    setFormulario((previo) => ({ ...previo, [campo]: valor }))
  }

  const cambiarLinea = (indice: number, campo: keyof LineaIngreso, valor: string) => {
    setFormulario((previo) => ({
      ...previo,
      lineas: previo.lineas.map((linea, i) => (i === indice ? { ...linea, [campo]: valor } : linea)),
    }))
  }

  const agregarLinea = () => {
    setFormulario((previo) => ({ ...previo, lineas: [...previo.lineas, lineaVacia()] }))
  }

  const quitarLinea = (indice: number) => {
    setFormulario((previo) => ({ ...previo, lineas: previo.lineas.filter((_, i) => i !== indice) }))
  }

  // Vacía las líneas y cambia la clave; conserva «Compra a nombre de» y el proveedor.
  const limpiar = () => {
    setFormulario({ ...formularioIngresoVacio(), empresa_id: formulario.empresa_id, nombre_compra_id: formulario.nombre_compra_id, proveedor_id: formulario.proveedor_id })
    setActualizarCosto(false)
    setIntento(false)
    setErrorEnvio(null)
    setClaveIdempotencia(generarClaveIdempotencia())
  }

  const registrarIngreso = async (evento: FormEvent) => {
    evento.preventDefault()
    if (enviando || !puedeEditar) return
    setIntento(true)
    setErrorEnvio(null)
    const revision = validarIngreso(formulario)
    if (Object.keys(revision).length > 0) return
    const destino = destinos.elegido
    if (!destino) return

    const resultado = await registrar({
      empresaId: formulario.empresa_id === '' ? null : formulario.empresa_id,
      nombreCompraId: formulario.nombre_compra_id === '' ? null : formulario.nombre_compra_id,
      proveedorId: formulario.proveedor_id,
      depositoId: destino.id,
      fecha: formulario.fecha,
      comprobante: formulario.comprobante,
      lineas: formulario.lineas,
      actualizarCosto: puedeActualizarCosto && actualizarCosto,
      claveIdempotencia,
    })
    // Un envío fallido pudo haber entrado igual (se perdió la respuesta): el stock se vuelve a leer siempre.
    setRevisionStock((valor) => valor + 1)
    if (!resultado.ok) {
      // Ya estaba guardado en otro depósito: con las líneas vacías no se puede cargar dos veces sin querer.
      if (esIngresoEnOtroDeposito(resultado.error)) {
        limpiar()
        onRegistrado()
      }
      setErrorEnvio(mensajeDeErrorIngreso(resultado.error, 'No pudimos registrar el ingreso. Intentá de nuevo.'))
      // El depósito pudo desactivarse: se vuelve a leer la lista y, si ya no está, hay que elegir otro.
      destinos.recargar()
      return
    }

    setAviso(`${MENSAJE_INGRESO_REGISTRADO} · ${unidades} ${unidades === 1 ? 'unidad' : 'unidades'} en ${destino.nombre}`)
    limpiar()
    onRegistrado()
  }

  if (!puedeEditar) return null

  const catalogosListos = !cargandoEmpresas && !errorEmpresas && destinos.elegido !== null
  const nombreCompra = compraA?.nombre ?? 'Elegí una opción'

  const agregarNombre = (nombre: string) => {
    setErrorNombre(null)
    opcionesCompra.crear(nombre)
      .then((creada) => { elegidoAMano.current = true; aplicarCompra(creada) })
      .catch((error) => setErrorNombre(mensajeDeErrorNombreCompra(error)))
  }

  return (
    <Box sx={{ display: 'grid', gap: 2, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 368px' } }}>
      <Card variant="outlined" component="form" onSubmit={(evento) => void registrarIngreso(evento)} noValidate>
       <CardContent>
        <Stack spacing={2}>
        <Typography variant="t3" component="h2">Nuevo ingreso</Typography>

        {errorEmpresas ? (
          <Alert severity="error">No pudimos cargar las empresas. Recargá la página para reintentar.</Alert>
        ) : null}
        {errorEnvio ? <Alert severity="error">{errorEnvio}</Alert> : null}

        <Box>
          <Typography variant="s" component="p" sx={{ fontWeight: 600, mb: 0.75 }}>Compra a nombre de</Typography>
          <ListaEnChip
            etiqueta="Compra a nombre de"
            texto={nombreCompra}
            valorId={compraA?.id ?? null}
            opciones={opcionesCompra.opciones}
            placeholderBusqueda="Buscar o escribir uno nuevo"
            onBuscar={opcionesCompra.buscar}
            onElegir={(opcion) => { setErrorNombre(null); elegidoAMano.current = true; aplicarCompra(opcion) }}
            onAgregar={agregarNombre}
            cargando={opcionesCompra.cargando}
            anchoBoton={240}
            mensajeError={opcionesCompra.hayError ? 'No pudimos cargar las opciones. Probá de nuevo.' : undefined}
          />
          {errorNombre ?? errores.empresa_id ? (
            <Typography variant="xs" color="error" component="p" role="alert" sx={{ mt: 0.75 }}>{errorNombre ?? errores.empresa_id}</Typography>
          ) : null}
          {opcionesCompra.truncado ? (
            <Typography variant="xs" component="p" sx={{ mt: 0.75 }}>Se muestran las primeras 50 opciones: escribí para buscar.</Typography>
          ) : null}
          <Typography variant="xs" component="p" color="text.secondary" sx={{ mt: 0.75 }}>
            Solo indica quién figura en la compra: no crea una empresa ni separa stock. La mercadería entra al depósito elegido y queda disponible para todas las tiendas.
          </Typography>
        </Box>

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <Autocomplete
            size="small"
            sx={{ flex: 1, minWidth: 0 }}
            options={proveedor && !proveedores.opciones.some((opcion) => opcion.id === proveedor.id) ? [proveedor, ...proveedores.opciones] : proveedores.opciones}
            value={proveedor}
            loading={proveedores.cargando}
            loadingText="Buscando proveedores…"
            filterOptions={(opciones) => opciones}
            onOpen={() => setProveedorAbierto(true)}
            onClose={() => proveedores.buscar('')}
            onInputChange={(_, texto, motivo) => { if (motivo === 'input') proveedores.buscar(texto); else if (motivo === 'clear') proveedores.buscar('') }}
            getOptionLabel={(opcion) => opcion.razon_social}
            isOptionEqualToValue={(opcion, valor) => opcion.id === valor.id}
            onChange={(_, nueva) => {
              setProveedorElegido(nueva)
              cambiar('proveedor_id', nueva?.id ?? '')
              // Al elegir se vuelve a la lista completa: el texto buscado ya no aplica.
              proveedores.buscar('')
            }}
            noOptionsText={proveedores.error ? MENSAJE_ERROR_BUSQUEDA_PROVEEDOR : 'No hay proveedores activos que coincidan'}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Proveedor"
                error={Boolean(errores.proveedor_id) || proveedores.error}
                helperText={errores.proveedor_id ?? (proveedores.error ? MENSAJE_ERROR_BUSQUEDA_PROVEEDOR : proveedores.truncado ? avisoCatalogoTruncado('proveedores') : undefined)}
              />
            )}
          />
          <TextField
            size="small"
            type="date"
            label="Fecha"
            value={formulario.fecha}
            onChange={(evento) => cambiar('fecha', evento.target.value)}
            error={Boolean(errores.fecha)}
            helperText={errores.fecha}
            slotProps={{ inputLabel: { shrink: true } }}
            sx={{ flex: 1, minWidth: 0 }}
          />
        </Stack>

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems="flex-start">
          <TextField
            size="small"
            label="Remito o factura de compra"
            value={formulario.comprobante}
            onChange={(evento) => cambiar('comprobante', evento.target.value)}
            error={Boolean(errores.comprobante)}
            helperText={errores.comprobante ?? 'Opcional'}
            sx={{ flex: 1, minWidth: 0 }}
          />
          <Box sx={{ flex: 1, minWidth: 0, width: '100%' }}>
            <Typography variant="s" component="p" sx={{ fontWeight: 600, mb: 0.75 }}>Depósito de mercadería de destino</Typography>
            {destinos.hayError ? (
              <Alert severity="error" action={<Button color="inherit" size="small" onClick={destinos.recargar}>Reintentar</Button>}>
                No pudimos cargar los depósitos.
              </Alert>
            ) : (
              <ToggleButtonGroup
                exclusive
                size="small"
                aria-label="Depósito de mercadería de destino"
                value={destinos.elegido?.id ?? null}
                onChange={(_, nuevo: string | null) => { if (nuevo !== null) destinos.elegir(nuevo) }}
                sx={{ flexWrap: 'wrap' }}
              >
                {destinos.depositos.map((deposito) => (
                  <ToggleButton key={deposito.id} value={deposito.id}>{deposito.nombre}</ToggleButton>
                ))}
              </ToggleButtonGroup>
            )}
            {destinos.faltaElegir ? (
              <Typography variant="xs" color="error" component="p" sx={{ mt: 0.5 }}>Elegí el depósito de destino.</Typography>
            ) : null}
          </Box>
        </Stack>

        <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}>
          <Stack direction="row" spacing={1} sx={{ px: 1.5, py: 1, bgcolor: 'action.hover', display: { xs: 'none', md: 'flex' } }} alignItems="center">
            <Typography variant="xs" sx={{ flex: 1 }}>Producto</Typography>
            <Typography variant="xs" sx={{ width: 150, textAlign: 'center' }}>Cantidad</Typography>
            <Typography variant="xs" sx={{ width: 120, textAlign: 'right' }}>Costo unit. USD</Typography>
            <Box sx={{ width: 40 }} />
          </Stack>
          <Stack spacing={1} sx={{ p: 1.5 }}>
            {formulario.lineas.map((linea, indice) => {
              const producto = productosElegidos[linea.producto_id] ?? null
              const erroresLinea = errores.porLinea?.[indice] ?? {}
              return (
                <Stack key={indice} direction={{ xs: 'column', md: 'row' }} spacing={1} alignItems={{ md: 'flex-start' }}>
                  <SelectorProducto
                    indice={indice}
                    producto={producto}
                    proveedorId={formulario.proveedor_id}
                    error={erroresLinea.producto_id}
                    onElegir={(nuevo) => {
                      if (nuevo) setProductosElegidos((previo) => ({ ...previo, [nuevo.id]: nuevo }))
                      cambiarLinea(indice, 'producto_id', nuevo?.id ?? '')
                    }}
                  />
                  <Stack direction="row" alignItems="center" spacing={0.5} sx={{ width: { xs: '100%', md: 150 } }}>
                    <IconButton
                      size="small"
                      aria-label={`Restar una unidad al producto ${indice + 1}`}
                      onClick={() => cambiarLinea(indice, 'cantidad', String(Math.max(1, (Number(linea.cantidad) || 1) - 1)))}
                    >
                      <RemoveIcon fontSize="small" />
                    </IconButton>
                    <TextField
                      size="small"
                      type="number"
                      label="Cantidad"
                      value={linea.cantidad}
                      onChange={(evento) => cambiarLinea(indice, 'cantidad', evento.target.value)}
                      error={Boolean(erroresLinea.cantidad)}
                      helperText={erroresLinea.cantidad}
                      slotProps={{ htmlInput: { min: 1, max: MAXIMO_CANTIDAD, step: 1, inputMode: 'numeric' } }}
                      sx={{ width: 90 }}
                    />
                    <IconButton
                      size="small"
                      aria-label={`Sumar una unidad al producto ${indice + 1}`}
                      onClick={() => cambiarLinea(indice, 'cantidad', String(Math.min(MAXIMO_CANTIDAD, (Number(linea.cantidad) || 0) + 1)))}
                    >
                      <AddIcon fontSize="small" />
                    </IconButton>
                  </Stack>
                  <TextField
                    size="small"
                    type="number"
                    label="Costo unit. USD"
                    value={linea.costo_unitario_usd}
                    onChange={(evento) => cambiarLinea(indice, 'costo_unitario_usd', evento.target.value)}
                    error={Boolean(erroresLinea.costo_unitario_usd)}
                    helperText={erroresLinea.costo_unitario_usd}
                    slotProps={{ htmlInput: { min: 0, step: '0.01', inputMode: 'decimal' } }}
                    sx={{ width: { xs: '100%', md: 120 } }}
                  />
                  <IconButton
                    aria-label={`Quitar el producto ${indice + 1}`}
                    onClick={() => quitarLinea(indice)}
                    disabled={formulario.lineas.length === 1}
                    sx={{ alignSelf: { xs: 'flex-end', md: 'center' } }}
                  >
                    <DeleteOutlineIcon />
                  </IconButton>
                </Stack>
              )
            })}
          </Stack>
          <Stack direction="row" spacing={1} sx={{ px: 1.5, py: 1, borderTop: 1, borderColor: 'divider' }} alignItems="center" justifyContent="space-between" useFlexGap flexWrap="wrap">
            <Button startIcon={<AddIcon />} onClick={agregarLinea} disabled={formulario.lineas.length >= 100}>Agregar producto</Button>
            <Typography variant="s">{unidades} {unidades === 1 ? 'unidad' : 'unidades'} en {formulario.lineas.length} {formulario.lineas.length === 1 ? 'producto' : 'productos'}</Typography>
          </Stack>
          {errores.lineas ? <Typography variant="xs" color="error" sx={{ px: 1.5, pb: 1 }}>{errores.lineas}</Typography> : null}
        </Box>

        {puedeActualizarCosto ? (
          <FormControlLabel
            control={<Checkbox checked={actualizarCosto} onChange={(evento) => setActualizarCosto(evento.target.checked)} />}
            label="Actualizar el costo del producto con este ingreso"
          />
        ) : null}
        <Stack direction="row" spacing={1} justifyContent="flex-end">
          <Button onClick={limpiar} disabled={enviando}>Limpiar</Button>
          <Button type="submit" variant="contained" disabled={enviando || !catalogosListos} sx={{ minWidth: 180 }}>
            {enviando ? 'Registrando…' : 'Registrar ingreso'}
          </Button>
        </Stack>
        </Stack>
       </CardContent>
      </Card>

      <StockResultante
        lineas={formulario.lineas.flatMap((linea) => {
          const producto = productosElegidos[linea.producto_id]
          return producto ? [{ productoId: producto.id, nombre: producto.nombre, cantidad: Number(linea.cantidad) || 0 }] : []
        })}
        depositos={destinos.depositos}
        destinoId={destinos.elegido?.id ?? null}
        revision={revisionStock + revisionExterna + destinos.revisionEmpresa}
      />

      <Snackbar open={aviso !== null} autoHideDuration={3000} onClose={() => setAviso(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity="success" onClose={() => setAviso(null)} variant="filled">{aviso}</Alert>
      </Snackbar>
    </Box>
  )
}
