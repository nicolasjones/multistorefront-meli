import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Alert, Button, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  TextField, Typography,
} from '@mui/material'
import { useEmpresasAccesibles } from '../../hooks/useEmpresasAccesibles'
import { useListarCuentasCobro } from '../../hooks/useListarCuentasCobro'
import { formatearImporteHistorial } from '../../lib/formatoHistorial'
import { mensajeDeErrorComprobante, type Comprobante } from '../../lib/ventas'
import { MENSAJE_ERROR_ACTUALIZAR_PRECIOS, MENSAJE_PRECIOS_CAMBIARON, marcaListaLinea, marcaTotalLinea, rotuloEscalaLinea } from '../../lib/ventasLineas'
import { etiquetaCuentaCobro } from '../../lib/ventas/cuentasCobro'
import { puedeRegistrarCobro, registrarCobro } from '../../lib/ventas/cobros'
import { confirmarComprobante, esFaltanteDeStock } from '../../lib/ventasConfirmacion'
import { listarFormasPago, type FormaPago } from '../../lib/ventas/formasPago'
import {
  MENSAJE_PRODUCTO_NO_ENCONTRADO, MENSAJE_SIN_CONSUMIDOR_FINAL, agregarProductoAVenta, buscarProductoPorCodigoBarras,
  mensajeDePreciosCambiaronCobro, esPreciosCambiaron, huboCambioDePrecios, mensajeDeCobroVenta, mensajeDeConfirmarVenta, mensajeDeEscaneo,
  mensajeDescarteVenta, obtenerConsumidorFinal, repreciarVenta, CANTIDAD_MAXIMA_MOSTRADOR, cambiarCantidadLinea, quitarLinea, releerVenta, precioConIva,
  MENSAJE_AVISO_SIN_STOCK, MENSAJE_ERROR_STOCK, MENSAJE_CANTIDAD_MOSTRADOR, MENSAJE_LIMITE_LINEAS, lineaSinStockSuficiente,
  type ClaveLinea, type SugerenciaProducto,
} from '../../lib/ventasMostrador'
import { useStockMostrador } from '../../hooks/useStockMostrador'
import { MarcaStock } from '../../components/ventas/MarcaStock'
import { ControlCantidad } from '../../components/ventas/ControlCantidad'
import { BuscadorMostrador } from '../../components/ventas/BuscadorMostrador'
import { AvisoPreciosCambiaron } from '../../components/ventas/AvisoPreciosCambiaron'
import { AvisoBanderaPromociones } from '../../components/ventas/AvisoBanderaPromociones'
import { useBanderaPromociones } from '../../hooks/useBanderaPromociones'
import { avisoCambioBandera } from '../../lib/avisoBanderaPromociones'
import { PrecioLineaPromocion } from '../../components/ventas/PrecioLineaPromocion'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../../components/estados/EstadosPagina'
import { EncabezadoPagina } from '../../components/pagina/EncabezadoPagina'
import { ContenedorSeccion } from '../../components/pagina/ContenedorSeccion'
import { ContextoOrganizacionActiva } from '../../components/pagina/ContextoOrganizacionActiva'

// Cola única de la venta: lo escaneado, lo elegido en la búsqueda y los cambios de cantidad o quitar se aplican en orden.
type Pendiente = { empresa: string } & (
  | { codigo: string }
  | { productoId: string }
  | { cantidad: number; linea: ClaveLinea }
  | { delta: number; linea: ClaveLinea }
  | { quitar: ClaveLinea }
)

export const TITULO_MOSTRADOR = 'Venta de mostrador'

export const MENSAJE_SIN_TIENDA_ACTIVA = 'Elegí una tienda en la barra superior para escanear.'
// Cantidad fuera de rango o demasiadas líneas: la base lo rechaza con 22023 y la venta queda como estaba.
const mensajeDeCorreccion = (error: unknown): string => {
  const e = error as { code?: string; hint?: string } | null
  if (e?.code === '22023' && e.hint === 'cantidad') return MENSAJE_CANTIDAD_MOSTRADOR
  if (e?.code === '22023' && e.hint === 'lineas') return MENSAJE_LIMITE_LINEAS
  return mensajeDeErrorComprobante(error, MENSAJE_ERROR_CORREGIR_LINEA)
}
export const MENSAJE_ERROR_RELEER_VENTA = 'No pudimos actualizar la pantalla. Recargá la venta antes de cobrar.'
export const MENSAJE_ERROR_CORREGIR_LINEA = 'No pudimos actualizar la venta. Probá de nuevo.'
export const MENSAJE_ERROR_FORMAS_PAGO = 'No pudimos cargar las formas de pago de esta tienda. Probá de nuevo.'
// Lectura base de la bandera al abrir la venta: si falla se reintenta (espera creciente) hasta este tope.
const INTENTOS_BASE_BANDERA = 4
const ESPERA_REINTENTO_BASE_BANDERA_MS = 5_000

// Venta de mostrador con lector de código de barras (F-VTA-31, MSF-329; FR-002…FR-005). La venta en curso es una
// factura `borrador` (canal Mostrador, Consumidor final, empresa activa) que se crea al primer escaneo. La base
// calcula precios y totales. Al cambiar la empresa activa la venta en curso se descarta con aviso (Principio VIII).
export function VentaMostrador() {
  const { empresas, empresaActivaId, isLoading: cargandoEmpresas, isError: errorEmpresas, refetch } = useEmpresasAccesibles()
  const [venta, setVentaEstado] = useState<Comprobante | null>(null)
  const [errorEscaneo, setErrorEscaneo] = useState<string | null>(null)
  const [errorVenta, setErrorVenta] = useState<string | null>(null)
  const [errorFormas, setErrorFormas] = useState<string | null>(null)
  const [avisoDescarte, setAvisoDescarte] = useState<string | null>(null)
  // Aviso informativo de precios (FR-017/FR-018): una promoción venció o empezó entre escaneos, o la base rechazó el cobro.
  const [avisoPrecios, setAvisoPrecios] = useState<string | null>(null)
  const [cobrada, setCobrada] = useState<{ numero: string; total: number } | null>(null)
  const [cobrando, setCobrando] = useState(false)
  // Elementos de la cola sin terminar: con algo pendiente no se cobra (se cobraría una venta vieja).
  const [enCola, setEnCola] = useState(0)
  const [confirmadaId, setConfirmadaId] = useState<string | null>(null)
  const [formas, setFormas] = useState<FormaPago[]>([])
  const [formaId, setFormaId] = useState('')
  const [cuentaId, setCuentaId] = useState('')
  const [puedeCobrar, setPuedeCobrar] = useState(true)
  // La venta en curso y el cliente por defecto se leen también desde refs: un escaneo en vuelo (o en cola) tiene
  // que usar el valor más reciente, no el del render en el que se encoló.
  const ventaRef = useRef<Comprobante | null>(null)
  const clienteRef = useRef<string | null>(null)
  // Códigos leídos (o productos elegidos en la búsqueda) mientras otro se resolvía: el lector USB tipea el siguiente
  // al instante. Antes se descartaban en silencio y la venta quedaba con el total corto (FR-002). Una sola cola.
  const pendientes = useRef<Pendiente[]>([])
  const enVuelo = useRef(false)
  // Empresa vigente para descartar respuestas que llegan después de cambiar de tienda.
  const empresaVigente = useRef<string | null>(null)
  useLayoutEffect(() => {
    empresaVigente.current = empresaActivaId
  }, [empresaActivaId])

  const setVenta = useCallback((valor: Comprobante | null) => {
    ventaRef.current = valor
    setVentaEstado(valor)
  }, [])

  // La venta de otra tienda no se muestra ni se cobra bajo la nueva (derivado, sin efecto).
  const ventaVigente = venta && venta.empresa_id === empresaActivaId ? venta : null
  const ventaDeOtraTienda = venta && venta.empresa_id !== empresaActivaId ? venta : null
  const descarte = avisoDescarte ?? (ventaDeOtraTienda ? mensajeDescarteVenta(ventaDeOtraTienda.empresa) : null)
  const exigeCuenta = formas.find((forma) => forma.id === formaId)?.exige_cuenta_cobro === true
  const cuentas = useListarCuentasCobro({ empresaId: empresaActivaId, estado: 'activas', pagina: 1, tamano: 200 })

  // MSF-937: valor de la bandera de promociones visto al abrir la venta; si cambia con la venta abierta se avisa.
  const { valor: banderaPromociones, releer: releerBandera } = useBanderaPromociones(ventaVigente !== null)
  // Base asociada a la venta que la leyó: con otra venta (o sin venta) deja de valer, sin efecto que la reinicie.
  const [base, setBase] = useState<{ ventaId: string; valor: boolean | null } | null>(null)
  const ventaVigenteId = ventaVigente?.id ?? null
  // Stock de las líneas (F-VTA-41): por tienda, venta y versión; tras cada guardado de líneas `updated_at` cambia y se vuelve a pedir.
  const stock = useStockMostrador(ventaVigente ? empresaActivaId : null, ventaVigenteId, ventaVigente?.updated_at ?? null)
  const banderaAlAbrir = base !== null && base.ventaId === ventaVigenteId ? base.valor : null
  // La base sale de una lectura hecha al abrir la venta (no del valor del montaje: el mostrador queda abierto todo el día).
  // Si esa lectura falla se reintenta con espera creciente hasta un tope; agotado, no hay base y no se avisa.
  useEffect(() => {
    if (ventaVigenteId === null) return
    let vigente = true
    let temporizador: number | undefined
    const leerBase = (intento: number) => {
      void releerBandera().then((leida) => {
        if (!vigente) return
        if (leida === null && intento < INTENTOS_BASE_BANDERA) {
          temporizador = window.setTimeout(() => leerBase(intento + 1), ESPERA_REINTENTO_BASE_BANDERA_MS * intento)
          return
        }
        setBase((previa) => (previa?.ventaId === ventaVigenteId && previa.valor !== null ? previa : { ventaId: ventaVigenteId, valor: leida }))
      })
    }
    leerBase(1)
    return () => {
      vigente = false
      window.clearTimeout(temporizador)
    }
  }, [ventaVigenteId, releerBandera])
  const avisoBandera = ventaVigente ? avisoCambioBandera(banderaAlAbrir, banderaPromociones) : null

  useEffect(() => {
    if (!empresaActivaId) return
    let vigente = true
    Promise.all([listarFormasPago(empresaActivaId), puedeRegistrarCobro(empresaActivaId)])
      .then(([lista, puede]) => {
        if (!vigente) return
        const activas = lista.filter((forma) => forma.activo)
        setFormas(activas)
        setFormaId((actual) => (activas.some((forma) => forma.id === actual) ? actual : (activas[0]?.id ?? '')))
        setCuentaId('')
        setPuedeCobrar(puede)
        setErrorFormas(null)
      })
      .catch((error) => {
        if (!vigente) return
        console.error('No se pudieron cargar las formas de pago del mostrador', error instanceof Error ? error.message : error)
        setFormas([])
        setFormaId('')
        // El fallo se avisa: si no, la pantalla parecía que la tienda no tiene formas de pago.
        setErrorFormas(MENSAJE_ERROR_FORMAS_PAGO)
      })
    return () => {
      vigente = false
    }
  }, [empresaActivaId])

  // Agrega un producto ya resuelto a la venta en curso (FR-002).
  const agregarResuelto = useCallback(async (productoId: string, empresa: string) => {
    let cliente = clienteRef.current
    if (!cliente) {
      cliente = await obtenerConsumidorFinal()
      if (!cliente) {
        setErrorEscaneo(MENSAJE_SIN_CONSUMIDOR_FINAL)
        return
      }
      clienteRef.current = cliente
    }
    const actual = ventaRef.current
    const base = actual && actual.empresa_id === empresa ? actual : null
    if (!base) setAvisoPrecios(null)
    const actualizada = await agregarProductoAVenta(base, empresa, cliente, productoId)
    if (empresaVigente.current === empresa) {
      if (huboCambioDePrecios(base, actualizada, productoId)) setAvisoPrecios(MENSAJE_PRECIOS_CAMBIARON)
      setVenta(actualizada)
      setAvisoDescarte(null)
    } else {
      // Cambió la tienda mientras se resolvía: esa venta no se muestra ni se cobra bajo la nueva, y se avisa
      // que se descartó (Principio VIII).
      setAvisoDescarte(mensajeDescarteVenta(actualizada.empresa))
    }
  }, [setVenta])

  // Cambia la cantidad de una línea o la quita (F-VTA-42) sobre la venta vigente. Ante un conflicto de versión o un
  // cambio de precios se avisa y se relee la venta: la base manda y no se pisa nada.
  const corregirLinea = useCallback(async (pendiente: Extract<Pendiente, { cantidad: number } | { delta: number } | { quitar: ClaveLinea }>) => {
    const actual = ventaRef.current
    if (!actual || actual.empresa_id !== pendiente.empresa) return
    const clave = 'quitar' in pendiente ? pendiente.quitar : pendiente.linea
    try {
      let despues: Comprobante
      if ('quitar' in pendiente) {
        despues = await quitarLinea(actual, clave)
      } else {
        // «−» y «+» son relativos a la cantidad de la venta al procesarlos (no a la que se veía al tocar): dos toques seguidos suman dos.
        const vigente = actual.lineas.find((l) => l.producto_id === clave.producto_id && l.deposito_id === clave.deposito_id)?.cantidad
        const cantidad = 'delta' in pendiente
          ? Math.min(Math.max((vigente ?? 1) + pendiente.delta, 1), CANTIDAD_MAXIMA_MOSTRADOR)
          : pendiente.cantidad
        despues = await cambiarCantidadLinea(actual, clave, cantidad)
      }
      if (empresaVigente.current !== pendiente.empresa) {
        setAvisoDescarte(mensajeDescarteVenta(despues.empresa))
        return
      }
      if (huboCambioDePrecios(actual, despues, clave.producto_id)) setAvisoPrecios(MENSAJE_PRECIOS_CAMBIARON)
      setErrorVenta(null)
      setVenta(despues)
    } catch (error) {
      if (esPreciosCambiaron(error)) setAvisoPrecios(MENSAJE_PRECIOS_CAMBIARON)
      else setErrorVenta(mensajeDeCorreccion(error))
      try {
        const fresca = await releerVenta(actual.id)
        if (empresaVigente.current === pendiente.empresa) setVenta(fresca)
      } catch (falla) {
        console.error('No se pudo releer la venta del mostrador', falla instanceof Error ? falla.message : falla)
        setErrorVenta(MENSAJE_ERROR_RELEER_VENTA)
      }
    }
  }, [setVenta])

  // Procesa un elemento de la cola: un código leído (se resuelve por su EAN-13), un producto elegido en la búsqueda o una
  // corrección de cantidad.
  const procesar = useCallback(async (pendiente: Pendiente) => {
    setErrorEscaneo(null)
    if ('cantidad' in pendiente || 'delta' in pendiente || 'quitar' in pendiente) {
      // El error de una corrección anterior no se borra al empezar la siguiente: solo cuando la venta se actualiza bien.
      await corregirLinea(pendiente)
      return
    }
    setErrorVenta(null)
    try {
      if ('productoId' in pendiente) {
        await agregarResuelto(pendiente.productoId, pendiente.empresa)
        return
      }
      const producto = await buscarProductoPorCodigoBarras(pendiente.codigo)
      if (!producto) {
        setErrorEscaneo(MENSAJE_PRODUCTO_NO_ENCONTRADO)
        return
      }
      await agregarResuelto(producto.producto_id, pendiente.empresa)
    } catch (error) {
      setErrorEscaneo(mensajeDeEscaneo(error))
    }
  }, [agregarResuelto, corregirLinea])

  // Escaneo (FR-002), producto elegido o corrección de la venta: si llega otro mientras el anterior todavía se resuelve, se encola (con la
  // tienda en la que se leyó) y se procesa en orden: no se pierde ninguno.
  const encolar = useCallback(async (pendiente: Pendiente) => {
    pendientes.current.push(pendiente)
    setEnCola((n) => n + 1)
    if (enVuelo.current) return
    enVuelo.current = true
    try {
      while (pendientes.current.length > 0) {
        const siguiente = pendientes.current.shift()
        if (!siguiente) break
        try {
          await procesar(siguiente)
        } finally {
          setEnCola((n) => n - 1)
        }
      }
    } finally {
      enVuelo.current = false
    }
  }, [procesar])

  const escanear = useCallback(async (codigo: string) => {
    if (!empresaActivaId) {
      setErrorEscaneo(MENSAJE_SIN_TIENDA_ACTIVA)
      return
    }
    await encolar({ codigo, empresa: empresaActivaId })
  }, [empresaActivaId, encolar])

  const cambiarCantidad = useCallback((linea: ClaveLinea, cambio: { cantidad: number } | { delta: number }) => {
    if (empresaActivaId) void encolar({ ...cambio, linea, empresa: empresaActivaId })
  }, [empresaActivaId, encolar])

  const quitar = useCallback((linea: ClaveLinea) => {
    if (empresaActivaId) void encolar({ quitar: linea, empresa: empresaActivaId })
  }, [empresaActivaId, encolar])

  const agregarSugerencia = useCallback(async (producto: SugerenciaProducto) => {
    if (!empresaActivaId) {
      setErrorEscaneo(MENSAJE_SIN_TIENDA_ACTIVA)
      return
    }
    await encolar({ productoId: producto.producto_id, empresa: empresaActivaId })
  }, [empresaActivaId, encolar])

  async function cobrar() {
    if (!ventaVigente || cobrando || enVuelo.current) return
    setCobrando(true)
    setErrorVenta(null)
    setAvisoPrecios(null)
    let fase: 'confirmar' | 'cobrar' = 'confirmar'
    try {
      // Si el cobro falló tras confirmar, el reintento no vuelve a confirmar ni duplica la venta.
      if (confirmadaId !== ventaVigente.id) {
        await confirmarComprobante(ventaVigente.id)
        setConfirmadaId(ventaVigente.id)
      }
      fase = 'cobrar'
      await registrarCobro(ventaVigente.id, {
        forma_pago_id: formaId,
        cuenta_cobro_id: exigeCuenta ? cuentaId : '',
        importe: String(ventaVigente.total_con_iva),
      })
      setCobrada({ numero: ventaVigente.numero, total: ventaVigente.total_con_iva })
      setVenta(null)
      setConfirmadaId(null)
      setAvisoPrecios(null)
    } catch (error) {
      if (fase === 'confirmar' && esPreciosCambiaron(error)) {
        // La base rechazó sin efectos: se re-guardan las mismas líneas, se muestra el total nuevo y NO se reintenta el cobro.
        try {
          setVenta(await repreciarVenta(ventaVigente))
          setAvisoPrecios(mensajeDePreciosCambiaronCobro(error))
        } catch (falla) {
          setErrorVenta(mensajeDeErrorComprobante(falla, MENSAJE_ERROR_ACTUALIZAR_PRECIOS))
        }
        return
      }
      if (fase === 'confirmar' && esFaltanteDeStock(error)) stock.reintentar()
      setErrorVenta(fase === 'confirmar' ? mensajeDeConfirmarVenta(error) : mensajeDeCobroVenta(error))
    } finally {
      setCobrando(false)
    }
  }

  if (cargandoEmpresas) return <EstadoCargaPagina />
  if (errorEmpresas) return <EstadoError descripcion="No pudimos cargar tus tiendas." reintentar={() => void refetch()} />

  const encabezado = (
    <EncabezadoPagina
      titulo={TITULO_MOSTRADOR}
      descripcion="Escaneá los productos y cobrá en el momento. Por defecto la venta es a Consumidor final."
      contexto={<ContextoOrganizacionActiva />}
    />
  )

  if (!empresaActivaId) {
    return (
      <ContenedorSeccion>
        {encabezado}
        <EstadoVacio
          titulo="Elegí una tienda"
          descripcion={
            empresas.length === 0
              ? 'No tenés tiendas asignadas para vender en el mostrador.'
              : 'La venta de mostrador es de una sola tienda: elegila en la barra superior.'
          }
        />
      </ContenedorSeccion>
    )
  }

  const total = ventaVigente?.total_con_iva ?? 0
  const sinFormas = formas.length === 0
  // Con la venta ya confirmada (cobro por reintentar) o cobrándose, las líneas no se tocan.
  const edicionBloqueada = cobrando || (ventaVigente !== null && confirmadaId === ventaVigente.id)
  const falta = !formaId || (exigeCuenta && !cuentaId)
  // Una línea sin fila de stock (lectura fallida o en curso) no se marca; con lectura en curso «Cobrar» espera, con lectura fallida no bloquea (D9).
  const filaDeStock = (linea: { producto_id: string | null; deposito_id: string | null }) =>
    stock.filas?.find((fila) => fila.producto_id === linea.producto_id && fila.deposito_id === linea.deposito_id) ?? null
  const hayLineaSinStock = ventaVigente !== null
    && ventaVigente.lineas.some((linea) => {
      const fila = filaDeStock(linea)
      return fila !== null && lineaSinStockSuficiente(fila.estado_stock, fila.disponible, linea.cantidad)
    })
  const cobroEsperaStock = ventaVigente !== null && ventaVigente.lineas.length > 0 && stock.cargando

  return (
    <ContenedorSeccion>
      {encabezado}
      <Stack spacing={2}>
        {descarte && (
          <Alert severity="info" role="status">
            {descarte}
          </Alert>
        )}
        <AvisoPreciosCambiaron mensaje={ventaVigente ? avisoPrecios : null} />
        <AvisoBanderaPromociones mensaje={avisoBandera} onCerrar={() => ventaVigenteId !== null && setBase({ ventaId: ventaVigenteId, valor: banderaPromociones })} />
        {cobrada && (
          <Alert severity="success" role="status" onClose={() => setCobrada(null)}>
            Venta cobrada · {cobrada.numero} · {formatearImporteHistorial(cobrada.total)}
          </Alert>
        )}
        <BuscadorMostrador empresaId={empresaActivaId} onEscanear={escanear} onAgregar={agregarSugerencia} deshabilitado={edicionBloqueada} error={errorEscaneo} />

        {!ventaVigente || ventaVigente.lineas.length === 0 ? (
          <EstadoVacio titulo="Todavía no hay productos" descripcion="Escaneá un código de barras o buscá un producto para empezar la venta." />
        ) : (
          <>
            {stock.error && (
              <Alert severity="warning" role="status" action={<Button color="inherit" size="small" onClick={stock.reintentar}>Reintentar</Button>}>
                {MENSAJE_ERROR_STOCK}
              </Alert>
            )}
            {hayLineaSinStock && <Alert severity="error" role="alert" id="aviso-sin-stock">{MENSAJE_AVISO_SIN_STOCK}</Alert>}
            <TableContainer tabIndex={0} role="region" aria-label="Productos de la venta (se desplaza)" component={Paper} variant="outlined">
              <Table size="small" aria-label="Productos de la venta">
                <TableHead>
                  <TableRow>
                    <TableCell>Producto</TableCell>
                    <TableCell>Stock</TableCell>
                    <TableCell align="right">Cantidad</TableCell>
                    <TableCell align="right">Precio</TableCell>
                    <TableCell align="right">Subtotal</TableCell>
                    <TableCell align="right">Quitar</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {ventaVigente.lineas.map((linea) => {
                    const marcaTotal = marcaTotalLinea(linea, ventaVigente.total_tramo_pct)
                    return (
                      <TableRow key={`${linea.producto_id ?? linea.id}-${linea.deposito_id}`}>
                        <TableCell>
                          <Typography component="span" sx={{ fontWeight: 600 }}>{linea.descripcion}</Typography>
                          <Typography component="span" variant="caption" color="text.secondary" display="block">
                            {linea.codigo ?? '—'} · {rotuloEscalaLinea(linea)}{marcaListaLinea(linea) ? ` · ${marcaListaLinea(linea)}` : ''}{marcaTotal ? ` · ${marcaTotal}` : ''}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          {(() => {
                            const fila = filaDeStock(linea)
                            return fila ? <MarcaStock estado={fila.estado_stock} disponible={fila.disponible} cantidad={linea.cantidad} /> : '—'
                          })()}
                        </TableCell>
                        <TableCell align="right">
                          <ControlCantidad
                            cantidad={linea.cantidad}
                            producto={linea.descripcion}
                            deshabilitado={edicionBloqueada}
                            onCambiar={(cambio) => linea.producto_id && cambiarCantidad({ producto_id: linea.producto_id, deposito_id: linea.deposito_id }, cambio)}
                          />
                        </TableCell>
                        <TableCell align="right">
                          <PrecioLineaPromocion linea={linea} formatear={formatearImporteHistorial}>
                            {formatearImporteHistorial(precioConIva(linea.precio_unitario, linea.alicuota_porcentaje))}
                          </PrecioLineaPromocion>
                        </TableCell>
                        <TableCell align="right">{formatearImporteHistorial(linea.subtotal_sin_iva + linea.iva)}</TableCell>
                        <TableCell align="right">
                          <Button
                            size="small" color="inherit" aria-label={`Quitar ${linea.descripcion}`} disabled={edicionBloqueada}
                            onClick={() => linea.producto_id && quitar({ producto_id: linea.producto_id, deposito_id: linea.deposito_id })}
                          >
                            Quitar
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </TableContainer>

            <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems={{ md: 'center' }} justifyContent="space-between">
              {/* Precios con IVA y un solo total: lo que se cobra es `total_con_iva` de la base. */}
              <Stack spacing={0.5} role="group" aria-label="Totales de la venta" sx={{ ml: { md: 'auto' }, width: { xs: '100%', sm: 320 } }}>
                <Typography variant="h5" component="p" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                  Total: {formatearImporteHistorial(total)}
                </Typography>
              </Stack>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                <TextField
                  select size="small" label="Forma de pago" value={formaId} sx={{ minWidth: 200 }}
                  onChange={(evento) => { setFormaId(evento.target.value); setCuentaId('') }}
                  disabled={cobrando || sinFormas}
                  helperText={sinFormas && !errorFormas ? 'Esta tienda no tiene formas de pago activas.' : undefined}
                >
                  {formas.map((forma) => <MenuItem key={forma.id} value={forma.id}>{forma.nombre}</MenuItem>)}
                </TextField>
                {exigeCuenta && (
                  <TextField
                    select size="small" label="Cuenta de cobro" value={cuentaId} sx={{ minWidth: 200 }}
                    onChange={(evento) => setCuentaId(evento.target.value)} disabled={cobrando}
                  >
                    {cuentas.cuentas.map((cuenta) => <MenuItem key={cuenta.id} value={cuenta.id}>{etiquetaCuentaCobro(cuenta)}</MenuItem>)}
                  </TextField>
                )}
                <Button
                  variant="contained" onClick={() => void cobrar()} aria-describedby={hayLineaSinStock ? 'aviso-sin-stock' : undefined}
                  disabled={cobrando || enCola > 0 || falta || !puedeCobrar || hayLineaSinStock || cobroEsperaStock}
                >
                  {cobrando ? 'Cobrando…' : 'Cobrar'}
                </Button>
              </Stack>
            </Stack>
            {errorFormas && <Alert severity="error" role="alert">{errorFormas}</Alert>}
            {!puedeCobrar && (
              <Typography variant="caption" color="text.secondary">Tu rol no puede registrar cobros en esta tienda.</Typography>
            )}
            {errorVenta && <Alert severity="error" role="alert">{errorVenta}</Alert>}
          </>
        )}
      </Stack>
    </ContenedorSeccion>
  )
}
