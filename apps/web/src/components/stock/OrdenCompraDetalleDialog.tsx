import { useState } from 'react'
import {
  Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Link, MenuItem, Stack, Table, TableBody,
  TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material'
import { Link as RouterLink } from 'react-router'
import { EtiquetaEstado } from '../base/EtiquetaEstado'
import { EstadoCargaPagina, EstadoError } from '../estados/EstadosPagina'
import { useProveedoresBasico } from '../../hooks/useProveedoresBasico'
import { useDetalleOrdenCompra, useCambiarEstadoOrdenCompra, useDefinirProveedorOrden } from '../../hooks/useOrdenesCompra'
import { ESTADOS_ORDEN, mensajeDeErrorOrden } from '../../lib/ordenesCompra'

type Props = {
  abierto: boolean
  ordenId: string | null
  puedeEditar: boolean
  onCerrar: () => void
  onCambiada: () => void
  // Se definió el proveedor de una orden que no lo tenía.
  onProveedorDefinido?: () => void
  onAnular: (ordenId: string) => void
}

const MENSAJE_POR_DEFECTO = 'No pudimos cambiar el estado de la orden. Intentá de nuevo.'
const MENSAJE_PROVEEDOR_POR_DEFECTO = 'No pudimos definir el proveedor de la orden. Intentá de nuevo.'

const formatearFecha = (fecha: string | null) => (fecha ? fecha.split('-').reverse().join('/') : '—')

// F-PRV-09: detalle de la orden (cabecera y líneas) y sus dos transiciones:
// «Marcar como recibida» y «Anular». Recibir NO mueve stock: la mercadería entra por
// «Ingreso de mercadería». F-PRV-10: muestra el número y «Pedido por», «Sin definir» cuando la orden no tiene
// proveedor y, con edición en Stock y la orden emitida, permite definirlo.
export function OrdenCompraDetalleDialog({ abierto, ordenId, puedeEditar, onCerrar, onCambiada, onProveedorDefinido, onAnular }: Props) {
  const { detalle, hayError, cargando, recargar } = useDetalleOrdenCompra(abierto ? ordenId : null)
  const { cambiar, enviando } = useCambiarEstadoOrdenCompra()
  const { definir, enviando: definiendo } = useDefinirProveedorOrden()
  const { proveedores, cargando: cargandoProveedores } = useProveedoresBasico()
  const [proveedorElegido, setProveedorElegido] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Otra orden (o reabrir): el error de la anterior no se arrastra. Se ajusta en el mismo render.
  const [ordenVista, setOrdenVista] = useState<string | null>(abierto ? ordenId : null)
  const ordenActual = abierto ? ordenId : null
  if (ordenActual !== ordenVista) {
    setOrdenVista(ordenActual)
    setError(null)
    setProveedorElegido('')
  }

  const marcarRecibida = async () => {
    if (!detalle || enviando) return
    setError(null)
    const resultado = await cambiar(detalle.id, 'recibida')
    if (!resultado.ok) {
      setError(mensajeDeErrorOrden(resultado.error, MENSAJE_POR_DEFECTO))
      return
    }
    void recargar()
    onCambiada()
  }

  const definirProveedor = async () => {
    if (!detalle || definiendo || proveedorElegido === '') return
    setError(null)
    const resultado = await definir(detalle.id, proveedorElegido)
    if (!resultado.ok) {
      setError(mensajeDeErrorOrden(resultado.error, MENSAJE_PROVEEDOR_POR_DEFECTO))
      return
    }
    setProveedorElegido('')
    void recargar()
    onProveedorDefinido?.()
  }

  const puedeDefinirProveedor = puedeEditar && detalle?.estado === 'emitida' && detalle.proveedor === null
  const proveedoresActivos = proveedores.filter((proveedor) => proveedor.activo)

  const estado = detalle ? ESTADOS_ORDEN.find((opcion) => opcion.valor === detalle.estado) : undefined

  return (
    <Dialog open={abierto} onClose={onCerrar} fullWidth maxWidth="sm" aria-labelledby="titulo-detalle-orden-compra">
      <DialogTitle id="titulo-detalle-orden-compra">
        <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap">
          <span>{detalle ? `Orden ${detalle.numero}` : 'Orden de compra'}</span>
          {estado ? <EtiquetaEstado texto={estado.etiqueta} variante={estado.variante} /> : null}
        </Stack>
      </DialogTitle>
      <DialogContent>
        {cargando ? (
          <EstadoCargaPagina />
        ) : hayError ? (
          <EstadoError descripcion="No pudimos cargar el detalle de la orden." reintentar={() => void recargar()} />
        ) : !detalle ? (
          <Typography variant="xs">No encontramos la orden.</Typography>
        ) : (
          <Stack spacing={2}>
            {error ? <Alert severity="error">{error}</Alert> : null}
            <Stack spacing={0.5}>
              <Typography variant="s">Proveedor: <strong>{detalle.proveedor ?? 'Sin definir'}</strong></Typography>
              <Typography variant="s">Pedido por: <strong>{detalle.pedido_por_nombre ?? '—'}</strong></Typography>
              <Typography variant="s">Empresa: <strong>{detalle.empresa ?? '—'}</strong></Typography>
              <Typography variant="s">Fecha: <strong>{formatearFecha(detalle.fecha)}</strong></Typography>
              {detalle.fecha_recepcion ? (
                <Typography variant="s">Recibida: <strong>{formatearFecha(detalle.fecha_recepcion)}</strong></Typography>
              ) : null}
              {detalle.ingreso_id ? (
                <Typography variant="s">
                  Ingreso de mercadería:{' '}
                  <Link component={RouterLink} to="/stock/ingresos" underline="hover">
                    {`ingreso del ${formatearFecha(detalle.ingreso_fecha)}`}
                  </Link>
                </Typography>
              ) : null}
              {detalle.motivo_anulacion ? (
                <Typography variant="s">Motivo de la anulación: <strong>{detalle.motivo_anulacion}</strong></Typography>
              ) : null}
              {detalle.observaciones ? (
                <Typography variant="s">Observaciones: <strong>{detalle.observaciones}</strong></Typography>
              ) : null}
            </Stack>

            {puedeDefinirProveedor ? (
              <Stack direction="row" spacing={1} alignItems="flex-start" useFlexGap flexWrap="wrap">
                <TextField
                  select
                  size="small"
                  label="Definir proveedor"
                  value={proveedorElegido}
                  onChange={(evento) => setProveedorElegido(evento.target.value)}
                  disabled={cargandoProveedores || definiendo}
                  sx={{ minWidth: 240 }}
                  slotProps={{ select: { displayEmpty: true } }}
                >
                  {proveedoresActivos.map((opcion) => (
                    <MenuItem key={opcion.id} value={opcion.id}>{opcion.razon_social}</MenuItem>
                  ))}
                </TextField>
                <Button variant="outlined" onClick={() => void definirProveedor()} disabled={proveedorElegido === '' || definiendo}>
                  {definiendo ? 'Guardando…' : 'Guardar proveedor'}
                </Button>
              </Stack>
            ) : null}

            <Table size="small" aria-label="Productos de la orden de compra">
              <TableHead>
                <TableRow>
                  <TableCell>Producto</TableCell>
                  <TableCell align="right">Cantidad</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {detalle.lineas.map((linea) => (
                  <TableRow key={linea.producto_id}>
                    <TableCell>
                      <Stack spacing={0}>
                        <Typography variant="b">{linea.producto_nombre}</Typography>
                        <Typography variant="xs">{linea.producto_sku ?? '—'}</Typography>
                      </Stack>
                    </TableCell>
                    <TableCell align="right">{linea.cantidad}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onCerrar}>Cerrar</Button>
        {puedeEditar && detalle?.estado === 'emitida' ? (
          <>
            <Button color="warning" onClick={() => onAnular(detalle.id)} disabled={enviando}>Anular</Button>
            <Button variant="contained" onClick={() => void marcarRecibida()} disabled={enviando}>
              {enviando ? 'Guardando…' : 'Marcar como recibida'}
            </Button>
          </>
        ) : null}
      </DialogActions>
    </Dialog>
  )
}
