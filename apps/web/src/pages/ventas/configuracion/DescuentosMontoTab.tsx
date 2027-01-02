import { type FocusEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert, Box, Button, Card, InputAdornment, Snackbar, Stack, Switch, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, TextField, Typography,
} from '@mui/material'
import { SOLO_LECTORES } from '../../../components/base/solo-lectores'
import { EstadoCargaPagina, EstadoError } from '../../../components/estados/EstadosPagina'
import {
  type FilaBorrador,
  type Tramo,
  MENSAJES_DESCUENTO_TOTAL,
  borradorATramos,
  crearColaSerializada,
  esConflictoDescuentoTotal,
  guardarDescuentoTotal,
  mensajeDeErrorDescuentoTotal,
  obtenerDescuentoTotal,
} from '../../../lib/ventas/descuentoTotal'
import type { PropsPestanaCatalogo } from './tipos'

// Fila de la tabla: lo que escribe la persona y si ya existe en la base.
type Fila = FilaBorrador & { clave: number }

type Aviso = { texto: string; gravedad: 'error' | 'warning' | 'success' }

const formatoARS = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })

const mismosTramos = (a: Tramo[], b: Tramo[]) => {
  if (a.length !== b.length) return false
  const ordenar = (lista: Tramo[]) => [...lista].sort((x, y) => x.desde - y.desde)
  const [xs, ys] = [ordenar(a), ordenar(b)]
  return xs.every((tramo, i) => tramo.desde === ys[i].desde && tramo.descuento_pct === ys[i].descuento_pct)
}

// Pestaña «Descuentos por monto» de Configuración de ventas (F-PRE-22, MSF-1079). Interruptor y tramos de la
// tienda elegida, sin botón «Guardar» (D13): el interruptor y «Quitar» guardan al instante; un tramo, al salir de
// su fila cuando está completo y es válido. Los guardados se serializan (D22) con la versión que devolvió el
// anterior. No cambia ningún precio: el motor lee los tramos desde F-PRE-23, detrás de la bandera (D21). Quien no
// edita ve los valores sin controles. Al cambiar de tienda la pantalla vuelve a montar la pestaña (clave por
// empresa), así que el borrador, los avisos y los guardados en vuelo de la tienda anterior se descartan.
export function DescuentosMontoTab({ empresa, puedeEditar }: PropsPestanaCatalogo) {
  const [cargando, setCargando] = useState(true)
  const [hayError, setHayError] = useState(false)
  const [activo, setActivo] = useState(false)
  const [filas, setFilas] = useState<Fila[]>([])
  const [aviso, setAviso] = useState<Aviso | null>(null)

  const siguienteClave = useRef(1)
  const versionRef = useRef<string | null>(null)
  // Lo último que confirmó la base (interruptor y tramos) y el interruptor que la persona pidió.
  const confirmadoRef = useRef<{ activo: boolean; tramos: Tramo[] }>({ activo: false, tramos: [] })
  const activoPedidoRef = useRef(false)
  // Lo que la base tiene de cada fila (por clave) y las filas que se están quitando: estas ya no cuentan para ningún
  // guardado posterior, pero siguen a la vista (deshabilitadas) hasta que la base confirme.
  const confirmadaPorClave = useRef(new Map<number, Tramo>())
  const quitandoRef = useRef(new Set<number>())
  const [quitando, setQuitando] = useState<number[]>([])
  const ultimaPeticion = useRef(0)
  const vivo = useRef(true)
  const cola = useMemo(() => crearColaSerializada(), [])

  useEffect(() => {
    vivo.current = true
    return () => { vivo.current = false }
  }, [])

  const aFilas = useCallback((tramos: Tramo[]): Fila[] => {
    confirmadaPorClave.current = new Map()
    quitandoRef.current = new Set()
    setQuitando([])
    return tramos.map((tramo) => {
      const clave = siguienteClave.current++
      confirmadaPorClave.current.set(clave, tramo)
      return { clave, desde: String(tramo.desde), pct: String(tramo.descuento_pct), guardada: true }
    })
  }, [])

  const cargar = useCallback(async () => {
    const peticion = ++ultimaPeticion.current
    cola.descartarPendientes()
    setCargando(true)
    try {
      const config = await obtenerDescuentoTotal(empresa.id)
      if (peticion !== ultimaPeticion.current || !vivo.current) return
      versionRef.current = config.actualizadoEn
      confirmadoRef.current = { activo: config.activo, tramos: config.tramos }
      activoPedidoRef.current = config.activo
      setActivo(config.activo)
      setFilas(aFilas(config.tramos))
      setHayError(false)
    } catch (error) {
      if (peticion !== ultimaPeticion.current || !vivo.current) return
      console.error('No pudimos cargar el descuento por total.', error)
      setHayError(true)
    }
    if (peticion === ultimaPeticion.current && vivo.current) setCargando(false)
  }, [empresa.id, cola, aFilas])

  useEffect(() => {
    void cargar()
  }, [cargar])

  // Un guardado: `armar` decide qué mandar en el momento en que le toca (así usa lo que dejó el anterior). Devuelve
  // null si no hay nada que cambiar. Un conflicto real recarga la lista; otro error avisa y deja lo escrito.
  const guardar = useCallback((armar: () => { tramos: Tramo[]; activo: boolean } | null, envios: { clave: number; tramo: Tramo }[]) => cola.encolar(async () => {
    const envio = armar()
    if (envio === null) return true
    if (envio.activo === confirmadoRef.current.activo && mismosTramos(envio.tramos, confirmadoRef.current.tramos)) return true
    try {
      const config = await guardarDescuentoTotal({
        empresaId: empresa.id, activo: envio.activo, tramos: envio.tramos, actualizadoEn: versionRef.current,
      })
      if (!vivo.current) return false
      versionRef.current = config.actualizadoEn
      confirmadoRef.current = { activo: config.activo, tramos: config.tramos }
      for (const envio of envios) confirmadaPorClave.current.set(envio.clave, envio.tramo)
      const enviadas = envios.map((envio) => envio.clave)
      setFilas((actuales) => actuales.map((fila) => (enviadas.includes(fila.clave) ? { ...fila, guardada: true } : fila)))
      return true
    } catch (error) {
      if (!vivo.current) return false
      if (esConflictoDescuentoTotal(error)) {
        setAviso({ texto: MENSAJES_DESCUENTO_TOTAL.conflicto, gravedad: 'warning' })
        await cargar()
        return false
      }
      activoPedidoRef.current = confirmadoRef.current.activo
      setActivo(confirmadoRef.current.activo)
      setAviso({ texto: mensajeDeErrorDescuentoTotal(error), gravedad: 'error' })
      return false
    }
  }), [cola, empresa.id, cargar])

  const alternar = (valor: boolean) => {
    activoPedidoRef.current = valor
    setActivo(valor)
    setAviso(null)
    // Al instante y con los tramos que ya confirmó la base: lo que está a medias en la tabla no se guarda.
    void guardar(() => ({ tramos: confirmadoRef.current.tramos, activo: valor }), [])
  }

  // Intenta guardar el borrador de la tabla; si no es válido, avisa y no manda nada.
  // Devuelve true solo si la base confirmó (o no había nada que cambiar).
  const guardarBorrador = async (borrador: Fila[]): Promise<boolean> => {
    // Una fila que se está quitando ya no es parte del borrador.
    const vigente = borrador.filter((fila) => !quitandoRef.current.has(fila.clave))
    const resultado = borradorATramos(vigente)
    if ('error' in resultado) {
      setAviso({ texto: MENSAJES_DESCUENTO_TOTAL[resultado.error], gravedad: 'warning' })
      return false
    }
    setAviso(null)
    const claves = vigente.filter((fila) => fila.desde.trim() !== '' || fila.pct.trim() !== '').map((fila) => fila.clave)
    const envios = claves.map((clave, i) => ({ clave, tramo: resultado.tramos[i] }))
    return (await guardar(() => ({ tramos: resultado.tramos, activo: activoPedidoRef.current }), envios)) === true
  }

  const cambiar = (clave: number, campo: 'desde' | 'pct', valor: string) => {
    setFilas((actuales) => actuales.map((fila) => (fila.clave === clave ? { ...fila, [campo]: valor } : fila)))
  }

  // Salir del campo guarda, salvo que el foco pase a otro campo de la misma fila (todavía la está completando).
  const alSalir = (evento: FocusEvent<HTMLElement>) => {
    const destino = evento.relatedTarget
    const fila = evento.currentTarget.closest('tr')
    if (destino instanceof Node && fila?.contains(destino)) return
    void guardarBorrador(filas)
  }

  const agregar = () => {
    setAviso(null)
    setFilas((actuales) => [...actuales, { clave: siguienteClave.current++, desde: '', pct: '', guardada: false }])
  }

  // «Quitar» depende solo de esa fila y de lo que la base confirmó: manda la lista confirmada sin ella (no el borrador, así
  // una fila a medias ajena no lo impide y las ediciones ajenas sin confirmar no se guardan). La fila sale de la vista
  // cuando la base confirma; si falla, vuelve a estar disponible y el aviso dice por qué.
  const quitar = async (fila: Fila) => {
    if (!fila.guardada) {
      // Nunca llegó a la base: se descarta sin guardar nada.
      setAviso(null)
      setFilas((actuales) => actuales.filter((otra) => otra.clave !== fila.clave))
      return
    }
    setAviso(null)
    quitandoRef.current.add(fila.clave)
    setQuitando([...quitandoRef.current])
    const confirmada = await guardar(() => {
      const suya = confirmadaPorClave.current.get(fila.clave)
      const tramos = confirmadoRef.current.tramos.filter((tramo) => suya === undefined || tramo.desde !== suya.desde)
      return { tramos, activo: activoPedidoRef.current }
    }, [])
    if (!vivo.current) return
    if (confirmada === true) {
      confirmadaPorClave.current.delete(fila.clave)
      quitandoRef.current.delete(fila.clave)
      setQuitando([...quitandoRef.current])
      setFilas((actuales) => actuales.filter((otra) => otra.clave !== fila.clave))
      return
    }
    // Falló: se concilia con la base detrás de lo que haya en la cola. Un guardado posterior pudo haber dejado la fila fuera de
    // la base (se armó sin ella); si es así sale de la vista, y si no, vuelve a estar disponible.
    await cola.encolar(async () => {
      const suya = confirmadaPorClave.current.get(fila.clave)
      const sigueEnLaBase = suya !== undefined && confirmadoRef.current.tramos.some((tramo) => tramo.desde === suya.desde)
      quitandoRef.current.delete(fila.clave)
      if (!vivo.current) return
      setQuitando([...quitandoRef.current])
      if (!sigueEnLaBase) {
        confirmadaPorClave.current.delete(fila.clave)
        setFilas((actuales) => actuales.filter((otra) => otra.clave !== fila.clave))
      }
    })
  }

  const campoNumero = (fila: Fila, indice: number, campo: 'desde' | 'pct') => {
    const esDesde = campo === 'desde'
    return (
      <TextField
        size="small"
        fullWidth
        value={esDesde ? fila.desde : fila.pct}
        disabled={quitando.includes(fila.clave)}
        placeholder="Sin cargar"
        onChange={(evento) => cambiar(fila.clave, campo, evento.target.value)}
        onBlur={alSalir}
        slotProps={{
          htmlInput: {
            'aria-label': `${esDesde ? 'Compra desde' : 'Descuento'}, tramo ${indice + 1}`,
            inputMode: 'decimal',
          },
          input: esDesde
            ? { startAdornment: <InputAdornment position="start">$</InputAdornment> }
            : { endAdornment: <InputAdornment position="end">%</InputAdornment> },
        }}
      />
    )
  }

  const textoEstado = activo ? 'Activado' : 'Apagado'

  // El aviso vive fuera del contenido: un conflicto recarga la lista y el aviso tiene que seguir a la vista.
  const avisoFlotante = (
    <Snackbar open={aviso !== null} autoHideDuration={6000} onClose={() => setAviso(null)}>
      <Alert severity={aviso?.gravedad ?? 'info'} onClose={() => setAviso(null)}>{aviso?.texto}</Alert>
    </Snackbar>
  )

  // Un solo árbol estable: el aviso no se vuelve a montar al recargar la lista.
  return (
    <Stack spacing={2}>
      {cargando ? <EstadoCargaPagina /> : hayError ? (
        <EstadoError descripcion="No pudimos cargar el descuento por total." reintentar={() => void cargar()} />
      ) : (
        <>
        <Card variant="outlined">
          <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={2} sx={{ p: 2.5 }}>
            <Box>
              <Typography variant="h6" component="h2">Descuento por total de la compra</Typography>
              <Typography variant="body2" color="text.secondary">
                Cuanto más compra el cliente, menos paga. Cada tienda tiene sus tramos; se comparan con el total con IVA.
              </Typography>
              <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
                El interruptor se guarda, pero rige cuando el equipo técnico habilita el descuento por total en el sistema.
              </Typography>
            </Box>
            <Stack direction="row" alignItems="center" spacing={1}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>{textoEstado}</Typography>
              {puedeEditar ? (
                <Switch
                  checked={activo}
                  onChange={(evento) => alternar(evento.target.checked)}
                  slotProps={{ input: { 'aria-label': 'Descuento por total de la compra' } }}
                />
              ) : null}
            </Stack>
          </Stack>
        </Card>

        <Card variant="outlined">
          <Box sx={{ px: 2.5, pt: 2.5, pb: 1 }}>
            <Typography variant="h6" component="h2">Tramos</Typography>
            <Typography variant="body2" color="text.secondary">Se cargan a mano: desde qué total de compra y qué descuento.</Typography>
          </Box>
          <TableContainer>
            <Table size="small" aria-label="Tramos del descuento por total">
              <TableHead>
                <TableRow>
                  <TableCell>Compra desde</TableCell>
                  <TableCell>Descuento</TableCell>
                  <TableCell><Box component="span" sx={SOLO_LECTORES}>Acciones</Box></TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filas.map((fila, indice) => (
                  <TableRow key={fila.clave}>
                    {puedeEditar ? (
                      <>
                        <TableCell sx={{ width: '45%' }}>{campoNumero(fila, indice, 'desde')}</TableCell>
                        <TableCell sx={{ width: '35%' }}>{campoNumero(fila, indice, 'pct')}</TableCell>
                        <TableCell align="right">
                          <Button size="small" color="inherit" aria-label={`Quitar tramo ${indice + 1}`} disabled={quitando.includes(fila.clave)} onClick={() => void quitar(fila)}>Quitar</Button>
                        </TableCell>
                      </>
                    ) : (
                      <>
                        <TableCell>{`$ ${formatoARS.format(Number(fila.desde.replace(',', '.')))}`}</TableCell>
                        <TableCell>{`${fila.pct.replace('.', ',')} %`}</TableCell>
                        <TableCell />
                      </>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          {filas.length === 0 ? (
            <Typography variant="body2" color="text.secondary" sx={{ px: 2.5, py: 2 }}>
              Todavía no hay tramos: no se aplica ningún descuento.
            </Typography>
          ) : null}
          {puedeEditar ? (
            <Box sx={{ px: 2.5, pt: 1.5, pb: 2.5 }}>
              <Button variant="outlined" size="small" onClick={agregar}>+ Agregar tramo</Button>
            </Box>
          ) : null}
        </Card>
        </>
      )}

      {avisoFlotante}
    </Stack>
  )
}
