import { Button, Card, Chip, Typography } from '@mui/material'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../estados/EstadosPagina'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../pagina/ContenidoAdaptable'
import {
  type ProveedorDolar,
  textoCotizacionProveedor,
  textoUsaDolar,
} from '../../lib/cotizacionProveedor'

type Props = {
  proveedores: ProveedorDolar[]
  cargando: boolean
  hayError: boolean
  onReintentar: () => void
  // Sin edición no hay «Cambiar» (solo lectura).
  onCambiar?: (proveedor: ProveedorDolar) => void
  // «Todas mis empresas» con alcance por empresa: el General varía.
  variaPorEmpresa?: boolean
  proveedorAbiertoId?: string | null
}

// Tabla de proveedores (F-PRE-16, FR-003; CotizacionProveedor.dc.html): `Proveedor`, `Moneda de costo`, `Usa`,
// `Cotización`, `Productos` y «Cambiar». No muestra CUIT ni contacto (D13). El servidor entrega todos los proveedores
// de la organización en una sola respuesta (son decenas), así que no hay tandas ni paginación.
export function TablaProveedoresDolar({ proveedores, cargando, hayError, onReintentar, onCambiar, variaPorEmpresa = false, proveedorAbiertoId = null }: Props) {
  if (hayError) return <EstadoError descripcion="No pudimos leer los proveedores." reintentar={onReintentar} />
  if (cargando) return <EstadoCargaPagina lineas={4} />
  if (proveedores.length === 0) return <EstadoVacio titulo="Todavía no hay proveedores" descripcion="Cuando cargues un proveedor lo vas a ver acá para elegir su moneda y su dólar." />

  const columnas: ColumnaAdaptable<ProveedorDolar>[] = [
    { clave: 'proveedor', encabezado: 'Proveedor', render: (p) => <Typography component="span" sx={{ fontWeight: 600 }}>{p.nombre}</Typography> },
    { clave: 'moneda', encabezado: 'Moneda de costo', render: (p) => (p.monedaCosto === 'USD' ? 'Dólares' : 'Pesos') },
    {
      clave: 'usa',
      encabezado: 'Usa',
      render: (p) => <Chip size="small" color={p.monedaCosto === 'ARS' ? 'default' : p.dolarModo === 'propio' ? 'primary' : 'info'} label={textoUsaDolar(p)} />,
    },
    {
      clave: 'cotizacion',
      encabezado: 'Cotización',
      align: 'right',
      render: (p) => <Typography component="span" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{textoCotizacionProveedor(p, variaPorEmpresa)}</Typography>,
    },
    { clave: 'productos', encabezado: 'Productos', align: 'right', render: (p) => p.productos },
  ]

  return (
    <Card variant="outlined" component="section" aria-label="Proveedores y su dólar">
      <ContenidoAdaptable
        items={proveedores}
        columnas={columnas}
        obtenerClave={(p) => p.proveedorId}
        etiquetaTabla="Proveedores y su dólar"
        varianteFila={(p) => (p.proveedorId === proveedorAbiertoId ? 'destacada' : undefined)}
        acciones={onCambiar ? (p) => <Button size="small" variant="outlined" onClick={() => onCambiar(p)} aria-label={`Cambiar moneda y dólar de ${p.nombre}`}>Cambiar</Button> : undefined}
      />
    </Card>
  )
}
