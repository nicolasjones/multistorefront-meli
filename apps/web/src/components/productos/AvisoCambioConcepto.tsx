import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, FormControlLabel, Radio, RadioGroup, Stack, Table, TableBody, TableCell, TableHead,
  TableRow, TextField, Typography,
} from '@mui/material'
import { TituloDialogo } from '../base/TituloDialogo'
import { CargaInfinita } from '../pagina/CargaInfinita'
import { EstadoCargaPagina, EstadoError } from '../estados/EstadosPagina'
import type { ResultadoEscrituraConcepto } from '../../hooks/useConceptosEscala'
import {
  type ConceptoEscala,
  type DatosConcepto,
  type FilaImpacto,
  type ImpactoConcepto,
  type ModoCambioConcepto,
  LIMITE_PRODUCTOS_ELEGIDOS,
  TANDA_IMPACTO,
  camposQueCambian,
  tituloAviso,
  valorEscala,
} from '../../lib/conceptosEscala'

type Props = {
  concepto: ConceptoEscala
  datos: DatosConcepto
  escribiendo: boolean
  onContar: (id: string, datos: DatosConcepto) => Promise<ImpactoConcepto>
  onListar: (id: string, datos: DatosConcepto, buscar: string, despues: string | null) => Promise<FilaImpacto[]>
  onAplicar: (modo: ModoCambioConcepto, productos: string[], actualizadoEn: string) => Promise<ResultadoEscrituraConcepto>
  // «Cancelar» sin ningún rechazo: el concepto vuelve a su valor guardado (como la maqueta).
  onCancelar: () => void
  // Cruz, Escape, clic afuera o «Cancelar» después de un error: se vuelve al diálogo con lo escrito, para corregirlo o reintentar.
  onVolver: () => void
}

const OPCIONES: ReadonlyArray<{ valor: ModoCambioConcepto; etiqueta: string }> = [
  { valor: 'dejar', etiqueta: 'Dejarlos como están' },
  { valor: 'todos', etiqueta: 'Pasarlos todos al valor general' },
  { valor: 'elegidos', etiqueta: 'Elegir uno por uno' },
]

const plural = (n: number) => `${n} producto${n === 1 ? '' : 's'}`

// Aviso «Aplicar» de un concepto en uso (F-PRE-28; ProductoEditar.dc.html): cuántos productos usan el general y cambian, cuántos tienen
// valores propios y qué hacer con esos (dejarlos, pasarlos todos o elegir uno por uno, con buscador). Cancelar no aplica nada. Empresa
// activa: no aplica (los conceptos son de la organización); el aviso no se cierra ni pierde lo elegido al cambiar de empresa.
export function AvisoCambioConcepto({ concepto, datos, escribiendo, onContar, onListar, onAplicar, onCancelar, onVolver }: Props) {
  const [impacto, setImpacto] = useState<ImpactoConcepto | null>(null)
  const [errorConteo, setErrorConteo] = useState(false)
  const [modo, setModo] = useState<ModoCambioConcepto>('dejar')
  const [buscar, setBuscar] = useState('')
  const [filas, setFilas] = useState<FilaImpacto[]>([])
  const [hayMas, setHayMas] = useState(false)
  const [cargandoLista, setCargandoLista] = useState(false)
  const [errorLista, setErrorLista] = useState(false)
  const [tildados, setTildados] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  // Queda marcado aunque se cierre el mensaje: después de un rechazo, cancelar no descarta lo escrito.
  const [rechazado, setRechazado] = useState(false)
  const peticionConteo = useRef(0)
  const peticionLista = useRef(0)
  const cambia = camposQueCambian(concepto, datos)

  const contar = useCallback(async () => {
    const peticion = ++peticionConteo.current
    setErrorConteo(false)
    try {
      const resultado = await onContar(concepto.id, datos)
      if (peticion === peticionConteo.current) setImpacto(resultado)
    } catch (falla) {
      console.error('No pudimos contar el impacto del cambio del concepto.', falla)
      if (peticion === peticionConteo.current) setErrorConteo(true)
    }
  }, [onContar, concepto.id, datos])

  useEffect(() => { void contar() }, [contar])

  // Lista de los que tienen valores propios: por tandas, recomenzando al buscar (la última petición gana).
  const cargarLista = useCallback(async (reiniciar: boolean, despues: string | null) => {
    const peticion = ++peticionLista.current
    setCargandoLista(true)
    setErrorLista(false)
    try {
      const tanda = await onListar(concepto.id, datos, buscar, despues)
      if (peticion !== peticionLista.current) return
      setFilas((actuales) => (reiniciar ? tanda : [...actuales, ...tanda]))
      setHayMas(tanda.length === TANDA_IMPACTO)
    } catch (falla) {
      console.error('No pudimos listar los productos con valores propios.', falla)
      if (peticion === peticionLista.current) setErrorLista(true)
    } finally {
      if (peticion === peticionLista.current) setCargandoLista(false)
    }
  }, [onListar, concepto.id, datos, buscar])

  useEffect(() => {
    if (modo !== 'elegidos') return
    setFilas([])
    setHayMas(false)
    void cargarLista(true, null)
  }, [modo, cargarLista])

  const cargarMas = () => {
    const ultimo = filas[filas.length - 1]
    if (ultimo && !cargandoLista) void cargarLista(false, ultimo.productoId)
  }

  const alternar = (id: string) => setTildados((actuales) => {
    const siguiente = new Set(actuales)
    if (siguiente.has(id)) siguiente.delete(id)
    else if (siguiente.size < LIMITE_PRODUCTOS_ELEGIDOS) siguiente.add(id)
    return siguiente
  })
  const tildarTodos = () => setTildados((actuales) => {
    const siguiente = new Set(actuales)
    for (const fila of filas) if (siguiente.size < LIMITE_PRODUCTOS_ELEGIDOS) siguiente.add(fila.productoId)
    return siguiente
  })

  const aplicar = async () => {
    if (!impacto) return
    const resultado = await onAplicar(modo, modo === 'elegidos' ? [...tildados] : [], impacto.actualizadoEn)
    if (!resultado.ok) {
      setError(resultado.mensaje)
      setRechazado(true)
    }
  }

  // Mientras se escribe no se cierra: la respuesta todavía puede ser un rechazo.
  const volver = () => { if (!escribiendo) onVolver() }

  const hayPropios = (impacto?.propios ?? 0) > 0
  let contenido
  if (errorConteo) contenido = <EstadoError descripcion="No pudimos calcular a cuántos productos afecta el cambio." reintentar={() => void contar()} />
  else if (!impacto) contenido = <EstadoCargaPagina lineas={2} />
  else {
    contenido = (
      <Stack spacing={1.5}>
        <Typography variant="s">
          <b>{plural(impacto.usan)}</b> {impacto.usan === 1 ? 'usa' : 'usan'} el general y {impacto.usan === 1 ? 'cambia' : 'cambian'}.{' '}
          <b>{plural(impacto.propios)}</b> {impacto.propios === 1 ? 'tiene' : 'tienen'} valores propios.
          {hayPropios ? ' ¿Qué hacemos con esos?' : ''}
        </Typography>
        {hayPropios ? (
          <RadioGroup aria-label="Qué hacer con los productos que tienen valores propios" value={modo} onChange={(evento) => setModo(evento.target.value as ModoCambioConcepto)}>
            {OPCIONES.map((opcion) => (
              <FormControlLabel key={opcion.valor} value={opcion.valor} control={<Radio size="small" />} label={opcion.etiqueta} disabled={escribiendo} />
            ))}
          </RadioGroup>
        ) : null}
        {hayPropios && modo === 'elegidos' ? (
          <Stack spacing={1}>
            <TextField size="small" value={buscar} onChange={(evento) => setBuscar(evento.target.value)} placeholder="Buscar producto por nombre o código" slotProps={{ htmlInput: { 'aria-label': 'Buscar producto por nombre o código' } }} />
            <Table size="small" aria-label="Productos con valores propios">
              <TableHead>
                <TableRow>
                  <TableCell padding="checkbox" aria-label="Elegir" />
                  <TableCell>Producto</TableCell>
                  <TableCell align="right">Hoy (propio)</TableCell>
                  <TableCell align="right">Quedaría</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filas.map((fila) => {
                  const marcado = tildados.has(fila.productoId)
                  // Cómo queda cada campo que cambia: lo que ya usaba el general toma el nuevo; un valor propio solo pasa al general si está tildado.
                  const alGeneralU = cambia.unidades && (marcado || !fila.hoyUnidadesPropias)
                  const alGeneralD = cambia.descuento && (marcado || !fila.hoyDescuentoPropio)
                  const quedaria = {
                    u: alGeneralU ? fila.quedariaUnidades : fila.hoyUnidades,
                    up: alGeneralU ? false : fila.hoyUnidadesPropias,
                    d: alGeneralD ? fila.quedariaDescuento : fila.hoyDescuento,
                    dp: alGeneralD ? false : fila.hoyDescuentoPropio,
                  }
                  return (
                    <TableRow key={fila.productoId} hover selected={marcado}>
                      <TableCell padding="checkbox">
                        <Checkbox size="small" checked={marcado} disabled={escribiendo} onChange={() => alternar(fila.productoId)} slotProps={{ input: { 'aria-label': `Elegir ${fila.nombre}` } }} />
                      </TableCell>
                      <TableCell>
                        <b>{fila.nombre}</b>
                        <Typography variant="xs" component="span" sx={{ display: 'block' }}>{fila.sku}</Typography>
                      </TableCell>
                      <TableCell align="right">{valorEscala(fila.hoyUnidades, fila.hoyUnidadesPropias, fila.hoyDescuento, fila.hoyDescuentoPropio)}</TableCell>
                      <TableCell align="right">
                        <b>{valorEscala(quedaria.u, quedaria.up, quedaria.d, quedaria.dp)}</b>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
            {filas.length === 0 && !cargandoLista && !errorLista ? <Typography variant="xs">No hay productos que coincidan con la búsqueda.</Typography> : null}
            <CargaInfinita hayMas={hayMas} cargando={cargandoLista} hayError={errorLista} onCargarMas={cargarMas} sustantivo="productos" cargados={filas.length} mostrarFin={filas.length > 0} />
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Button size="small" color="inherit" onClick={tildarTodos} disabled={escribiendo || filas.length === 0}>Tildar todos</Button>
              <Button size="small" color="inherit" onClick={() => setTildados(new Set())} disabled={escribiendo || tildados.size === 0}>Destildar todos</Button>
              <Typography variant="xs" sx={{ flex: 1, textAlign: 'right' }} aria-live="polite">{`${tildados.size} tildados para cambiar`}</Typography>
            </Stack>
            {tildados.size >= LIMITE_PRODUCTOS_ELEGIDOS ? (
              <Typography variant="xs" role="status">{`Llegaste al máximo de ${LIMITE_PRODUCTOS_ELEGIDOS} productos tildados por vez: aplicá este cambio y repetí con el resto, o usá «Pasarlos todos al valor general».`}</Typography>
            ) : null}
            {hayMas ? <Typography variant="xs">«Tildar todos» tilda los productos ya cargados (hasta {LIMITE_PRODUCTOS_ELEGIDOS}); para todos los demás usá «Pasarlos todos al valor general».</Typography> : null}
          </Stack>
        ) : null}
      </Stack>
    )
  }

  return (
    <Dialog open onClose={volver} fullWidth maxWidth="sm" aria-labelledby="titulo-aviso-concepto">
      <TituloDialogo id="titulo-aviso-concepto" onCerrar={volver}>{tituloAviso(concepto, datos)}</TituloDialogo>
      <DialogContent>
        <Stack spacing={2}>
          {contenido}
          {error ? <Alert severity="error" role="alert" onClose={() => setError(null)}>{error}</Alert> : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={rechazado || errorConteo ? onVolver : onCancelar} disabled={escribiendo}>Cancelar</Button>
        <Button variant="contained" onClick={() => void aplicar()} disabled={escribiendo || !impacto || errorConteo}>Aplicar</Button>
      </DialogActions>
    </Dialog>
  )
}
