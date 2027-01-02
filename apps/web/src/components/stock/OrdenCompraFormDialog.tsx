import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert, Box, Button, ButtonBase, Dialog, DialogActions, DialogContent, IconButton,
  MenuItem, Stack, TextField, Typography,
} from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import { TituloDialogo } from '../base/TituloDialogo'
import { useEmpresasAccesibles } from '../../hooks/useEmpresasAccesibles'
import { useProveedoresBasico } from '../../hooks/useProveedoresBasico'
import {
  useBuscarProductosOrden, useCrearOrdenCompra, usePersonasOrdenCompra, useProductosEnReposicion,
  type ProductoBuscado,
} from '../../hooks/useOrdenesCompra'
import {
  LARGO_MAXIMO_OBSERVACIONES, MAXIMO_CANTIDAD, formularioOrdenVacio, lineasParaRpc, mensajeDeErrorOrden,
  TOPE_SUGERIDOS, sumarSugeridos, unidadesDeLineas, validarOrden, type ErroresOrden, type FormularioOrden,
} from '../../lib/ordenesCompra'

type Props = {
  abierto: boolean
  onCerrar: () => void
  // `pedidoPor` es el nombre de la persona elegida en «Pedido por» (null si no hubo).
  onCreada: (ordenId: string, pedidoPor: string | null) => void
  // La empresa activa cambió con el diálogo abierto: se cierra con aviso (Principio VIII).
  onCambioEmpresa?: () => void
}

const MENSAJE_POR_DEFECTO = 'No pudimos crear la orden de compra. Intentá de nuevo.'
// Espera antes de buscar mientras la persona escribe.
const ESPERA_BUSQUEDA_MS = 250

// F-PRV-10: alta rápida de una orden de compra. Se arma en segundos aunque no se sepa el proveedor: el proveedor
// es opcional («Sin definir»), cualquier producto activo se puede agregar (buscador por SKU o nombre) y «Sumar los
// que están por faltar» trae los productos en alerta con su cantidad sugerida. La base valida empresa, proveedor,
// fecha, productos, «pedido por» y permiso: el diálogo solo muestra el resultado.
export function OrdenCompraFormDialog({ abierto, onCerrar, onCreada, onCambioEmpresa }: Props) {
  return (
    <Dialog open={abierto} onClose={onCerrar} fullWidth maxWidth="md" aria-labelledby="titulo-nueva-orden-compra">
      {/* El contenido se monta al abrir: cada apertura parte sin errores previos. */}
      <Contenido onCerrar={onCerrar} onCreada={onCreada} onCambioEmpresa={onCambioEmpresa} />
    </Dialog>
  )
}

function Contenido({ onCerrar, onCreada, onCambioEmpresa }: Omit<Props, 'abierto'>) {
  const { empresas, empresaActivaId, isLoading: cargandoEmpresas, isError: errorEmpresas } = useEmpresasAccesibles()
  const { proveedores, cargando: cargandoProveedores, hayError: errorProveedores } = useProveedoresBasico()
  const [formulario, setFormulario] = useState<FormularioOrden>(() => formularioOrdenVacio())
  // Líneas vigentes: «Sumar los que están por faltar» calcula el aviso sobre lo que hay al llegar la respuesta.
  const lineasVigentes = useRef(formulario.lineas)
  lineasVigentes.current = formulario.lineas
  const [intento, setIntento] = useState(false)
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null)
  const { crear, enviando } = useCrearOrdenCompra()
  const { obtener: obtenerSugeridos, cargando: cargandoSugeridos } = useProductosEnReposicion()
  const { buscar } = useBuscarProductosOrden()
  const { personas, cargando: cargandoPersonas, hayError: errorPersonas } = usePersonasOrdenCompra(formulario.empresa_id)
  const [mensajeSugeridos, setMensajeSugeridos] = useState<{ texto: string; severidad: 'info' | 'warning' | 'error' } | null>(null)
  // Buscador: el texto escrito y el resultado de la última búsqueda (con el texto al que corresponde).
  const [texto, setTexto] = useState('')
  const [busqueda, setBusqueda] = useState<{ texto: string; productos: ProductoBuscado[]; error: boolean } | null>(null)
  const ultimaBusqueda = useRef(0)
  // Empresa activa al abrir: si cambia, el diálogo se cierra con aviso (Principio VIII).
  const empresaAlAbrir = useRef<string | null | undefined>(undefined)

  useEffect(() => {
    // Con las empresas todavía cargando la activa llega como null: no es un cambio, es la carga.
    if (cargandoEmpresas) return
    if (empresaAlAbrir.current === undefined) {
      empresaAlAbrir.current = empresaActivaId
      return
    }
    if (empresaAlAbrir.current === empresaActivaId) return
    empresaAlAbrir.current = empresaActivaId
    onCambioEmpresa?.()
  }, [empresaActivaId, cargandoEmpresas, onCambioEmpresa])

  const proveedoresActivos = useMemo(() => proveedores.filter((proveedor) => proveedor.activo), [proveedores])

  // La empresa activa de la barra superior es el valor inicial de «Empresa de la compra»; con «Todas mis
  // empresas» no se preselecciona ninguna.
  useEffect(() => {
    if (!empresaActivaId) return
    setFormulario((previo) => (previo.empresa_id === '' ? { ...previo, empresa_id: empresaActivaId } : previo))
  }, [empresaActivaId])

  // «Pedido por» arranca en quien crea la orden; si la lista cambia (otra empresa) y la persona elegida ya no
  // está, vuelve a quien crea (o queda sin elegir).
  useEffect(() => {
    if (cargandoPersonas) return
    setFormulario((previo) => {
      if (previo.pedido_por !== '' && personas.some((persona) => persona.user_id === previo.pedido_por)) return previo
      const yo = personas.find((persona) => persona.es_actual)
      const pedidoPor = yo?.user_id ?? ''
      return pedidoPor === previo.pedido_por ? previo : { ...previo, pedido_por: pedidoPor }
    })
  }, [personas, cargandoPersonas])

  // Búsqueda mientras se escribe (con una pequeña espera). «Última petición gana».
  useEffect(() => {
    const buscado = texto.trim()
    if (buscado === '') {
      ultimaBusqueda.current += 1
      setBusqueda(null)
      return undefined
    }
    const temporizador = setTimeout(() => {
      void ejecutarBusqueda(buscado)
    }, ESPERA_BUSQUEDA_MS)
    return () => clearTimeout(temporizador)
    // `ejecutarBusqueda` solo depende de `buscar`, que es estable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texto])

  const ejecutarBusqueda = async (buscado: string) => {
    const peticion = ++ultimaBusqueda.current
    const resultado = await buscar(buscado)
    if (peticion !== ultimaBusqueda.current) return null
    if (!resultado.ok) {
      console.error('No pudimos buscar productos.', resultado.error)
      setBusqueda({ texto: buscado, productos: [], error: true })
      return null
    }
    setBusqueda({ texto: buscado, productos: resultado.productos, error: false })
    return resultado.productos
  }

  const cambiar = <C extends keyof FormularioOrden>(campo: C, valor: FormularioOrden[C]) => {
    setFormulario((previo) => ({ ...previo, [campo]: valor }))
  }

  // Agregar un producto que ya está en la lista suma una unidad (como la maqueta).
  const agregarProducto = (producto: ProductoBuscado) => {
    setFormulario((previo) => {
      const existe = previo.lineas.some((linea) => linea.producto_id === producto.producto_id)
      const lineas = existe
        ? previo.lineas.map((linea) => (
          linea.producto_id === producto.producto_id
            ? { ...linea, cantidad: String((Number(linea.cantidad) || 0) + 1) }
            : linea
        ))
        : [...previo.lineas, {
          producto_id: producto.producto_id,
          cantidad: '1',
          nombre: producto.nombre,
          sku: producto.sku,
          disponible: producto.disponible,
        }]
      return { ...previo, lineas }
    })
    setTexto('')
    setBusqueda(null)
    ultimaBusqueda.current += 1
    setMensajeSugeridos(null)
  }

  const alPresionarEnter = async (evento: KeyboardEvent) => {
    if (evento.key !== 'Enter') return
    // Enter en el buscador agrega el primer producto hallado: no envía el formulario.
    evento.preventDefault()
    const buscado = texto.trim()
    if (buscado === '') return
    const productos = busqueda?.texto === buscado && !busqueda.error ? busqueda.productos : await ejecutarBusqueda(buscado)
    if (productos && productos.length > 0) agregarProducto(productos[0])
  }

  const quitarLinea = (indice: number) => {
    setFormulario((previo) => ({ ...previo, lineas: previo.lineas.filter((_, i) => i !== indice) }))
  }

  const cambiarCantidad = (indice: number, cantidad: string) => {
    setFormulario((previo) => ({
      ...previo,
      lineas: previo.lineas.map((linea, i) => (i === indice ? { ...linea, cantidad } : linea)),
    }))
  }

  const sumarLosQueFaltan = async () => {
    setMensajeSugeridos(null)
    const resultado = await obtenerSugeridos(formulario.proveedor_id || null)
    if (!resultado.ok) {
      console.error('No pudimos cargar los productos en reposición.', resultado.error)
      setMensajeSugeridos({ texto: 'No pudimos cargar los productos que están por faltar. Intentá de nuevo.', severidad: 'error' })
      return
    }
    const sugeridos = resultado.productos.map((producto) => ({
      producto_id: producto.producto_id,
      nombre: producto.nombre,
      sku: producto.sku,
      disponible: producto.disponible,
      cantidad_sugerida: producto.cantidad_sugerida,
    }))
    // El resultado pudo llegar después de otra edición: se calcula sobre las líneas vigentes y se aplica con
    // el estado funcional, que parte de las mismas.
    const sumado = sumarSugeridos(lineasVigentes.current, sugeridos)
    setFormulario((previo) => ({ ...previo, lineas: sumarSugeridos(previo.lineas, sugeridos).lineas }))
    // La RPC corta en el tope: si llegó completa puede haber más productos por faltar que los devueltos.
    const hayMasQueElTope = sugeridos.length >= TOPE_SUGERIDOS
    const avisoTope = 'Hay más productos por faltar que los que se pueden sumar de una vez; revisá la orden y repetí si hace falta.'
    if (sumado.agregados === 0) {
      if (sugeridos.length === 0) {
        setMensajeSugeridos({ texto: 'No hay productos por faltar.', severidad: 'info' })
      } else if (hayMasQueElTope) {
        setMensajeSugeridos({ texto: avisoTope, severidad: 'warning' })
      } else {
        setMensajeSugeridos({ texto: 'Los productos que están por faltar ya están en la orden.', severidad: 'info' })
      }
    } else {
      let texto = `Sumamos ${sumado.agregados} ${sumado.agregados === 1 ? 'producto que está' : 'productos que están'} por faltar.`
      if (sumado.omitidosPorTope > 0) texto += ` Quedaron ${sumado.omitidosPorTope} afuera: una orden admite hasta 200 productos.`
      if (hayMasQueElTope) texto += ` ${avisoTope}`
      setMensajeSugeridos({ texto, severidad: hayMasQueElTope ? 'warning' : 'info' })
    }
  }

  const errores: ErroresOrden = intento ? validarOrden(formulario) : {}
  const unidades = unidadesDeLineas(formulario.lineas)

  const enviar = async (evento: FormEvent) => {
    evento.preventDefault()
    if (enviando) return
    setIntento(true)
    setErrorEnvio(null)
    if (Object.keys(validarOrden(formulario)).length > 0) return

    const resultado = await crear({
      empresa_id: formulario.empresa_id,
      proveedor_id: formulario.proveedor_id,
      fecha: formulario.fecha,
      pedido_por: formulario.pedido_por,
      observaciones: formulario.observaciones,
      items: lineasParaRpc(formulario.lineas),
    })
    if (!resultado.ok) {
      setErrorEnvio(mensajeDeErrorOrden(resultado.error, MENSAJE_POR_DEFECTO))
      return
    }
    const persona = personas.find((otra) => otra.user_id === formulario.pedido_por)
    onCreada(resultado.id, persona?.nombre ?? null)
  }

  const cerrar = () => {
    if (enviando) return
    onCerrar()
  }

  const buscado = texto.trim()
  const busquedaVigente = busqueda !== null && busqueda.texto === buscado ? busqueda : null

  return (
    <form onSubmit={(evento) => void enviar(evento)} noValidate>
      <TituloDialogo id="titulo-nueva-orden-compra" onCerrar={cerrar}>Nueva orden de compra</TituloDialogo>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {errorEnvio ? <Alert severity="error">{errorEnvio}</Alert> : null}
          {errorEmpresas || errorProveedores || errorPersonas ? (
            <Alert severity="error">No pudimos cargar las empresas, los proveedores o las personas. Recargá la página para reintentar.</Alert>
          ) : null}

          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' } }}>
            <TextField
              select
              label="Empresa de la compra"
              value={formulario.empresa_id}
              onChange={(evento) => cambiar('empresa_id', evento.target.value)}
              error={Boolean(errores.empresa_id)}
              helperText={errores.empresa_id ?? 'La empresa activa de la barra superior es la que se usa por omisión.'}
              disabled={cargandoEmpresas || enviando}
              slotProps={{ select: { displayEmpty: true } }}
            >
              {empresas.map((opcion) => (
                <MenuItem key={opcion.id} value={opcion.id}>{opcion.nombre}</MenuItem>
              ))}
            </TextField>

            <TextField
              select
              label="Proveedor (opcional)"
              value={formulario.proveedor_id}
              onChange={(evento) => cambiar('proveedor_id', evento.target.value)}
              error={Boolean(errores.proveedor_id)}
              helperText={errores.proveedor_id}
              disabled={cargandoProveedores || enviando}
              slotProps={{ select: { displayEmpty: true } }}
            >
              <MenuItem value="">Sin definir</MenuItem>
              {proveedoresActivos.map((opcion) => (
                <MenuItem key={opcion.id} value={opcion.id}>{opcion.razon_social}</MenuItem>
              ))}
            </TextField>

            <TextField
              type="date"
              label="Fecha de la orden"
              value={formulario.fecha}
              onChange={(evento) => cambiar('fecha', evento.target.value)}
              error={Boolean(errores.fecha)}
              helperText={errores.fecha}
              disabled={enviando}
              slotProps={{ inputLabel: { shrink: true } }}
            />

            <TextField
              select
              label="Pedido por"
              value={formulario.pedido_por}
              onChange={(evento) => cambiar('pedido_por', evento.target.value)}
              helperText={!cargandoPersonas && personas.length === 0
                ? (errorPersonas
                  ? 'No pudimos cargar las personas: la orden queda pedida por quien la crea.'
                  : 'No hay personas para elegir: la orden queda pedida por quien la crea.')
                : undefined}
              disabled={cargandoPersonas || enviando}
              slotProps={{ select: { displayEmpty: true } }}
            >
              <MenuItem value="">Quien crea la orden</MenuItem>
              {personas.map((persona) => (
                <MenuItem key={persona.user_id} value={persona.user_id}>{`${persona.nombre} · ${persona.rol}`}</MenuItem>
              ))}
            </TextField>
          </Box>

          <Box sx={{ border: 1, borderColor: 'divider', borderRadius: (tema) => `${tema.shape.borderRadius}px` }}>
            {formulario.lineas.map((linea, indice) => {
              const errorLinea = errores.porLinea?.[indice]?.cantidad
              const nombre = linea.nombre ?? 'Producto'
              return (
                <Box
                  key={linea.producto_id}
                  sx={{
                    display: 'grid', gap: 1.5, alignItems: 'center', px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider',
                    gridTemplateColumns: 'minmax(0, 1fr) 140px auto',
                  }}
                >
                  <Box>
                    <Typography variant="b" sx={{ fontWeight: 600 }}>{nombre}</Typography>
                    <Typography variant="xs" component="p">
                      {`${linea.sku ?? '—'}${typeof linea.disponible === 'number' ? ` · disponible ${linea.disponible}` : ''}`}
                    </Typography>
                  </Box>
                  <TextField
                    size="small"
                    type="number"
                    value={linea.cantidad}
                    onChange={(evento) => cambiarCantidad(indice, evento.target.value)}
                    error={Boolean(errorLinea)}
                    helperText={errorLinea}
                    disabled={enviando}
                    slotProps={{ htmlInput: { min: 1, max: MAXIMO_CANTIDAD, 'aria-label': `Cantidad a pedir de ${nombre}`, style: { textAlign: 'center' } } }}
                  />
                  <IconButton aria-label={`Quitar ${nombre}`} onClick={() => quitarLinea(indice)} disabled={enviando}>
                    <CloseIcon fontSize="small" />
                  </IconButton>
                </Box>
              )
            })}

            <Box sx={{ px: 2, py: 1.5 }}>
              <TextField
                fullWidth
                size="small"
                value={texto}
                onChange={(evento) => setTexto(evento.target.value)}
                onKeyDown={(evento) => void alPresionarEnter(evento)}
                placeholder="Escribí el SKU o el nombre, y Enter"
                disabled={enviando}
                slotProps={{ htmlInput: { 'aria-label': 'Agregar producto', maxLength: 100 } }}
              />
              {busquedaVigente ? (
                <Box sx={{ mt: 0.5, border: 1, borderColor: 'divider', borderRadius: (tema) => `${tema.shape.borderRadius}px` }}>
                  {busquedaVigente.error ? (
                    <Typography variant="s" sx={{ p: 1.5 }} role="alert">No pudimos buscar productos. Intentá de nuevo.</Typography>
                  ) : busquedaVigente.productos.length === 0 ? (
                    <Typography variant="s" sx={{ p: 1.5 }} role="status">No encontramos productos.</Typography>
                  ) : (
                    busquedaVigente.productos.map((producto) => (
                      <ButtonBase
                        key={producto.producto_id}
                        onClick={() => agregarProducto(producto)}
                        sx={{
                          display: 'flex', width: '100%', justifyContent: 'space-between', px: 2, py: 1.25, textAlign: 'left',
                          borderBottom: 1, borderColor: 'divider',
                        }}
                      >
                        <Typography variant="b" sx={{ fontWeight: 600 }}>{producto.nombre}</Typography>
                        <Typography variant="xs">{producto.sku ?? '—'}</Typography>
                      </ButtonBase>
                    ))
                  )}
                </Box>
              ) : null}
            </Box>

            <Stack
              direction="row"
              justifyContent="space-between"
              alignItems="center"
              useFlexGap
              flexWrap="wrap"
              spacing={1}
              sx={{ px: 2, py: 1.5, borderTop: 1, borderColor: 'divider' }}
            >
              <Button variant="outlined" size="small" onClick={() => void sumarLosQueFaltan()} disabled={cargandoSugeridos || enviando}>
                Sumar los que están por faltar
              </Button>
              <Typography variant="s">{`${unidades} unidades a pedir`}</Typography>
            </Stack>
          </Box>
          {errores.lineas ? <Typography variant="xs" color="error" role="alert">{errores.lineas}</Typography> : null}
          {mensajeSugeridos ? <Alert severity={mensajeSugeridos.severidad} role="status">{mensajeSugeridos.texto}</Alert> : null}

          <TextField
            label="Observaciones (opcional)"
            value={formulario.observaciones}
            onChange={(evento) => cambiar('observaciones', evento.target.value)}
            error={Boolean(errores.observaciones)}
            helperText={errores.observaciones ?? `${formulario.observaciones.trim().length}/${LARGO_MAXIMO_OBSERVACIONES}`}
            multiline
            minRows={2}
            disabled={enviando}
            slotProps={{ htmlInput: { maxLength: LARGO_MAXIMO_OBSERVACIONES } }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={cerrar} disabled={enviando}>Cancelar</Button>
        <Button type="submit" variant="contained" disabled={enviando}>
          {enviando ? 'Creando…' : 'Crear orden'}
        </Button>
      </DialogActions>
    </form>
  )
}
