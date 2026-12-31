import { type FormEvent, useEffect, useMemo, useState } from 'react'
import {
  Alert, AlertTitle, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, FormControl, FormHelperText, InputAdornment, InputLabel,
  MenuItem, Select, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material'
import { renderOpcionProducto } from '../../components/base/OpcionProducto'
import { useImagenesProductos } from '../../hooks/useImagenesProductos'
import { supabaseClient } from '../../lib/supabase'
import {
  listarDepositosActivos, listarStockPorDeposito, type DepositoOpcion, type StockPorDeposito,
} from '../../lib/depositos'
import {
  MENSAJE_MOVIMIENTO_REGISTRADO, TIPOS_MOVIMIENTO, TITULO_STOCK_INSUFICIENTE, avisoStockInsuficiente, fechaDeHoy, formularioMovimientoVacio,
  esStockInsuficiente, mensajeDeErrorMovimiento, motivosDelTipo, stockResultante, validarMovimiento,
  type ErroresMovimiento, type FormularioMovimiento, type MotivoMovimiento, type TipoMovimiento,
} from '../../lib/stock'
import { EstadoCargaPagina, EstadoError, EstadoExito } from '../../components/estados/EstadosPagina'
import { TituloDialogo } from '../../components/base/TituloDialogo'

export type ProductoStock = { id: string; nombre: string; sku: string | null; cantidad: number }

type Props = {
  abierto: boolean
  // Producto preseleccionado cuando se abre desde una fila del listado.
  productoId?: string
  onCerrar: () => void
  onRegistrado: () => void
}

type FilaProductoConStock = {
  id: string
  nombre: string
  sku: string | null
  existencias: { cantidad: number } | { cantidad: number }[] | null
}

const MAX_PRODUCTOS = 500

// Textos del prototipo para cada tipo y el motivo que trae elegido (si la organización lo tiene).
const AYUDA_TIPO: Record<TipoMovimiento, string> = {
  entrada: 'Suma unidades al stock actual (compra, devolución de cliente).',
  salida: 'Resta unidades (venta en local, rotura, muestra).',
  ajuste: 'Fija el stock en el valor contado en inventario.',
}
const MOTIVO_POR_DEFECTO: Record<TipoMovimiento, string> = {
  entrada: 'Compra a proveedor',
  salida: 'Venta en local',
  ajuste: 'Conteo de inventario',
}
const AYUDA_DEPOSITO = 'Los depósitos de mercadería se configuran en Stock · Depósitos de mercadería. Con uno solo, queda precargado.'

function cantidadDe(existencias: FilaProductoConStock['existencias']): number {
  const fila = Array.isArray(existencias) ? existencias[0] : existencias
  return fila?.cantidad ?? 0
}

const etiquetaProducto = (producto: ProductoStock) => (producto.sku ? `${producto.nombre} · ${producto.sku}` : producto.nombre)

// Diálogo «Registrar movimiento de stock» (F-STK-02, FR-009). Se carga de forma
// diferida desde el listado. Muestra el stock resultante antes de confirmar; la
// autoridad de todas las reglas es public.registrar_movimiento_stock.
export default function NuevoMovimientoDialog({ abierto, productoId = '', onCerrar, onRegistrado }: Props) {
  const [formulario, setFormulario] = useState<FormularioMovimiento>(() => formularioMovimientoVacio(productoId))
  const [productos, setProductos] = useState<ProductoStock[]>([])
  const [motivos, setMotivos] = useState<MotivoMovimiento[]>([])
  const [depositos, setDepositos] = useState<DepositoOpcion[]>([])
  // Cifras del producto en cada depósito (FR-010): el disponible del depósito elegido manda.
  const [stockPorDeposito, setStockPorDeposito] = useState<Record<string, StockPorDeposito>>({})
  const [cargandoStock, setCargandoStock] = useState(false)
  const [errorStock, setErrorStock] = useState(false)
  const [responsable, setResponsable] = useState('')
  const [catalogoTruncado, setCatalogoTruncado] = useState(false)
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState(false)
  const [intentoEnvio, setIntentoEnvio] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null)
  const [registrado, setRegistrado] = useState(false)
  const [recarga, setRecarga] = useState(0)
  // Las imágenes se piden solo mientras el desplegable de producto está abierto (hasta MAX_PRODUCTOS opciones).
  const [desplegableAbierto, setDesplegableAbierto] = useState(false)
  const imagenes = useImagenesProductos(desplegableAbierto ? productos.map((opcion) => opcion.id) : [])

  // El producto preseleccionado cambia con la fila desde la que se abre el diálogo.
  useEffect(() => {
    if (abierto) setFormulario(formularioMovimientoVacio(productoId))
  }, [abierto, productoId])

  useEffect(() => {
    if (!abierto) return
    let vigente = true
    setCargando(true)
    setErrorCarga(false)
    const cargar = async () => {
      const [respuestaProductos, respuestaMotivos, sesion, depositosActivos] = await Promise.all([
        supabaseClient
          .schema('dominio')
          .from('productos')
          .select('id, nombre, sku, existencias(cantidad)')
          .order('nombre', { ascending: true })
          .order('id', { ascending: true })
          .limit(MAX_PRODUCTOS + 1)
          .returns<FilaProductoConStock[]>(),
        supabaseClient
          .schema('dominio')
          .from('motivos_movimiento')
          .select('id, nombre, aplica_a, activo')
          .eq('activo', true)
          .order('nombre', { ascending: true })
          .returns<MotivoMovimiento[]>(),
        supabaseClient.auth.getUser(),
        listarDepositosActivos(),
      ])
      if (respuestaProductos.error) throw respuestaProductos.error
      if (respuestaMotivos.error) throw respuestaMotivos.error
      if (!vigente) return
      const filas = respuestaProductos.data ?? []
      setCatalogoTruncado(filas.length > MAX_PRODUCTOS)
      setProductos(filas.slice(0, MAX_PRODUCTOS).map((fila) => ({
        id: fila.id, nombre: fila.nombre, sku: fila.sku, cantidad: cantidadDe(fila.existencias),
      })))
      setMotivos(respuestaMotivos.data ?? [])
      setDepositos(depositosActivos)
      const porDefecto = depositosActivos.find((deposito) => deposito.por_defecto) ?? depositosActivos[0]
      setFormulario((previo) => previo.deposito_id === ''
        ? formularioMovimientoVacio(previo.producto_id || productoId, porDefecto?.id ?? '')
        : previo)
      // Mismo criterio que la RPC para actor_nombre: nombre y apellido, o el email si no hay perfil.
      const usuario = sesion.data.user
      let nombre = ''
      if (usuario) {
        const { data: perfil } = await supabaseClient
          .from('perfiles_usuario')
          .select('nombre, apellido')
          .eq('user_id', usuario.id)
          .maybeSingle<{ nombre: string | null; apellido: string | null }>()
        nombre = [perfil?.nombre, perfil?.apellido].filter(Boolean).join(' ').trim()
      }
      if (!vigente) return
      setResponsable(nombre || usuario?.email || '')
      setCargando(false)
    }
    cargar().catch((error) => {
      console.error('No pudimos preparar el movimiento de stock.', error)
      if (vigente) { setErrorCarga(true); setCargando(false) }
    })
    return () => { vigente = false }
  }, [abierto, recarga])

  // Lee las cifras del producto en cada depósito; si falla, se avisa y no se permite registrar
  // (no se adivina el disponible con el total, que puede tener unidades en otro depósito).
  useEffect(() => {
    const productoId = formulario.producto_id
    if (!abierto || productoId === '') {
      setStockPorDeposito({})
      setErrorStock(false)
      return
    }
    let vigente = true
    setCargandoStock(true)
    setErrorStock(false)
    listarStockPorDeposito(productoId)
      .then((filas) => {
        if (vigente) setStockPorDeposito(filas)
      })
      .catch((error) => {
        console.error('No pudimos leer el stock por depósito.', error)
        if (vigente) setErrorStock(true)
      })
      .finally(() => {
        if (vigente) setCargandoStock(false)
      })
    return () => { vigente = false }
  }, [abierto, formulario.producto_id, recarga])

  const producto = useMemo(() => productos.find((p) => p.id === formulario.producto_id) ?? null, [productos, formulario.producto_id])
  const motivosOfrecidos = useMemo(() => motivosDelTipo(motivos, formulario.tipo), [motivos, formulario.tipo])
  const deposito = depositos.find((d) => d.id === formulario.deposito_id) ?? null
  const stockDeposito = stockPorDeposito[formulario.deposito_id] ?? null
  const cantidadActual = stockDeposito?.cantidad ?? 0
  // Sin elección propia, vale el motivo por defecto del tipo.
  const motivoElegido = formulario.motivo_id || (motivosOfrecidos.find((m) => m.nombre === MOTIVO_POR_DEFECTO[formulario.tipo])?.id ?? '')
  const datos = { ...formulario, motivo_id: motivoElegido }
  const errores: ErroresMovimiento = intentoEnvio ? validarMovimiento(datos) : {}
  const resultante = producto && formulario.deposito_id !== ''
    ? stockResultante(formulario.tipo, cantidadActual, formulario.cantidad)
    : null
  // La barrera es el disponible del depósito (cantidad − reservado), no la cantidad (FR-009).
  const avisoStock = producto && formulario.deposito_id !== ''
    ? avisoStockInsuficiente(formulario.tipo, stockDeposito?.disponible ?? 0, formulario.cantidad)
    : null

  const cerrar = () => {
    if (enviando) return
    const porDefecto = depositos.find((d) => d.por_defecto) ?? depositos[0]
    setFormulario(formularioMovimientoVacio(productoId, porDefecto?.id ?? ''))
    setIntentoEnvio(false)
    setErrorEnvio(null)
    setRegistrado(false)
    onCerrar()
  }

  const cambiarTipo = (tipo: TipoMovimiento) => {
    // Un motivo que no aplica al nuevo tipo se descarta.
    setFormulario((previo) => ({
      ...previo,
      tipo,
      motivo_id: motivosDelTipo(motivos, tipo).some((m) => m.id === previo.motivo_id) ? previo.motivo_id : '',
    }))
  }

  const registrar = async (evento: FormEvent) => {
    evento.preventDefault()
    if (enviando || avisoStock || errorStock) return
    setIntentoEnvio(true)
    if (Object.keys(validarMovimiento(datos)).length > 0) return
    setEnviando(true)
    setErrorEnvio(null)
    try {
      const { error } = await supabaseClient.rpc('registrar_movimiento_stock', {
        p_producto: formulario.producto_id,
        p_deposito: formulario.deposito_id,
        p_tipo: formulario.tipo,
        p_cantidad: Number(formulario.cantidad.trim()),
        p_motivo: motivoElegido,
        p_nota: formulario.nota.trim() === '' ? null : formulario.nota.trim(),
        p_fecha: formulario.fecha,
      })
      if (error) throw error
      setRegistrado(true)
      onRegistrado()
    } catch (error) {
      setErrorEnvio(mensajeDeErrorMovimiento(error, 'No pudimos registrar el movimiento. Intentá de nuevo.'))
      // Carrera: otro movimiento cambió el stock. Se vuelve a leer para que el aviso y el reintento usen el valor vigente.
      if (esStockInsuficiente(error)) setRecarga((n) => n + 1)
    } finally {
      setEnviando(false)
    }
  }

  const etiquetaCantidad = formulario.tipo === 'ajuste' ? 'Stock contado' : 'Cantidad'

  return (
    <Dialog open={abierto} onClose={cerrar} fullWidth maxWidth="sm" aria-labelledby="titulo-nuevo-movimiento">
      <Box component="form" onSubmit={(evento) => void registrar(evento)} noValidate>
        <TituloDialogo id="titulo-nuevo-movimiento" onCerrar={cerrar}>Registrar movimiento de stock</TituloDialogo>
        <DialogContent>
          {registrado ? (
            <EstadoExito
              titulo={MENSAJE_MOVIMIENTO_REGISTRADO}
              descripcion={producto && resultante !== null ? `${producto.nombre}: stock resultante ${resultante}.` : undefined}
            />
          ) : errorCarga ? (
            <EstadoError descripcion="No pudimos preparar el formulario." reintentar={() => setRecarga((n) => n + 1)} />
          ) : cargando ? (
            <EstadoCargaPagina />
          ) : (
            <Stack spacing={2} sx={{ pt: 1 }}>
              {errorEnvio ? <EstadoError titulo="No pudimos registrar el movimiento." descripcion={errorEnvio} /> : null}
              <Autocomplete
                options={productos}
                value={producto}
                getOptionLabel={etiquetaProducto}
                onOpen={() => setDesplegableAbierto(true)}
                onClose={() => setDesplegableAbierto(false)}
                renderOption={renderOpcionProducto<ProductoStock>(imagenes)}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                onChange={(_, valor) => setFormulario((previo) => ({ ...previo, producto_id: valor?.id ?? '' }))}
                noOptionsText="No hay productos que coincidan"
                renderInput={(parametros) => (
                  <TextField
                    {...parametros}
                    label="Producto"
                    required
                    error={Boolean(errores.producto_id)}
                    helperText={errores.producto_id ?? (catalogoTruncado ? `Se muestran los primeros ${MAX_PRODUCTOS} productos por nombre.` : undefined)}
                  />
                )}
              />
              <Box>
                <Typography component="p" variant="s" sx={{ fontWeight: 600, mb: 0.5 }}>Tipo de movimiento</Typography>
                <ToggleButtonGroup
                  exclusive
                  size="small"
                  color="primary"
                  aria-label="Tipo de movimiento"
                  value={formulario.tipo}
                  onChange={(_, valor: TipoMovimiento | null) => { if (valor) cambiarTipo(valor) }}
                >
                  {TIPOS_MOVIMIENTO.map((tipo) => (
                    <ToggleButton key={tipo.valor} value={tipo.valor}>{tipo.etiqueta}</ToggleButton>
                  ))}
                </ToggleButtonGroup>
                <Typography component="p" variant="xs" sx={{ mt: 0.75 }}>{AYUDA_TIPO[formulario.tipo]}</Typography>
              </Box>
              <Box>
                <Typography component="p" variant="s" sx={{ fontWeight: 600, mb: 0.5 }}>Depósito de mercadería</Typography>
                <ToggleButtonGroup
                  exclusive
                  size="small"
                  color="primary"
                  aria-label="Depósito de mercadería"
                  value={formulario.deposito_id}
                  onChange={(_, valor: string | null) => { if (valor) setFormulario((previo) => ({ ...previo, deposito_id: valor })) }}
                  sx={{ flexWrap: 'wrap' }}
                >
                  {depositos.map((opcion) => <ToggleButton key={opcion.id} value={opcion.id}>{opcion.nombre}</ToggleButton>)}
                </ToggleButtonGroup>
                {errorStock ? (
                  <FormHelperText error>No pudimos leer el stock del depósito. Cerrá y volvé a abrir el formulario.</FormHelperText>
                ) : errores.deposito_id ? (
                  <FormHelperText error>{errores.deposito_id}</FormHelperText>
                ) : (
                  <Typography component="p" variant="xs" sx={{ mt: 0.75 }}>{AYUDA_DEPOSITO}</Typography>
                )}
              </Box>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  fullWidth
                  label={etiquetaCantidad}
                  value={formulario.cantidad}
                  onChange={(evento) => setFormulario((previo) => ({ ...previo, cantidad: evento.target.value }))}
                  required
                  error={Boolean(errores.cantidad) || Boolean(avisoStock)}
                  helperText={errores.cantidad}
                  slotProps={{
                    input: { endAdornment: <InputAdornment position="end">unidades</InputAdornment> },
                    htmlInput: {
                      inputMode: 'numeric',
                      'aria-describedby': avisoStock ? 'aviso-stock-insuficiente' : undefined,
                    },
                  }}
                />
                <TextField
                  fullWidth
                  label="Fecha"
                  type="date"
                  value={formulario.fecha}
                  onChange={(evento) => setFormulario((previo) => ({ ...previo, fecha: evento.target.value }))}
                  required
                  error={Boolean(errores.fecha)}
                  helperText={errores.fecha}
                  slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: fechaDeHoy() } }}
                />
              </Stack>
              <FormControl required error={Boolean(errores.motivo_id)}>
                <InputLabel id="motivo-movimiento">Motivo</InputLabel>
                <Select
                  labelId="motivo-movimiento"
                  label="Motivo"
                  value={motivoElegido}
                  onChange={(evento) => setFormulario((previo) => ({ ...previo, motivo_id: evento.target.value }))}
                >
                  {motivosOfrecidos.map((motivo) => <MenuItem key={motivo.id} value={motivo.id}>{motivo.nombre}</MenuItem>)}
                </Select>
                {errores.motivo_id ? <FormHelperText>{errores.motivo_id}</FormHelperText> : null}
              </FormControl>
              <TextField
                label="Nota (opcional)"
                placeholder="Ej.: remito 0012-00034"
                slotProps={{ inputLabel: { shrink: true } }}
                value={formulario.nota}
                onChange={(evento) => setFormulario((previo) => ({ ...previo, nota: evento.target.value }))}
                error={Boolean(errores.nota)}
                helperText={errores.nota}
              />
              <Stack
                direction="row"
                justifyContent="space-between"
                alignItems="center"
                spacing={2}
                sx={{ px: 2, py: 1.5, bgcolor: 'background.default', borderRadius: (tema) => `${tema.shape.borderRadius}px` }}
              >
                <Typography variant="b">Stock resultante</Typography>
                <Typography variant="b" role={avisoStock ? undefined : 'status'} sx={{ fontWeight: 700 }}>
                  {producto && deposito && !cargandoStock
                    ? `${deposito.nombre}: ${cantidadActual} → ${resultante === null || avisoStock ? '—' : resultante}`
                    : '—'}
                </Typography>
              </Stack>
              {avisoStock ? (
                <Alert severity="error" id="aviso-stock-insuficiente" role="status">
                  <AlertTitle>{TITULO_STOCK_INSUFICIENTE}</AlertTitle>
                  {avisoStock}
                </Alert>
              ) : null}
              <Typography variant="xs">
                Responsable: {responsable || '—'} · se registra automáticamente con fecha y hora.
              </Typography>
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          {registrado ? (
            <Button variant="contained" onClick={cerrar}>Cerrar</Button>
          ) : (
            <>
              <Button onClick={cerrar} disabled={enviando}>Cancelar</Button>
              <Button type="submit" variant="contained" disabled={enviando || cargando || cargandoStock || errorCarga || errorStock || Boolean(avisoStock)}>
                {enviando ? 'Registrando…' : 'Registrar'}
              </Button>
            </>
          )}
        </DialogActions>
      </Box>
    </Dialog>
  )
}
