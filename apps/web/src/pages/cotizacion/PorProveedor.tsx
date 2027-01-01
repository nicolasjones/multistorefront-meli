import { lazy, Suspense, useState } from 'react'
import { Alert, Snackbar, Stack } from '@mui/material'
import { HistorialCargasTipos } from '../../components/cotizacion/HistorialCargasTipos'
import { TablaProveedoresDolar } from '../../components/cotizacion/TablaProveedoresDolar'
import { TarjetaTiposDolar } from '../../components/cotizacion/TarjetaTiposDolar'
import { ContextoOrganizacionActiva } from '../../components/pagina/ContextoOrganizacionActiva'
import { EncabezadoPagina } from '../../components/pagina/EncabezadoPagina'
import { FiltroEmpresa } from '../../components/pagina/FiltroEmpresa'
import { useConfiguracionCotizacion } from '../../hooks/useConfiguracionCotizacion'
import { useEstadoCotizacion } from '../../hooks/useCotizacion'
import { useFiltroPorEmpresaActiva } from '../../hooks/useFiltroPorEmpresaActiva'
import { useNivelSeccion } from '../../hooks/useNivelSeccion'
import { useProveedoresDolar } from '../../hooks/useProveedoresDolar'
import { useTiposDolar } from '../../hooks/useTiposDolar'
import type { CambioTipo, ProveedorDolar } from '../../lib/cotizacionProveedor'

// El diálogo (MUI Dialog + formulario) queda fuera de la carga de la vista (Principio VI).
const DialogoDolarProveedor = lazy(() =>
  import('../../components/cotizacion/DialogoDolarProveedor').then((modulo) => ({ default: modulo.DialogoDolarProveedor })),
)
const DialogoGuardarCotizaciones = lazy(() =>
  import('../../components/cotizacion/DialogoGuardarCotizaciones').then((modulo) => ({ default: modulo.DialogoGuardarCotizaciones })),
)

// Vista «Por proveedor» de la cotización (MSF-1070, F-PRE-16 y F-PRE-17; CotizacionProveedor.dc.html): tipos de dólar con la
// carga de sus valores («Guardar cotizaciones» con vista previa), moneda y dólar de cada proveedor y el historial de cargas. Tipos y asignaciones son de la ORGANIZACIÓN y no se filtran por empresa; lo que sigue a la
// empresa activa (Principio VIII) es la columna `Cotización` de quien usa el General cuando el alcance es «una por
// empresa»: en «Todas mis empresas» ese valor «Varía por empresa». Al cambiar la empresa se recargan tipos, proveedores
// General e historial, y un diálogo abierto (el de un proveedor o la revisión de «Guardar cotizaciones») se cierra con aviso sin
// guardar. Con solo lectura no hay botones de escritura.
export function PorProveedor() {
  const { nivel } = useNivelSeccion('cotizacion_dolar')
  const puedeEditar = nivel === 'edicion'
  const config = useConfiguracionCotizacion(true)
  const filtro = useFiltroPorEmpresaActiva()
  const porEmpresa = config.configuracion?.alcance === 'empresa'
  const empresaId = porEmpresa ? filtro.valor : null
  const variaPorEmpresa = porEmpresa && empresaId === null
  const alcanceListo = !config.cargando
  const general = useEstadoCotizacion(empresaId, alcanceListo)
  const tipos = useTiposDolar(alcanceListo, empresaId)
  const proveedores = useProveedoresDolar(empresaId, alcanceListo)
  // El diálogo guarda la empresa con la que se abrió: si la activa cambia, se cierra con aviso.
  const [dialogoPara, setDialogoPara] = useState<{ proveedor: ProveedorDolar; empresaId: string | null } | null>(null)
  // Valores de tipos que se están editando y la revisión abierta (con la empresa activa de cuando se abrió).
  const [edicion, setEdicion] = useState<Record<string, string>>({})
  const [revision, setRevision] = useState<{ cambios: CambioTipo[]; empresaId: string | null } | null>(null)
  const [versionHistorial, setVersionHistorial] = useState(0)
  const [aviso, setAviso] = useState<string | null>(null)
  if (dialogoPara && dialogoPara.empresaId !== empresaId) {
    setDialogoPara(null)
    setAviso('Cambiaste de empresa: el diálogo se cerró sin guardar.')
  }
  if (revision && revision.empresaId !== empresaId) {
    setRevision(null)
    setAviso('Cambiaste de empresa: la revisión de las cotizaciones se cerró sin guardar.')
  }

  const valorGeneral = variaPorEmpresa ? null : (general.estado?.aplicada ?? general.estado?.vigente?.valor ?? null)
  const proveedoresUsanGeneral = proveedores.proveedores.filter((p) => p.monedaCosto === 'USD' && (p.dolarModo === null || p.dolarModo === 'general')).length
  // Solo los tipos activos se ofrecen al asignar (R5).
  const tiposActivos = tipos.tipos.filter((tipo) => tipo.activo)

  const alAplicar = () => {
    setDialogoPara(null)
    setAviso('Moneda y dólar del proveedor actualizados')
    // «N proveedor(es) lo usan» de cada tipo cambia con la asignación; un valor propio suma una fila al historial.
    void tipos.recargar()
    setVersionHistorial((n) => n + 1)
  }

  // Un tipo que dejó de existir o de estar activo no conserva su edición (los valores válidos se vuelven a comparar contra lo vigente).
  const edicionVigente = Object.fromEntries(
    Object.entries(edicion).filter(([id]) => tipos.tipos.some((tipo) => tipo.id === id && tipo.activo)),
  )

  return (
    <Stack spacing={2}>
      <EncabezadoPagina
        titulo="Cotización por proveedor"
        descripcion="El dólar del proveedor se usa en costos y precios de venta de sus productos."
        contexto={<ContextoOrganizacionActiva />}
      />
      {porEmpresa ? (
        <FiltroEmpresa
          empresas={filtro.empresas}
          valor={filtro.valor}
          onCambiar={filtro.cambiar}
          cargando={filtro.cargando}
          hayError={filtro.hayError}
          ariaLabel="Empresa de la cotización"
          textoAyuda={variaPorEmpresa ? 'Elegí una empresa para ver el General que le corresponde.' : undefined}
        />
      ) : null}
      <TarjetaTiposDolar
        tipos={tipos.tipos}
        valorGeneral={valorGeneral}
        proveedoresUsanGeneral={proveedoresUsanGeneral}
        soloLectura={!puedeEditar}
        cargando={tipos.cargando}
        hayError={tipos.hayError}
        escribiendo={tipos.escribiendo}
        onReintentar={() => void tipos.recargar()}
        onCrear={async (nombre, valor) => {
          const resultado = await tipos.crear(nombre, valor)
          if (resultado.ok) setAviso('Tipo de dólar creado')
          return resultado
        }}
        onCambiarEstado={async (tipo, activo) => {
          const resultado = await tipos.cambiarEstado(tipo.id, activo)
          if (resultado.ok) {
            setAviso(activo ? `«${tipo.nombre}» reactivado` : `«${tipo.nombre}» desactivado`)
            void proveedores.recargar()
          }
          return resultado
        }}
        onEliminar={async (tipo) => {
          const resultado = await tipos.eliminar(tipo.id)
          if (resultado.ok) setAviso(`«${tipo.nombre}» eliminado`)
          return resultado
        }}
        edicion={edicionVigente}
        onEditar={(tipo, texto) => setEdicion((actual) => ({ ...actual, [tipo.id]: texto }))}
        onDescartar={() => setEdicion({})}
        onGuardarCotizaciones={(cambios) => setRevision({ cambios, empresaId })}
      />
      <TablaProveedoresDolar
        proveedores={proveedores.proveedores}
        cargando={proveedores.cargando}
        hayError={proveedores.hayError}
        sinAcceso={proveedores.sinAcceso}
        onReintentar={() => void proveedores.recargar()}
        variaPorEmpresa={variaPorEmpresa}
        valorGeneral={valorGeneral}
        proveedorAbiertoId={dialogoPara?.proveedor.proveedorId ?? null}
        onCambiar={puedeEditar ? (proveedor) => setDialogoPara({ proveedor, empresaId }) : undefined}
      />
      {dialogoPara ? (
        <Suspense fallback={null}>
          <DialogoDolarProveedor
            key={dialogoPara.proveedor.proveedorId}
            proveedor={dialogoPara.proveedor}
            tipos={tiposActivos}
            valorGeneral={valorGeneral}
            onCerrar={() => setDialogoPara(null)}
            onAplicado={alAplicar}
            onAsignar={proveedores.asignar}
            onPrevisualizar={proveedores.previsualizar}
          />
        </Suspense>
      ) : null}
      {revision ? (
        <Suspense fallback={null}>
          <DialogoGuardarCotizaciones
            cambios={revision.cambios}
            onCerrar={() => setRevision(null)}
            onPrevisualizar={tipos.previsualizarCambios}
            onGuardar={tipos.guardarCotizaciones}
            onGuardado={(guardados) => {
              setRevision(null)
              setEdicion({})
              setAviso(guardados === 1 ? 'Cotización guardada' : `${guardados} cotizaciones guardadas`)
              setVersionHistorial((n) => n + 1)
              // Los proveedores muestran el valor del tipo que usan.
              void proveedores.recargar()
            }}
          />
        </Suspense>
      ) : null}
      <HistorialCargasTipos tipos={tipos.tipos} empresaId={empresaId} variaPorEmpresa={variaPorEmpresa} habilitado={alcanceListo} version={versionHistorial} />
      <Snackbar open={aviso !== null} autoHideDuration={4000} onClose={() => setAviso(null)}>
        <Alert severity="success" onClose={() => setAviso(null)}>{aviso}</Alert>
      </Snackbar>
    </Stack>
  )
}
