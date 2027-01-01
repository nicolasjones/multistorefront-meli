import { useState } from 'react'
import { Alert, Box, Tab, Tabs } from '@mui/material'
import { EncabezadoPagina } from '../../components/pagina/EncabezadoPagina'
import { ContenedorSeccion } from '../../components/pagina/ContenedorSeccion'
import { ContextoOrganizacionActiva } from '../../components/pagina/ContextoOrganizacionActiva'
import { IngresoMercaderiaForm } from '../../components/stock/IngresoMercaderiaForm'
import { HistorialIngresos } from '../../components/stock/HistorialIngresos'
import { ArchivoIngresos } from '../../components/stock/ArchivoIngresos'
import { useNivelSeccion } from '../../hooks/useNivelSeccion'
import { EstadoCargaPagina } from '../../components/estados/EstadosPagina'
import { PestanasStock } from './PestanasStock'

// F-PRV-04/F-PRV-05: pestaña «Ingreso de mercadería» dentro de Stock. El formulario
// se oculta con solo lectura; el historial queda visible (RLS es la autorización real).
// F-MIG-03: segunda pestaña «Archivo anterior al sistema» (solo consulta).
export function IngresosMercaderia() {
  const [revision, setRevision] = useState(0)
  const [anulaciones, setAnulaciones] = useState(0)
  const [vista, setVista] = useState<'ingresos' | 'archivo'>('ingresos')
  const { nivel, isLoading } = useNivelSeccion('stock')

  return (
    <Box>
      <EncabezadoPagina
        titulo="Ingreso de mercadería"
        descripcion="Lo que llega de cada proveedor: suma stock en el depósito elegido (precargado con el depósito por defecto) y queda en el historial. El stock es compartido: lo ven todas las tiendas."
        contexto={<ContextoOrganizacionActiva />}
      />
      <PestanasStock activa="ingresos" />
      <Tabs
        value={vista}
        onChange={(_, nueva: 'ingresos' | 'archivo') => setVista(nueva)}
        aria-label="Vistas de ingreso de mercadería"
        sx={{ mb: 2 }}
      >
        <Tab value="ingresos" label="Ingresos" id="tab-ingresos" aria-controls={vista === 'ingresos' ? 'panel-ingresos' : undefined} />
        <Tab value="archivo" label="Archivo anterior al sistema" id="tab-archivo" aria-controls={vista === 'archivo' ? 'panel-archivo' : undefined} />
      </Tabs>
      {vista === 'archivo' ? (
        <Box role="tabpanel" id="panel-archivo" aria-labelledby="tab-archivo">
          <ContenedorSeccion>
            <ArchivoIngresos />
          </ContenedorSeccion>
        </Box>
      ) : (
        <Box role="tabpanel" id="panel-ingresos" aria-labelledby="tab-ingresos">
          {isLoading ? <EstadoCargaPagina /> : nivel === 'edicion' ? (
            <IngresoMercaderiaForm onRegistrado={() => setRevision((valor) => valor + 1)} revisionExterna={anulaciones} />
          ) : (
            <Alert severity="info">Tu rol puede ver el historial, pero no registrar ingresos de mercadería.</Alert>
          )}
          <Box sx={{ mt: 2 }}>
            <HistorialIngresos revision={revision} onAnulado={() => setAnulaciones((valor) => valor + 1)} />
          </Box>
        </Box>
      )}
    </Box>
  )
}
