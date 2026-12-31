import { useEffect, useMemo, useState } from 'react'
import { Alert, Box, Button, IconButton, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'
import { EstadoCargaPagina, EstadoError } from '../estados/EstadosPagina'
import { useConceptosEscala } from '../../hooks/useConceptosEscala'
import { useEscalasProducto } from '../../hooks/useEscalasProducto'
import { formatearPct } from '../../lib/conceptosEscala'
import {
  ESCALAS_MAXIMAS,
  type EscalaProducto,
  MENSAJE_ELEGIR_CONCEPTO,
  descuentoEfectivo,
  guardarEscalasProducto,
  hayCambiosEscalasProducto,
  mensajeErrorEscalasProducto,
  precioPorUnidad,
  quedaDebajoDelCosto,
  unidadesEfectivas,
  validarEscalasProducto,
} from '../../lib/escalasCantidad'
import { formatearImporte } from '../../lib/formatoImporte'
import type { Moneda } from '../../lib/productos'
import { supabaseClient } from '../../lib/supabase'
import { ConceptosEscala } from './ConceptosEscala'

type Props = {
  productoId: string
  moneda: Moneda
  // Precio de lista sin IVA (texto del formulario o del producto): el precio c/u de la fila sale de acá, sin regla de empresa.
  precioLista: string
  // Solo para quien ya ve costos (sección `rentabilidad`); null = no se muestra ninguna nota de costo.
  costo: string | null
  // «Descuento máximo» del producto (MSF-1088): topa el % de cada escala; null = sin máximo.
  descuentoMaximo?: number | null
  cotizacion: number | null
  soloLectura: boolean
}

const FILA_NUEVA: EscalaProducto = { conceptoId: '', concepto: '', unidadesGeneral: 0, descuentoGeneral: 0, unidades: '', descuento: '' }

// Tarjeta «Descuentos por cantidad» de la ficha (ProductoEditar.dc.html): una fila por concepto con Desde unidades, Descuento y Precio c/u
// sin IVA. Vacío usa el valor general del concepto; escribir lo vuelve propio. «Guardar escalas» reemplaza el conjunto entero con control de
// versión. Empresa activa: no aplica (las escalas son de la organización y las comparten las tiendas).
export function EscalasCantidad({ productoId, moneda, precioLista, costo, descuentoMaximo = null, cotizacion, soloLectura }: Props) {
  const { datos, cargando, hayError, recargar } = useEscalasProducto(productoId)
  const { conceptos, recargar: recargarConceptos } = useConceptosEscala(true)
  const [filas, setFilas] = useState<EscalaProducto[]>([])
  const [intentoGuardar, setIntentoGuardar] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [mensaje, setMensaje] = useState<{ tipo: 'error' | 'success' | 'warning'; texto: string } | null>(null)

  useEffect(() => {
    setFilas(datos?.escalas ?? [])
    setIntentoGuardar(false)
  }, [datos])

  const sucio = datos !== null && hayCambiosEscalasProducto(filas, datos.escalas)
  const validacion = useMemo(() => validarEscalasProducto(filas.filter((f) => f.conceptoId !== '')), [filas])
  const hayFilaSinConcepto = filas.some((f) => f.conceptoId === '')
  const usados = new Set(filas.map((f) => f.conceptoId))

  const cambiar = (indice: number, cambio: Partial<EscalaProducto>) => {
    setFilas((actuales) => actuales.map((f, i) => (i === indice ? { ...f, ...cambio } : f)))
    setMensaje(null)
  }
  const elegirConcepto = (indice: number, conceptoId: string) => {
    const c = conceptos.find((x) => x.id === conceptoId)
    if (c) cambiar(indice, { conceptoId: c.id, concepto: c.nombre, unidadesGeneral: c.unidades, descuentoGeneral: c.descuentoPct })
  }

  const guardar = async () => {
    setIntentoGuardar(true)
    setMensaje(null)
    if (hayFilaSinConcepto || validacion.hayErrores || !datos) return
    setGuardando(true)
    try {
      await guardarEscalasProducto(supabaseClient, productoId, datos.version, filas)
      await recargar()
      setIntentoGuardar(false)
      setMensaje({ tipo: 'success', texto: 'Escalas guardadas' })
    } catch (error) {
      console.error('No pudimos guardar las escalas por cantidad del producto.', error)
      const conflicto = (error as { code?: string } | null)?.code === '40001'
      if (conflicto) await recargar()
      setMensaje({ tipo: conflicto ? 'warning' : 'error', texto: mensajeErrorEscalasProducto(error) })
    } finally {
      setGuardando(false)
    }
  }

  // Al cerrar «Conceptos…» se recargan los conceptos; las escalas solo si no hay filas sin guardar (recargar las descartaría).
  const alCerrarConceptos = () => {
    void recargarConceptos()
    if (!sucio && !hayFilaSinConcepto) void recargar()
  }

  let contenido
  if (hayError) contenido = <EstadoError descripcion="No pudimos leer las escalas del producto." reintentar={() => void recargar()} />
  else if (cargando && datos === null) contenido = <EstadoCargaPagina lineas={2} />
  else {
    contenido = (
      <Stack spacing={1.5}>
        {filas.length === 0 ? (
          <Typography variant="b" color="text.secondary">Este producto no tiene escalas por cantidad: se vende al precio de lista.</Typography>
        ) : (
          <Table size="small" aria-label="Escalas por cantidad">
            <TableHead>
              <TableRow>
                <TableCell>Concepto</TableCell>
                <TableCell>Desde unidades</TableCell>
                <TableCell>Descuento</TableCell>
                <TableCell>Precio c/u sin IVA</TableCell>
                <TableCell aria-label="Acciones" />
              </TableRow>
            </TableHead>
            <TableBody>
              {filas.map((fila, i) => {
                const sinConcepto = fila.conceptoId === ''
                const errores = sinConcepto ? {} : validacion.porConcepto[fila.conceptoId] ?? {}
                const pctPedido = descuentoEfectivo(fila)
                const frenada = !sinConcepto && descuentoMaximo !== null && pctPedido > descuentoMaximo
                const pct = frenada && descuentoMaximo !== null ? descuentoMaximo : pctPedido
                const precio = sinConcepto ? null : precioPorUnidad(precioLista, pct)
                const debajo = costo !== null && !sinConcepto ? quedaDebajoDelCosto({ moneda, precioLista, costo }, pct, cotizacion) : null
                return (
                  <TableRow key={`fila-${i}`}>
                    <TableCell>
                      <TextField
                        select
                        size="small"
                        label="Concepto"
                        value={fila.conceptoId}
                        onChange={(e) => elegirConcepto(i, e.target.value)}
                        disabled={soloLectura || guardando}
                        error={intentoGuardar && sinConcepto}
                        helperText={intentoGuardar && sinConcepto ? MENSAJE_ELEGIR_CONCEPTO : undefined}
                        fullWidth
                      >
                        {sinConcepto ? <MenuItem value="" disabled>Elegí un concepto</MenuItem> : null}
                        {conceptos.filter((c) => c.id === fila.conceptoId || !usados.has(c.id)).map((c) => (
                          <MenuItem key={c.id} value={c.id}>{c.nombre}</MenuItem>
                        ))}
                      </TextField>
                    </TableCell>
                    <TableCell>
                      <TextField
                        size="small"
                        label="Desde unidades"
                        value={fila.unidades}
                        onChange={(e) => cambiar(i, { unidades: e.target.value })}
                        placeholder={sinConcepto ? '' : String(fila.unidadesGeneral)}
                        disabled={soloLectura || guardando || sinConcepto}
                        error={Boolean(errores.unidades)}
                        helperText={errores.unidades ?? (sinConcepto ? undefined : fila.unidades.trim() === '' ? 'General' : `Propio (general: ${fila.unidadesGeneral})`)}
                        slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                      />
                    </TableCell>
                    <TableCell>
                      <TextField
                        size="small"
                        label="Descuento %"
                        value={fila.descuento}
                        onChange={(e) => cambiar(i, { descuento: e.target.value })}
                        placeholder={sinConcepto ? '' : formatearPct(fila.descuentoGeneral)}
                        disabled={soloLectura || guardando || sinConcepto}
                        error={Boolean(errores.descuento)}
                        helperText={errores.descuento ?? (sinConcepto ? undefined : fila.descuento.trim() === '' ? 'General' : `Propio (general: ${formatearPct(fila.descuentoGeneral)} %)`)}
                        slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                      />
                    </TableCell>
                    <TableCell>
                      <Typography variant="b" component="span">{precio === null ? '—' : formatearImporte(precio)}</Typography>
                      {frenada ? <Typography variant="caption" color="warning.main" sx={{ display: 'block' }}>{`Frenado por el máximo (${formatearPct(descuentoMaximo ?? 0)} %)`}</Typography> : null}
                      {debajo ? <Typography variant="caption" color="warning.main" sx={{ display: 'block' }}>Queda debajo del costo</Typography> : null}
                      {!sinConcepto && Number.isFinite(unidadesEfectivas(fila)) ? <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{`desde ${unidadesEfectivas(fila)} u.`}</Typography> : null}
                    </TableCell>
                    <TableCell>
                      {soloLectura ? null : (
                        <IconButton aria-label={`Eliminar escala ${fila.concepto || 'nueva'}`} size="small" disabled={guardando} onClick={() => setFilas((a) => a.filter((_, j) => j !== i))}>
                          ✕
                        </IconButton>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
        {mensaje ? <Alert severity={mensaje.tipo} role={mensaje.tipo === 'error' ? 'alert' : 'status'}>{mensaje.texto}</Alert> : null}
        {soloLectura ? null : (
          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ alignItems: 'center' }}>
            <Button variant="outlined" size="small" disabled={guardando || filas.length >= ESCALAS_MAXIMAS || conceptos.length === 0} onClick={() => setFilas((a) => [...a, FILA_NUEVA])}>
              + Agregar escala
            </Button>
            <Button variant="contained" size="small" disabled={!sucio || guardando} onClick={() => void guardar()}>
              {guardando ? 'Guardando…' : 'Guardar escalas'}
            </Button>
            {sucio ? <Typography variant="caption" color="text.secondary">Sin guardar</Typography> : null}
          </Stack>
        )}
      </Stack>
    )
  }

  return (
    <Stack spacing={1.5} component="section" aria-labelledby="escalas-cantidad-titulo">
      <Box>
        <Typography id="escalas-cantidad-titulo" variant="subtitle2" component="h3">Descuentos por cantidad</Typography>
        <Typography variant="caption" color="text.secondary">Rige para todos los clientes. La línea usa la escala de más unidades que la cantidad alcance. El precio c/u es sobre el precio de lista; cada tienda aplica su regla.</Typography>
      </Box>
      {contenido}
      <ConceptosEscala soloLectura={soloLectura} onCerrar={alCerrarConceptos} />
    </Stack>
  )
}
