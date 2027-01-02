import { fechaDeMarca } from '../../../lib/periodosRanking'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Box, Button, Checkbox, LinearProgress, Link, Stack, Switch, Typography } from '@mui/material'
import { Link as RouterLink } from 'react-router'
import { useListadoAcumulado } from '../../../hooks/useListadoAcumulado'
import { EtiquetaEstado } from '../../../components/base/EtiquetaEstado'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../../../components/estados/EstadosPagina'
import { CargaInfinita } from '../../../components/pagina/CargaInfinita'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../../../components/pagina/ContenidoAdaptable'
import { EnvioMotoDialog } from '../../../components/ventas/EnvioMotoDialog'
import { MercaderiaEnvioMotoDialog } from '../../../components/ventas/MercaderiaEnvioMotoDialog'
import { ResumenMercaderiaMotos } from '../../../components/ventas/ResumenMercaderiaMotos'
import { RendicionMotosDialog } from '../../../components/ventas/RendicionMotosDialog'
import { Tarjeta } from '../../../components/ventas/ContrarreembolsosTabla'
import { formatearFecha, formatearImporteHistorial } from '../../../lib/formatoHistorial'
import {
  resumenMercaderiaMotos,
  textoUnidadesEnLaCalle,
  type ResumenMensajeroMercaderia,
} from '../../../lib/ventas/enviosMotoMercaderia'
import { codigoDeError, etiquetaDeMotivo, listarEnviosMoto, puedoRegistrarEnviosMoto, type EnvioMoto } from '../../../lib/ventas/enviosMoto'
import {
  esRendible,
  mensajeDeErrorRendicion,
  rendirEnviosMoto,
  resumenMotosSinRendir,
  type ResultadoRendicion,
  type ResumenMotos,
} from '../../../lib/ventas/enviosMotoRendicion'
import { tokens } from '../../../tema/tokens'

// Los envíos se piden por tandas de 25 (carga infinita, Principio VI).
const TAMANO_TANDA = 25
// Barra de progreso indeterminada: alto fino propio del componente, no un valor del sistema.
const ALTO_BARRA_CARGA = 2
const AVISO_CAMBIO_EMPRESA = 'Cambió la empresa activa: cerramos el diálogo y descartamos la selección para no mezclar datos de dos tiendas.'

type Aviso = { titulo: string; descripcion?: string; severidad: 'success' | 'info' | 'error' | 'warning' }

type Props = {
  // Filtro Tienda de la pestaña (`null` = todas las accesibles). Sigue a la empresa activa.
  empresaId: string | null
  empresaActivaId: string | null
  // Organización activa: parte del contexto de las consultas.
  organizacionId: string | null
  // Las empresas accesibles ya se resolvieron: antes no se pide nada ni se detecta un cambio.
  listo: boolean
  // `ventas` en edición: condición mínima para «Registrar envío». Además se le pregunta al servidor (rol Operador o
  // Administrador en la tienda), porque Mostrador tiene `ventas` en edición y no puede registrar.
  puedeRegistrar: boolean
  // `stock` en edición: habilita «En buen estado» en la mercadería que trajo el cliente.
  puedeStock?: boolean
  // Tiendas accesibles: el alta de un Cambio o una Devolución necesita una (con «Todas las tiendas» y más de una, se elige una).
  empresas?: ReadonlyArray<{ id: string; nombre: string }>
}

// Nombre corto de un envío para los nombres accesibles: el número de la factura o, sin comprobante, el motivo y el cliente.
const nombreEnvio = (e: EnvioMoto) => e.comprobante_numero ?? `${etiquetaDeMotivo(e.motivo)} de ${e.cliente ?? 'cliente'}`

// Tono de la etiqueta de mercadería (prototipo: «Cerrado» verde, «A retirar» neutra, lo pendiente en aviso).
const varianteMercaderia = (etiqueta: string) =>
  etiqueta === 'Cerrado' ? 'exito' : etiqueta === 'A retirar' ? 'neutral' : 'aviso'

// Fecha dd/mm del prototipo (la base entrega AAAA-MM-DD).
const fechaCorta = (iso: string) => formatearFecha(fechaDeMarca(iso)).slice(0, 5)

// Pestaña «Motos» de Transportes (F-VTA-24 y F-VTA-25, FR-006, FR-007 y FR-020…FR-025): tarjeta
// «Motos sin rendir», tabla de envíos en moto, registro/edición, rendición por fila y en lote.
export function TransportesMotos({ empresaId, empresaActivaId, organizacionId, listo, puedeRegistrar: nivelEdicion, puedeStock = false, empresas = [] }: Props) {
  const clave = `${organizacionId ?? ''}:${empresaActivaId ?? ''}:${empresaId ?? ''}`
  const [pagina, setPagina] = useState(1)
  const [datos, setDatos] = useState<{ envios: EnvioMoto[]; total: number }>({ envios: [], total: 0 })
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState(false)
  const [respondidaPara, setRespondidaPara] = useState<string | undefined>(undefined)
  const [resumen, setResumen] = useState<ResumenMotos | null>(null)
  const [cargandoResumen, setCargandoResumen] = useState(true)
  // Se incrementa para recargar desde la primera tanda tras registrar, editar o rendir.
  const [revision, setRevision] = useState(0)
  const ultimaPeticion = useRef(0)
  const ultimaPeticionResumen = useRef(0)
  // Mercadería en la calle por mensajero (F-VTA-51): se recalcula con la tienda y tras cada cambio, igual que la tarjeta.
  const [porMensajero, setPorMensajero] = useState<ResumenMensajeroMercaderia[]>([])
  const [cargandoMensajeros, setCargandoMensajeros] = useState(true)
  const [falloMensajeros, setFalloMensajeros] = useState(false)
  // Contexto (organización y tienda) al que pertenecen las filas: con otro contexto no se muestran (Principio VIII).
  const [clavePorMensajero, setClavePorMensajero] = useState<string | null>(null)
  const ultimaPeticionMensajeros = useRef(0)
  // Lo que responde el servidor sobre registrar en esta tienda: hasta que responde (o si falla) no se muestra el botón.
  const [permiteRegistrar, setPermiteRegistrar] = useState(false)
  const puedeRegistrar = nivelEdicion && permiteRegistrar

  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [registrando, setRegistrando] = useState(false)
  const [editando, setEditando] = useState<EnvioMoto | null>(null)
  const [verMercaderia, setVerMercaderia] = useState<EnvioMoto | null>(null)
  const [seleccion, setSeleccion] = useState<ReadonlySet<string>>(new Set())
  const [rindiendoLote, setRindiendoLote] = useState(false)
  const [rindiendoFila, setRindiendoFila] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    // `revision` no se consulta en el cuerpo: está en las dependencias para recargar tras un cambio.
    void revision
    const peticion = ++ultimaPeticion.current
    setCargando(true)
    try {
      const resultado = await listarEnviosMoto({ empresaId, pagina, tamano: TAMANO_TANDA })
      if (peticion !== ultimaPeticion.current) return
      setDatos(resultado)
      setError(false)
    } catch (falla) {
      if (peticion !== ultimaPeticion.current) return
      console.error('No pudimos listar los envíos en moto.', codigoDeError(falla))
      setDatos({ envios: [], total: 0 })
      setError(true)
    }
    setCargando(false)
    setRespondidaPara(clave)
    // La organización la resuelve RLS: `clave` solo identifica el contexto de la respuesta.
  }, [empresaId, pagina, clave, revision])

  useEffect(() => {
    if (!listo) return
    void cargar()
  }, [cargar, listo])

  // La tarjeta se recalcula con el contexto (tienda) y tras cada cambio; no depende de la tanda.
  useEffect(() => {
    if (!listo) return
    const peticion = ++ultimaPeticionResumen.current
    setCargandoResumen(true)
    resumenMotosSinRendir(empresaId)
      .then((r) => { if (peticion === ultimaPeticionResumen.current) setResumen(r) })
      .catch((falla) => {
        if (peticion !== ultimaPeticionResumen.current) return
        console.error('No pudimos calcular las motos sin rendir.', codigoDeError(falla))
        setResumen(null)
      })
      .finally(() => { if (peticion === ultimaPeticionResumen.current) setCargandoResumen(false) })
  }, [empresaId, clave, revision, listo])

  // La mercadería por mensajero se recalcula con la tienda y tras cada cierre; no depende de la tanda.
  const cargarMensajeros = useCallback(() => {
    void revision
    const peticion = ++ultimaPeticionMensajeros.current
    setCargandoMensajeros(true)
    // Un error de la tienda anterior no se arrastra mientras se calcula la actual ni al reintentar.
    setFalloMensajeros(false)
    resumenMercaderiaMotos(empresaId)
      .then((filas) => {
        if (peticion !== ultimaPeticionMensajeros.current) return
        setPorMensajero(filas)
        setClavePorMensajero(clave)
        setFalloMensajeros(false)
      })
      .catch((falla) => {
        if (peticion !== ultimaPeticionMensajeros.current) return
        console.error('No pudimos calcular la mercadería por mensajero.', codigoDeError(falla))
        setPorMensajero([])
        setClavePorMensajero(null)
        setFalloMensajeros(true)
      })
      .finally(() => { if (peticion === ultimaPeticionMensajeros.current) setCargandoMensajeros(false) })
  }, [empresaId, clave, revision])

  useEffect(() => {
    if (!listo) return
    cargarMensajeros()
  }, [cargarMensajeros, listo])

  useEffect(() => {
    if (!listo || !nivelEdicion) {
      setPermiteRegistrar(false)
      return
    }
    let vigente = true
    puedoRegistrarEnviosMoto(empresaId)
      .then((puede) => { if (vigente) setPermiteRegistrar(puede) })
      .catch((falla) => {
        if (!vigente) return
        console.error('No pudimos verificar si podés registrar envíos.', codigoDeError(falla))
        setPermiteRegistrar(false)
      })
    return () => { vigente = false }
  }, [empresaId, clave, listo, nivelEdicion])

  const recargarDesdeInicio = () => {
    setSeleccion(new Set())
    setPagina(1)
    setRevision((r) => r + 1)
  }

  // El permiso de cerrar mercadería se pregunta con la tienda del envío abierto (no con el filtro: con «Todas las tiendas» el
  // filtro diría que sí si la persona puede registrar en alguna). La autoridad sigue siendo la RPC.
  const [puedeCerrarMercaderia, setPuedeCerrarMercaderia] = useState(false)
  const mercaderiaId = verMercaderia?.id ?? null
  const mercaderiaEmpresaId = verMercaderia?.empresa_id ?? null
  useEffect(() => {
    if (!mercaderiaId || !mercaderiaEmpresaId || !nivelEdicion) {
      setPuedeCerrarMercaderia(false)
      return
    }
    let vigente = true
    puedoRegistrarEnviosMoto(mercaderiaEmpresaId)
      .then((puede) => { if (vigente) setPuedeCerrarMercaderia(puede) })
      .catch((falla) => {
        if (!vigente) return
        console.error('No pudimos verificar si podés cerrar la mercadería.', codigoDeError(falla))
        setPuedeCerrarMercaderia(false)
      })
    return () => { vigente = false }
  }, [mercaderiaId, mercaderiaEmpresaId, nivelEdicion])

  // Empresa activa (Principio VIII, FR-007 y FR-025): al cambiarla se vuelve a la primera tanda, se
  // descarta la selección y se cierra con aviso cualquier diálogo abierto. La primera empresa
  // resuelta no cuenta como cambio.
  const empresaActivaPrevia = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (!listo) return
    if (empresaActivaPrevia.current === undefined) {
      empresaActivaPrevia.current = empresaActivaId
      return
    }
    if (empresaActivaId === empresaActivaPrevia.current) return
    empresaActivaPrevia.current = empresaActivaId
    setPagina(1)
    setSeleccion(new Set())
    if (registrando || editando || rindiendoLote || verMercaderia) {
      setRegistrando(false)
      setEditando(null)
      setVerMercaderia(null)
      setRindiendoLote(false)
      setAviso({ titulo: AVISO_CAMBIO_EMPRESA, severidad: 'info' })
    }
  }, [listo, empresaActivaId, registrando, editando, rindiendoLote, verMercaderia])

  // Cambiar la tienda del filtro también reinicia la selección (no se rinde algo que ya no se ve).
  const [clavePrevia, setClavePrevia] = useState(clave)
  if (clavePrevia !== clave) {
    setClavePrevia(clave)
    setSeleccion(new Set())
  }

  const isLoading = !listo || respondidaPara === undefined || respondidaPara !== clave
  const { envios, total } = datos
  const listado = useListadoAcumulado({ items: envios, pagina, setPagina, total, cargando, reinicio: clave })
  const falloTanda = error && pagina > 1
  const filas = listado.filas
  const hayFiltro = empresaId !== null && empresaId !== empresaActivaId

  // Página fuera de rango (p. ej. se rindió lo último de la última tanda): vuelve a la primera.
  useEffect(() => {
    if (!isLoading && !cargando && !error && envios.length === 0 && pagina > 1) setPagina(1)
  }, [isLoading, cargando, error, envios.length, pagina])

  const rendibles = filas.filter(esRendible)
  const puedeRendirAlguno = filas.some((e) => e.puede_rendir)
  const elegidos = filas.filter((e) => seleccion.has(e.id))
  const todosElegidos = rendibles.length > 0 && rendibles.every((e) => seleccion.has(e.id))

  const alternar = (id: string) => setSeleccion((actual) => {
    const nueva = new Set(actual)
    if (nueva.has(id)) nueva.delete(id)
    else nueva.add(id)
    return nueva
  })
  const alternarTodos = () => setSeleccion(todosElegidos ? new Set() : new Set(rendibles.map((e) => e.id)))

  const avisarRendicion = (resultado: ResultadoRendicion) => {
    if (resultado.cantidad === 0) {
      setAviso({ titulo: 'Esas entregas ya estaban rendidas.', severidad: 'info' })
    } else {
      setAviso({
        titulo: 'Entrega rendida',
        descripcion: `${resultado.cantidad} ${resultado.cantidad === 1 ? 'entrega' : 'entregas'}${resultado.mensajero ? ` de ${resultado.mensajero}` : ''} · total ${formatearImporteHistorial(resultado.total_abono)} · cobro registrado ${formatearImporteHistorial(resultado.total_cobrado)}`,
        severidad: 'success',
      })
    }
    recargarDesdeInicio()
  }

  const rendirFila = async (envio: EnvioMoto) => {
    // La llave ya viene deshabilitada; esto lo garantiza también ante un clic que se cuele.
    if (rindiendoFila !== null || !esRendible(envio)) return
    setRindiendoFila(envio.id)
    try {
      avisarRendicion(await rendirEnviosMoto([envio.id]))
    } catch (falla) {
      setAviso({ titulo: mensajeDeErrorRendicion(falla, 'No pudimos rendir la entrega. Intentá de nuevo.'), severidad: 'error' })
    } finally {
      setRindiendoFila(null)
    }
  }

  const columnas: ColumnaAdaptable<EnvioMoto>[] = [
    {
      clave: 'fecha',
      encabezado: 'Fecha',
      render: (e) => (
        <Stack direction="row" spacing={0.5} alignItems="flex-start">
          {puedeRendirAlguno ? (
            <Checkbox
              checked={seleccion.has(e.id)}
              onChange={() => alternar(e.id)}
              disabled={!esRendible(e)}
              size="small"
              slotProps={{ input: { 'aria-label': `Seleccionar ${nombreEnvio(e)} de ${e.mensajero.trim()}` } }}
            />
          ) : null}
          <Stack spacing={0.5} alignItems="flex-start">
            <span>{fechaCorta(e.fecha)}</span>
            <EtiquetaEstado texto={e.empresa} variante="contorno" />
          </Stack>
        </Stack>
      ),
    },
    {
      clave: 'comprobante',
      encabezado: 'Comprobante y cliente',
      render: (e) => (
        <Stack spacing={0.5} alignItems="flex-start">
          {e.comprobante_id && e.comprobante_numero ? (
            <Link component={RouterLink} to={`/ventas/comprobantes/${e.comprobante_id}`} underline="hover" sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
              {e.comprobante_numero}
            </Link>
          ) : (
            <EtiquetaEstado texto={etiquetaDeMotivo(e.motivo)} variante="aviso" />
          )}
          <Typography component="span" sx={{ fontWeight: 600 }}>{e.cliente ?? '—'}</Typography>
          {e.bloqueado_motivo ? (
            // Factura anulada después de cargar el envío (bloqueado) o en borrador con abono (no se puede rendir todavía):
            // se dice por qué.
            <>
              {/anulada/i.test(e.bloqueado_motivo)
                ? <EtiquetaEstado texto="Factura anulada" variante="error" />
                : <EtiquetaEstado texto="Factura en borrador" variante="aviso" />}
              <Typography component="span" variant="xs" color="text.secondary">{e.bloqueado_motivo}</Typography>
            </>
          ) : null}
        </Stack>
      ),
    },
    {
      clave: 'mensajero',
      encabezado: 'Mensajero',
      render: (e) => (
        <Stack spacing={0.25}>
          <span>{e.mensajero}</span>
          <Typography component="span" variant="xs" color="text.secondary">Guía {e.guia ?? '—'}</Typography>
        </Stack>
      ),
    },
    {
      clave: 'mercaderia',
      encabezado: 'Mercadería',
      render: (e) => (
        <Button
          variant="text"
          size="small"
          sx={{ p: 0, minWidth: 0 }}
          aria-label={`Ver la mercadería de ${nombreEnvio(e)}: ${e.mercaderia}`}
          onClick={() => { setAviso(null); setVerMercaderia(e) }}
        >
          <EtiquetaEstado texto={e.mercaderia} variante={varianteMercaderia(e.mercaderia)} />
        </Button>
      ),
    },
    { clave: 'costo', encabezado: 'Costo', align: 'right', render: (e) => formatearImporteHistorial(e.costo_envio) },
    { clave: 'abono', encabezado: 'Abona', align: 'right', render: (e) => (e.abono > 0 ? <b>{formatearImporteHistorial(e.abono)}</b> : '—') },
    {
      clave: 'enviado',
      encabezado: 'Enviado',
      render: (e) => <EtiquetaEstado texto={e.enviado ? 'Enviado' : 'Por enviar'} variante={e.enviado ? 'exito' : 'neutral'} />,
    },
    {
      clave: 'rendido',
      encabezado: 'Rendido',
      render: (e) => (
        // La llave se enciende una vez y no se apaga (la reversión queda fuera de alcance). Solo el
        // Administrador de la tienda la usa, y solo sobre lo enviado y sin rendir.
        <Stack spacing={0.5} alignItems="flex-start">
          <Switch
            checked={e.rendido}
            disabled={!esRendible(e) || rindiendoFila !== null}
            onChange={() => void rendirFila(e)}
            slotProps={{ input: { role: 'switch', 'aria-label': `Rendido · ${nombreEnvio(e)}` } }}
          />
          {e.puede_editar ? (
            <Button
              size="small"
              variant="text"
              disabled={e.rendido}
              sx={{ p: 0, minWidth: 0 }}
              aria-label={`Editar ${nombreEnvio(e)}`}
              onClick={() => { setAviso(null); setEditando(e) }}
            >
              Editar
            </Button>
          ) : null}
        </Stack>
      ),
    },
  ]

  const botonRegistrar = puedeRegistrar
    ? <Button variant="contained" onClick={() => { setAviso(null); setRegistrando(true) }}>Registrar envío</Button>
    : undefined

  // Las filas de otra tienda no se muestran mientras llegan las de la actual.
  const mensajerosVigentes = clavePorMensajero === clave
  const entregas = resumen?.entregas ?? 0
  const sinDatos = !cargandoResumen && !resumen

  return (
    <Stack spacing={2}>
      <Tarjeta
        id="tarjeta-motos-sin-rendir"
        titulo="Motos sin rendir"
        valor={cargandoResumen || !resumen ? '—' : formatearImporteHistorial(resumen.monto)}
        detalle={cargandoResumen ? 'Cargando…' : sinDatos ? 'Sin datos' : `${entregas} ${entregas === 1 ? 'entrega' : 'entregas'}`}
        color={tokens.color.alerta.aviso.icono}
      />

      {aviso ? (
        <Alert severity={aviso.severidad} role={aviso.severidad === 'error' ? 'alert' : 'status'} onClose={() => setAviso(null)}>
          <Typography component="p" fontWeight={600}>{aviso.titulo}</Typography>
          {aviso.descripcion ? <Box component="span">{aviso.descripcion}</Box> : null}
        </Alert>
      ) : null}

      <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap">
        {botonRegistrar}
        {puedeRendirAlguno ? (
          <Button
            variant="outlined"
            disabled={elegidos.length === 0}
            onClick={() => { setAviso(null); setRindiendoLote(true) }}
          >
            {elegidos.length > 0 ? `Rendir seleccionados (${elegidos.length})` : 'Rendir seleccionados'}
          </Button>
        ) : null}
        <Box sx={{ flexGrow: 1 }} />
        <Typography component="span" variant="s">
          {isLoading || error ? '' : `${total} ${total === 1 ? 'envío' : 'envíos'} en moto`}
        </Typography>
        {isLoading || error || falloMensajeros || !mensajerosVigentes ? null : (
          <Typography component="span" variant="s" data-testid="unidades-en-la-calle">
            {textoUnidadesEnLaCalle(porMensajero)}
          </Typography>
        )}
      </Stack>

      {cargando && !isLoading && pagina === 1 ? <LinearProgress aria-label="Actualizando envíos en moto" sx={{ height: ALTO_BARRA_CARGA }} /> : null}

      <Box aria-busy={cargando}>
        {isLoading ? (
          <EstadoCargaPagina />
        ) : error && !falloTanda ? (
          <EstadoError descripcion="No pudimos cargar los envíos en moto." reintentar={() => void cargar()} />
        ) : filas.length === 0 && pagina === 1 ? (
          hayFiltro ? (
            <EstadoVacio titulo="Sin resultados" descripcion="Esa tienda no tiene envíos en moto." />
          ) : (
            <EstadoVacio
              titulo="Todavía no hay envíos en moto."
              descripcion={puedeRegistrar ? 'Registrá el primero para llevar su costo y su rendición.' : undefined}
              accion={botonRegistrar}
            />
          )
        ) : (
          <>
            <ContenidoAdaptable
              items={filas}
              columnas={columnas}
              obtenerClave={(e) => e.id}
              etiquetaTabla="Envíos en moto"
              seleccionEnCabecera={puedeRendirAlguno ? (
                <Checkbox
                  checked={todosElegidos}
                  indeterminate={!todosElegidos && elegidos.length > 0}
                  disabled={rendibles.length === 0}
                  onChange={alternarTodos}
                  slotProps={{ input: { 'aria-label': 'Seleccionar todos' } }}
                />
              ) : undefined}
            />
            <CargaInfinita
              hayMas={listado.hayMas}
              cargando={listado.cargandoMas}
              hayError={falloTanda}
              onCargarMas={falloTanda ? () => void cargar() : listado.cargarMas}
            />
          </>
        )}
      </Box>

      <ResumenMercaderiaMotos filas={mensajerosVigentes ? porMensajero : []} cargando={cargandoMensajeros || !mensajerosVigentes} error={falloMensajeros} onReintentar={cargarMensajeros} />

      {puedeRegistrar && registrando ? (
        <EnvioMotoDialog
          open
          empresaId={empresaId}
          empresas={empresas}
          onCerrar={() => setRegistrando(false)}
          onGuardado={(_, descontado) => {
            setRegistrando(false)
            setAviso({ titulo: descontado ? 'Envío registrado · descontado del stock' : 'Envío registrado', severidad: 'success' })
            recargarDesdeInicio()
          }}
        />
      ) : null}
      {editando ? (
        <EnvioMotoDialog
          open
          envio={editando}
          empresaId={empresaId}
          onCerrar={() => setEditando(null)}
          onGuardado={() => {
            setEditando(null)
            setAviso({ titulo: 'Envío actualizado', severidad: 'success' })
            recargarDesdeInicio()
          }}
          onRecargar={() => { setEditando(null); recargarDesdeInicio() }}
        />
      ) : null}
      {verMercaderia ? (
        <MercaderiaEnvioMotoDialog
          open
          envio={verMercaderia}
          puedeCerrar={puedeCerrarMercaderia}
          puedeStock={puedeStock}
          onCerrar={() => setVerMercaderia(null)}
          onCambio={() => setRevision((r) => r + 1)}
        />
      ) : null}
      {rindiendoLote ? (
        <RendicionMotosDialog
          open
          envios={elegidos}
          onCerrar={() => setRindiendoLote(false)}
          onRendido={(resultado) => {
            setRindiendoLote(false)
            avisarRendicion(resultado)
          }}
        />
      ) : null}
    </Stack>
  )
}
