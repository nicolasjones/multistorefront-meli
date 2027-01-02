import { Link as RouterLink } from 'react-router'
import { Tab, Tabs } from '@mui/material'
import { useNivelSeccion } from '../../hooks/useNivelSeccion'

// Pestañas «Stock actual · Movimientos · Ingreso de mercadería · Depósitos de mercadería» del
// prototipo (la última, F-STK-14) más «Carga en lote» (F-STK-10, no dibujada en el prototipo). La pestaña activa la decide quien la renderiza; cada una
// es un enlace real, así que funcionan con teclado y lector. «Faltantes» (F-STK-17, con prototipo en Ventas) va antes de «Actualizar por Excel» (F-STK-07), que va al final
// y solo se ofrece con `edicion` en Stock (la base es la autorización real).
// «Más vendidos» (F-STK-18) va al final, después de «Actualizar por Excel» (orden de la spec) y, a
// diferencia de esa, no se limita a `edicion`: es un reporte de lectura, así que se ofrece con
// `lectura` o `edicion` en Stock (FR-401). La autorización real de la ruta es la sección `stock`.
// Con diez pestañas a 1280 px la tira se desplazaba (+594 px): bajan de renglón en vez de esconderse (MSF-1144).
// La marca de la pestaña activa pasa del indicador deslizante (que no sigue al salto de renglón) a un borde propio.
const SX_PESTANAS_EN_VARIOS_RENGLONES = {
  '& .MuiTabs-flexContainer': { flexWrap: 'wrap' },
  '& .MuiTabs-indicator': { display: 'none' },
  '& .MuiTab-root': { borderBottom: 2, borderColor: 'transparent' },
  '& .MuiTab-root.Mui-selected': { borderColor: 'primary.main' },
} as const

export function PestanasStock({ activa }: { activa: 'stock' | 'movimientos' | 'ingresos' | 'ordenes-compra' | 'depositos' | 'lote' | 'toma' | 'faltantes' | 'excel' | 'mas-vendidos' }) {
  const { nivel } = useNivelSeccion('stock')
  return (
    <Tabs value={activa} aria-label="Secciones de Stock" sx={{ mb: 2, ...SX_PESTANAS_EN_VARIOS_RENGLONES }}>
      <Tab value="stock" label="Stock actual" component={RouterLink} to="/stock" />
      <Tab value="movimientos" label="Movimientos" component={RouterLink} to="/stock/movimientos" />
      <Tab value="ingresos" label="Ingreso de mercadería" component={RouterLink} to="/stock/ingresos" />
      {/* F-PRV-09: las órdenes de compra a proveedor salen del listado de reposición de Stock. */}
      <Tab value="ordenes-compra" label="Órdenes de compra" component={RouterLink} to="/stock/ordenes-compra" />
      <Tab value="depositos" label="Depósitos de mercadería" component={RouterLink} to="/stock/depositos" />
      <Tab value="lote" label="Carga en lote" component={RouterLink} to="/stock/lote" />
      <Tab value="toma" label="Toma de inventario" component={RouterLink} to="/stock/toma-inventario" />
      <Tab value="faltantes" label="Faltantes de stock" component={RouterLink} to="/stock/faltantes" />
      {nivel === 'edicion' && <Tab value="excel" label="Actualizar por Excel" component={RouterLink} to="/stock/excel" />}
      <Tab value="mas-vendidos" label="Más vendidos" component={RouterLink} to="/stock/mas-vendidos" />
    </Tabs>
  )
}
