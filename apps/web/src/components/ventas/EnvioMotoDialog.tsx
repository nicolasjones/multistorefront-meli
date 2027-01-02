import { type FormEvent, type MutableRefObject, useEffect, useRef, useState } from 'react'
import {
  Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, FormControlLabel, Stack, Switch,
  TextField, Typography,
} from '@mui/material'
import {
  CLIENTE_MAXIMO,
  MOTIVOS_ENVIO_MOTO,
  type ComprobanteParaEnvio,
  type MotivoEnvioMoto,
  type EnvioMoto,
  type ErroresEnvioMoto,
  type FormularioEnvioMoto,
  FORMULARIO_ENVIO_MOTO_VACIO,
  CANTIDAD_ITEM_MAXIMA,
  ITEMS_CAMBIO_MAXIMO,
  type ItemCambioEnvioMoto,
  validarItemsCambio,
  GUIA_MAXIMO,
  MENSAJERO_MAXIMO,
  actualizarEnvioMoto,
  aFormulario,
  codigoDeError,
  comprobantesParaEnvioMoto,
  esConflicto,
  mensajeDeErrorEnvioMoto,
  registrarEnvioMoto,
  validarEnvioMoto,
} from '../../lib/ventas/enviosMoto'
import { listarItemsEnvioMoto, type ItemEnvioMoto } from '../../lib/ventas/enviosMotoMercaderia'
import { buscarProductoPorCodigoBarras } from '../../lib/ventasMostrador'
import { TituloDialogo } from '../base/TituloDialogo'
import { BuscadorMostrador } from './BuscadorMostrador'

type Props = {
  open: boolean
  // Sin envío = alta; con envío = edición (carga sus datos y usa su `actualizado_en` como bloqueo).
  envio?: EnvioMoto | null
  // Tienda del filtro de la pantalla (`null` = todas): acota las facturas que se ofrecen.
  empresaId: string | null
  // Tiendas accesibles: con «Todas las tiendas» y más de una, Cambio y Devolución no saben a qué tienda pertenecen.
  empresas?: ReadonlyArray<{ id: string; nombre: string }>
  onCerrar: () => void
  // `descontado`: un Cambio recién registrado, que ya descontó del stock lo que lleva el mensajero.
  onGuardado: (edicion: boolean, descontado?: boolean) => void
  // Ante un conflicto de edición: recargar el listado con los datos de la otra persona.
  onRecargar?: () => void
}

const ESPERA_BUSQUEDA_MS = 300
const AVISO_ELEGIR_TIENDA = 'Elegí una tienda para registrar un cambio o una devolución'

// Diálogo Registrar / Editar envío en moto (F-VTA-24, FR-004 y FR-005). No está dibujado en el
// prototipo (decisión abierta de detalle 1): usa los componentes del kit. La base es la autoridad;
// acá se valida antes de viajar y se traducen sus errores.
export function EnvioMotoDialog({ open, ...resto }: Props) {
  // Mientras se guarda no se cierra con Escape ni con un clic afuera: el resultado se aplica igual y la persona
  // quedaría sin ver el aviso ni el error.
  const enVuelo = useRef(false)
  return (
    <Dialog open={open} onClose={() => { if (!enVuelo.current) resto.onCerrar() }} fullWidth maxWidth="sm" aria-labelledby="titulo-envio-moto">
      {/* El formulario se monta al abrir: cada apertura parte de los datos vigentes. */}
      <Formulario {...resto} enVuelo={enVuelo} />
    </Dialog>
  )
}

function Formulario({ envio = null, empresaId, empresas = [], onCerrar, onGuardado, onRecargar, enVuelo }: Omit<Props, 'open'> & { enVuelo: MutableRefObject<boolean> }) {
  const edicion = envio !== null
  const [motivo, setMotivo] = useState<MotivoEnvioMoto>('venta')
  // Cambio y Devolución usan la tienda del filtro; con «Todas las tiendas» y más de una, hay que elegir una.
  const empresaDestino = empresaId ?? (empresas.length === 1 ? empresas[0].id : null)
  const motivoHabilitado = (valor: MotivoEnvioMoto) => valor === 'venta' || empresaDestino !== null
  const [formulario, setFormulario] = useState<FormularioEnvioMoto>(envio ? aFormulario(envio) : FORMULARIO_ENVIO_MOTO_VACIO)
  const [errores, setErrores] = useState<ErroresEnvioMoto>({})
  const [errorServidor, setErrorServidor] = useState<{ texto: string; conflicto: boolean } | null>(null)
  const [guardando, setGuardando] = useState(false)
  // Productos que lleva el mensajero en un Cambio.
  const [items, setItems] = useState<ItemCambioEnvioMoto[]>([])
  const [errorItems, setErrorItems] = useState<string | null>(null)
  // Al editar un Cambio, los productos que lleva se ven de solo lectura (FR-011): el stock ya salió y no se toca.
  const [itemsEnvio, setItemsEnvio] = useState<ItemEnvioMoto[] | null>(null)
  const editaCambio = edicion && envio?.motivo === 'cambio'
  useEffect(() => {
    if (!editaCambio || !envio) return
    let vigente = true
    listarItemsEnvioMoto(envio.id)
      .then((lista) => { if (vigente) setItemsEnvio(lista.filter((i) => i.sentido === 'lleva')) })
      .catch((falla) => {
        console.error('No pudimos cargar los productos del envío.', codigoDeError(falla))
        if (vigente) setItemsEnvio([])
      })
    return () => { vigente = false }
  }, [editaCambio, envio])

  // Selector de facturas elegibles (solo alta), con espera al tipear.
  const [busqueda, setBusqueda] = useState('')
  const [opciones, setOpciones] = useState<ComprobanteParaEnvio[]>([])
  const [cargandoOpciones, setCargandoOpciones] = useState(!edicion)
  const [errorOpciones, setErrorOpciones] = useState(false)
  // Se incrementa para volver a pedir las facturas tras un error.
  const [reintento, setReintento] = useState(0)
  const [comprobante, setComprobante] = useState<ComprobanteParaEnvio | null>(null)

  useEffect(() => {
    if (edicion) return
    let vigente = true
    setCargandoOpciones(true)
    const espera = setTimeout(() => {
      void (async () => {
        try {
          const lista = await comprobantesParaEnvioMoto({ empresaId, busqueda })
          if (!vigente) return
          setOpciones(lista)
          setErrorOpciones(false)
        } catch (falla) {
          if (!vigente) return
          console.error('No pudimos cargar las facturas para el envío.', codigoDeError(falla))
          setOpciones([])
          setErrorOpciones(true)
        }
        if (vigente) setCargandoOpciones(false)
      })()
    }, busqueda === '' ? 0 : ESPERA_BUSQUEDA_MS)
    return () => {
      vigente = false
      clearTimeout(espera)
    }
  }, [busqueda, empresaId, edicion, reintento])

  const cambiar = (campo: 'cliente' | 'mensajero' | 'guia' | 'costo_envio' | 'abono') => (valor: string) => {
    setFormulario((actual) => ({ ...actual, [campo]: valor }))
    if (campo !== 'guia' && errores[campo]) setErrores((actual) => ({ ...actual, [campo]: undefined }))
  }

  // Un producto ya elegido suma una unidad en lugar de duplicarse.
  const agregarProducto = (producto: { producto_id: string; nombre: string }) => {
    setErrorItems(null)
    setItems((actual) => {
      const existente = actual.find((i) => i.producto_id === producto.producto_id)
      if (existente) {
        return actual.map((i) => (i.producto_id === producto.producto_id ? { ...i, cantidad: Math.min(i.cantidad + 1, CANTIDAD_ITEM_MAXIMA) } : i))
      }
      return actual.length >= ITEMS_CAMBIO_MAXIMO ? actual : [...actual, { ...producto, cantidad: 1 }]
    })
  }
  const cambiarCantidad = (id: string, cantidad: number) => {
    setErrorItems(null)
    setItems((actual) => actual.map((i) => (i.producto_id === id ? { ...i, cantidad } : i)))
  }
  const quitarProducto = (id: string) => setItems((actual) => actual.filter((i) => i.producto_id !== id))

  const enviar = async (event: FormEvent) => {
    event.preventDefault()
    if (enVuelo.current) return
    setErrorServidor(null)
    const nuevos = validarEnvioMoto(
      formulario,
      { requerido: !edicion && motivo === 'venta', elegido: comprobante !== null },
      { requerido: !edicion && motivo !== 'venta' },
    )
    setErrores(nuevos)
    const problemaItems = !edicion && motivo === 'cambio' ? validarItemsCambio(items) : null
    setErrorItems(problemaItems)
    if (Object.keys(nuevos).length > 0 || problemaItems) return
    enVuelo.current = true
    setGuardando(true)
    try {
      if (envio) await actualizarEnvioMoto(envio, formulario)
      else if (motivo === 'venta' && comprobante) await registrarEnvioMoto({ motivo, comprobanteId: comprobante.id }, formulario)
      else if (motivo === 'cambio' && empresaDestino) await registrarEnvioMoto({ motivo, empresaId: empresaDestino, items }, formulario)
      else if (motivo === 'devolucion' && empresaDestino) await registrarEnvioMoto({ motivo, empresaId: empresaDestino }, formulario)
      onGuardado(edicion, !edicion && motivo === 'cambio')
    } catch (error) {
      setErrorServidor({
        texto: mensajeDeErrorEnvioMoto(error, edicion
          ? 'No pudimos guardar el envío. Intentá de nuevo.'
          : 'No pudimos registrar el envío. Intentá de nuevo.'),
        conflicto: esConflicto(error),
      })
    } finally {
      enVuelo.current = false
      setGuardando(false)
    }
  }

  return (
    <Box component="form" onSubmit={enviar} noValidate>
      <TituloDialogo id="titulo-envio-moto" onCerrar={guardando ? undefined : onCerrar}>
        {edicion ? 'Editar envío en moto' : 'Registrar envío en moto'}
      </TituloDialogo>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {errorServidor ? (
            <Alert
              severity="error"
              action={errorServidor.conflicto && onRecargar ? <Button color="inherit" onClick={onRecargar}>Recargar</Button> : undefined}
            >
              {errorServidor.texto}
            </Alert>
          ) : null}
          {!edicion ? (
            <Stack spacing={0.5}>
              <Stack direction="row" spacing={1} role="group" aria-label="Motivo del envío">
                {MOTIVOS_ENVIO_MOTO.map((m) => (
                  <Button
                    key={m.valor}
                    size="small"
                    variant={motivo === m.valor ? 'contained' : 'outlined'}
                    aria-pressed={motivo === m.valor}
                    disabled={guardando || !motivoHabilitado(m.valor)}
                    onClick={() => { setMotivo(m.valor); setErrores({}) }}
                  >
                    {m.etiqueta}
                  </Button>
                ))}
              </Stack>
              {empresaDestino === null ? (
                <Typography variant="xs" color="text.secondary">{AVISO_ELEGIR_TIENDA}</Typography>
              ) : null}
            </Stack>
          ) : null}
          {edicion && envio && envio.motivo !== 'venta' ? (
            <TextField label="Cliente" value={envio.cliente ?? ''} disabled fullWidth />
          ) : edicion && envio ? (
            <TextField
              label="Comprobante"
              value={`${envio.comprobante_numero ?? ''} · ${envio.cliente ?? 'Sin cliente'}`}
              disabled
              fullWidth
            />
          ) : motivo !== 'venta' ? (
            <TextField
              label="Cliente"
              value={formulario.cliente}
              onChange={(e) => cambiar('cliente')(e.target.value)}
              error={Boolean(errores.cliente)}
              helperText={errores.cliente}
              required
              autoComplete="off"
              disabled={guardando}
              slotProps={{ htmlInput: { maxLength: CLIENTE_MAXIMO + 20 } }}
              fullWidth
            />
          ) : (
            <Autocomplete
              options={opciones}
              value={comprobante}
              loading={cargandoOpciones}
              disabled={guardando}
              onChange={(_, elegido) => {
                setComprobante(elegido)
                setErrores((actual) => ({ ...actual, comprobante: undefined }))
              }}
              inputValue={busqueda}
              onInputChange={(_, texto, razon) => { if (razon === 'input' || razon === 'clear') setBusqueda(texto) }}
              filterOptions={(todas) => todas}
              getOptionLabel={(c) => `${c.numero} · ${c.cliente ?? 'Sin cliente'}`}
              getOptionKey={(c) => c.id}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              noOptionsText={errorOpciones ? 'No pudimos cargar las facturas' : 'No hay facturas con envío en moto sin registrar'}
              loadingText="Buscando facturas…"
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Comprobante"
                  required
                  placeholder="Buscá por número o cliente"
                  error={Boolean(errores.comprobante) || errorOpciones}
                  helperText={errores.comprobante ?? (errorOpciones ? 'No pudimos cargar las facturas. Tocá «Reintentar» para volver a pedirlas.' : 'Solo facturas con forma de envío «Moto» que todavía no tienen envío.')}
                />
              )}
            />
          )}
          {errorOpciones && !edicion && motivo === 'venta' ? (
            <Button size="small" onClick={() => setReintento((n) => n + 1)} sx={{ alignSelf: 'flex-start' }}>Reintentar</Button>
          ) : null}
          {editaCambio && itemsEnvio && itemsEnvio.length > 0 ? (
            <Stack spacing={0.5}>
              <Typography variant="subtitle2" component="h3">Productos que lleva</Typography>
              <Stack component="ul" spacing={0.5} sx={{ listStyle: 'none', p: 0, m: 0 }} aria-label="Productos que lleva">
                {itemsEnvio.map((i) => <Typography component="li" key={i.id}>{i.producto} × {i.cantidad}</Typography>)}
              </Stack>
              <Typography variant="xs" color="text.secondary">Ya salieron del stock: editar el envío no los cambia.</Typography>
            </Stack>
          ) : null}
          {!edicion && motivo === 'cambio' && empresaDestino ? (
            <Stack spacing={1}>
              <Typography variant="subtitle2" component="h3">Productos que lleva</Typography>
              <BuscadorMostrador
                empresaId={empresaDestino}
                deshabilitado={guardando || items.length >= ITEMS_CAMBIO_MAXIMO}
                onAgregar={(p) => agregarProducto({ producto_id: p.producto_id, nombre: p.nombre })}
                onEscanear={async (codigo) => {
                  const p = await buscarProductoPorCodigoBarras(codigo)
                  if (p) agregarProducto({ producto_id: p.producto_id, nombre: p.nombre })
                }}
              />
              {items.length === 0 ? (
                <Typography variant="xs" color={errorItems ? 'error' : 'text.secondary'} role={errorItems ? 'alert' : undefined}>
                  {errorItems ?? 'Todavía no elegiste productos. Se descuentan del stock al registrar el envío.'}
                </Typography>
              ) : (
                <Stack component="ul" spacing={1} sx={{ listStyle: 'none', p: 0, m: 0 }} aria-label="Productos que lleva">
                  {items.map((item) => (
                    <Stack component="li" key={item.producto_id} direction="row" spacing={1} alignItems="center">
                      <Typography sx={{ flex: 1 }}>{item.nombre}</Typography>
                      <TextField
                        size="small"
                        type="number"
                        label={`Cantidad de ${item.nombre}`}
                        value={item.cantidad}
                        disabled={guardando}
                        onChange={(e) => cambiarCantidad(item.producto_id, Number(e.target.value))}
                        slotProps={{ htmlInput: { min: 1, max: CANTIDAD_ITEM_MAXIMA, step: 1 } }}
                        sx={{ width: 110 }}
                      />
                      <Button size="small" disabled={guardando} onClick={() => quitarProducto(item.producto_id)} aria-label={`Quitar ${item.nombre}`}>
                        Quitar
                      </Button>
                    </Stack>
                  ))}
                  {errorItems ? <Typography variant="xs" color="error" role="alert">{errorItems}</Typography> : null}
                </Stack>
              )}
            </Stack>
          ) : null}
          <TextField
            label="Mensajero"
            value={formulario.mensajero}
            onChange={(e) => cambiar('mensajero')(e.target.value)}
            error={Boolean(errores.mensajero)}
            helperText={errores.mensajero}
            required
            autoComplete="off"
            disabled={guardando}
            slotProps={{ htmlInput: { maxLength: MENSAJERO_MAXIMO + 20 } }}
            fullWidth
          />
          <TextField
            label="Guía"
            value={formulario.guia}
            onChange={(e) => cambiar('guia')(e.target.value)}
            helperText="Opcional."
            autoComplete="off"
            disabled={guardando}
            slotProps={{ htmlInput: { maxLength: GUIA_MAXIMO } }}
            fullWidth
          />
          <TextField
            label="Costo de envío"
            value={formulario.costo_envio}
            onChange={(e) => cambiar('costo_envio')(e.target.value)}
            error={Boolean(errores.costo_envio)}
            helperText={errores.costo_envio}
            required
            autoComplete="off"
            disabled={guardando}
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            fullWidth
          />
          <TextField
            label="Abona al recibir"
            value={formulario.abono}
            onChange={(e) => cambiar('abono')(e.target.value)}
            error={Boolean(errores.abono)}
            helperText={errores.abono ?? 'Lo que el cliente paga en efectivo al recibir.'}
            required
            autoComplete="off"
            disabled={guardando}
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            fullWidth
          />
          <FormControlLabel
            control={
              <Switch
                checked={formulario.enviado}
                disabled={guardando}
                onChange={(e) => setFormulario((actual) => ({ ...actual, enviado: e.target.checked }))}
              />
            }
            label="Enviado"
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCerrar} disabled={guardando}>Cancelar</Button>
        <Button type="submit" variant="contained" disabled={guardando}>
          {guardando ? 'Guardando…' : edicion ? 'Guardar cambios' : 'Registrar envío'}
        </Button>
      </DialogActions>
    </Box>
  )
}
