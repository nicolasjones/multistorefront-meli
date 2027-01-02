import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import {
  Alert, Box, Button, MenuItem, Snackbar, Stack, TextField, Typography,
} from '@mui/material'
import { EncabezadoPagina } from '../../components/pagina/EncabezadoPagina'
import { ContenedorSeccion } from '../../components/pagina/ContenedorSeccion'
import { ContextoOrganizacionActiva } from '../../components/pagina/ContextoOrganizacionActiva'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../../components/pagina/ContenidoAdaptable'
import { FiltroEmpresa } from '../../components/pagina/FiltroEmpresa'
import { CargaInfinita } from '../../components/pagina/CargaInfinita'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../../components/estados/EstadosPagina'
import { EtiquetaEstado } from '../../components/base/EtiquetaEstado'
import { OrdenCompraFormDialog } from '../../components/stock/OrdenCompraFormDialog'
import { OrdenCompraDetalleDialog } from '../../components/stock/OrdenCompraDetalleDialog'
import { AnularOrdenCompraDialog, type OrdenAAnular } from '../../components/stock/AnularOrdenCompraDialog'
import { useFiltroPorEmpresaActiva } from '../../hooks/useFiltroPorEmpresaActiva'
import { useListadoAcumulado } from '../../hooks/useListadoAcumulado'
import { useNivelSeccion } from '../../hooks/useNivelSeccion'
import { TAMANO_PAGINA_ORDENES, useOrdenesCompra, type OrdenFila } from '../../hooks/useOrdenesCompra'
import { ESTADOS_ORDEN, type EstadoOrdenCompra } from '../../lib/ordenesCompra'
import { PestanasStock } from './PestanasStock'

const formatearFecha = (fecha: string | null) => (fecha ? fecha.split('-').reverse().join('/') : '—')

// Mientras el listado no llegó se pasa siempre el mismo arreglo vacío (el acumulado compara por identidad).
const SIN_FILAS: OrdenFila[] = []

type Aviso = { texto: string; severidad: 'success' | 'info' | 'warning' | 'error' }

// F-PRV-09 / F-PRV-10: «Órdenes de compra» dentro de Stock. El listado sale de la base (RLS del llamador) por
// tandas con carga infinita; el alta es rápida (proveedor opcional, buscador de productos y «Sumar los que están
// por faltar»). El detalle y las transiciones (recibir/anular, definir el proveedor) viven en diálogos.
export function OrdenesCompra() {
  const { empresas, valor: empresaId, cambiar: elegirEmpresa, cargando: cargandoTiendas, hayError: errorTiendas } = useFiltroPorEmpresaActiva()
  const { nivel } = useNivelSeccion('stock')
  const puedeEditar = nivel === 'edicion'
  const [estado, setEstado] = useState<EstadoOrdenCompra | ''>('')
  const [pagina, setPagina] = useState(1)
  const [dialogoAlta, setDialogoAlta] = useState(false)
  // «Orden N» del historial de ingresos abre su detalle (`?orden=<id>`).
  const [parametros] = useSearchParams()
  const [ordenAbierta, setOrdenAbierta] = useState<string | null>(() => {
    const id = parametros.get('orden')
    return id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null
  })
  const [ordenAAnular, setOrdenAAnular] = useState<OrdenAAnular | null>(null)
  const [aviso, setAviso] = useState<Aviso | null>(null)

  const { filas, total, hayError, cargando, recargar } = useOrdenesCompra({
    estado: estado === '' ? null : estado,
    empresaId,
    pagina,
    tamano: TAMANO_PAGINA_ORDENES,
  })

  // Cambiar el filtro (empresa o estado) reinicia la lista desde la primera tanda; las tandas siguientes se suman a lo ya mostrado.
  const listado = useListadoAcumulado({
    items: filas ?? SIN_FILAS,
    pagina,
    setPagina,
    total,
    cargando,
    reinicio: { estado, empresaId },
    clave: (fila) => fila.orden_id,
  })
  const falloTanda = hayError && pagina > 1

  // Tras crear, recibir, anular o definir el proveedor cambian filas de tandas anteriores: se recarga desde la primera.
  const recargarDesdeElPrincipio = () => {
    if (pagina === 1) void recargar()
    else setPagina(1)
  }

  // Cambió la empresa (barra superior o filtro): la pantalla se reencuadra (FR-008). Se ajusta
  // en el MISMO render —no en un efecto— para que no se dibuje ni un cuadro con los datos de la
  // empresa anterior ni el diálogo abierto sobre la nueva, y para que la consulta de la nueva
  // empresa salga una sola vez, ya en la página 1.
  const [empresaVista, setEmpresaVista] = useState(empresaId)
  if (empresaId !== empresaVista) {
    setEmpresaVista(empresaId)
    setPagina(1)
    if (dialogoAlta) {
      setDialogoAlta(false)
      setAviso({ texto: 'Cambiaste de empresa: se cerró el alta de la orden.', severidad: 'info' })
    }
    if (ordenAAnular) {
      setOrdenAAnular(null)
      setAviso({ texto: 'Cambiaste de empresa: se cerró la anulación de la orden.', severidad: 'info' })
    }
    if (ordenAbierta) {
      setOrdenAbierta(null)
      // Con la anulación abierta (siempre sobre el detalle) el aviso ya es el de la anulación.
      if (!ordenAAnular) setAviso({ texto: 'Cambiaste de empresa: se cerró el detalle de la orden.', severidad: 'info' })
    }
  }

  const columnas: ColumnaAdaptable<OrdenFila>[] = useMemo(() => [
    { clave: 'numero', encabezado: 'N.º', render: (fila) => <Typography variant="b">{fila.numero}</Typography> },
    { clave: 'fecha', encabezado: 'Fecha', render: (fila) => <Typography variant="b">{formatearFecha(fila.fecha)}</Typography> },
    {
      clave: 'proveedor',
      encabezado: 'Proveedor',
      render: (fila) => (fila.proveedor
        ? <Typography variant="b">{fila.proveedor}</Typography>
        : <Typography variant="b" color="text.secondary">Sin definir</Typography>),
    },
    { clave: 'pedido_por', encabezado: 'Pedido por', render: (fila) => <Typography variant="b">{fila.pedido_por_nombre ?? '—'}</Typography> },
    { clave: 'empresa', encabezado: 'Tienda', render: (fila) => <Typography variant="b">{fila.empresa}</Typography> },
    {
      clave: 'estado',
      encabezado: 'Estado',
      render: (fila) => {
        const etiqueta = ESTADOS_ORDEN.find((opcion) => opcion.valor === fila.estado)
        return <EtiquetaEstado texto={etiqueta?.etiqueta ?? fila.estado} variante={etiqueta?.variante ?? 'neutral'} />
      },
    },
    { clave: 'unidades', encabezado: 'Unidades', align: 'right', render: (fila) => <Typography variant="b">{fila.unidades}</Typography> },
  ], [])

  const acciones = (fila: OrdenFila) => (
    <Button size="small" onClick={() => setOrdenAbierta(fila.orden_id)}>Ver</Button>
  )

  return (
    <Box>
      <EncabezadoPagina titulo="Stock" contexto={<ContextoOrganizacionActiva />} />
      <ContenedorSeccion>
        <PestanasStock activa="ordenes-compra" />
        <Stack spacing={1.5}>
          <Stack direction="row" justifyContent="space-between" alignItems="baseline" useFlexGap flexWrap="wrap">
            <Typography variant="h3" component="h2">Órdenes de compra</Typography>
            {puedeEditar ? (
              <Button variant="contained" onClick={() => setDialogoAlta(true)}>Nueva orden de compra</Button>
            ) : (
              <Typography variant="xs">Tu rol puede ver las órdenes, pero no crear ni cambiar su estado.</Typography>
            )}
          </Stack>

          <FiltroEmpresa
            empresas={empresas}
            valor={empresaId}
            onCambiar={(nuevo) => { elegirEmpresa(nuevo); setPagina(1) }}
            cargando={cargandoTiendas}
            hayError={errorTiendas}
          />

          <TextField
            select
            size="small"
            label="Estado"
            value={estado}
            onChange={(evento) => { setEstado(evento.target.value as EstadoOrdenCompra | ''); setPagina(1) }}
            sx={{ width: 180 }}
          >
            <MenuItem value="">Todos</MenuItem>
            {ESTADOS_ORDEN.map((opcion) => (
              <MenuItem key={opcion.valor} value={opcion.valor}>{opcion.etiqueta}</MenuItem>
            ))}
          </TextField>

          {hayError && !falloTanda ? (
            <EstadoError descripcion="No pudimos cargar las órdenes de compra." reintentar={() => void recargar()} />
          ) : filas === null ? (
            <EstadoCargaPagina />
          ) : listado.filas.length === 0 && total === 0 && !falloTanda ? (
            <EstadoVacio
              titulo={estado === '' ? 'Todavía no hay órdenes de compra.' : 'No hay órdenes con ese estado.'}
              descripcion={estado === '' ? 'Cuando le pidas mercadería a un proveedor, la vas a ver acá.' : 'Probá con otro estado.'}
            />
          ) : (
            <Box aria-busy={cargando} sx={{ opacity: cargando && pagina === 1 ? 0.5 : 1, transition: 'opacity 150ms' }}>
              <ContenidoAdaptable
                items={listado.filas}
                columnas={columnas}
                obtenerClave={(fila) => fila.orden_id}
                acciones={acciones}
                etiquetaTabla="Órdenes de compra a proveedores"
              />
              <CargaInfinita
                hayMas={listado.hayMas}
                cargando={listado.cargandoMas}
                hayError={falloTanda}
                onCargarMas={falloTanda ? () => void recargar() : listado.cargarMas}
                sustantivo="órdenes"
                cargados={listado.filas.length}
              />
              <Typography variant="xs" component="p">
                {`Mostrando ${listado.filas.length} de ${total} ${total === 1 ? 'orden' : 'órdenes'}.`}
              </Typography>
            </Box>
          )}
        </Stack>

        <OrdenCompraFormDialog
          abierto={dialogoAlta}
          onCerrar={() => setDialogoAlta(false)}
          onCambioEmpresa={() => {
            setDialogoAlta(false)
            setAviso({ texto: 'Cambiaste de empresa: se cerró el alta de la orden.', severidad: 'info' })
          }}
          onCreada={(_ordenId, pedidoPor) => {
            setDialogoAlta(false)
            setAviso({ texto: pedidoPor ? `Orden creada · pedida por ${pedidoPor}` : 'Orden creada', severidad: 'success' })
            recargarDesdeElPrincipio()
          }}
        />

        <OrdenCompraDetalleDialog
          abierto={ordenAbierta !== null}
          ordenId={ordenAbierta}
          puedeEditar={puedeEditar}
          onCerrar={() => setOrdenAbierta(null)}
          onCambiada={() => {
            setAviso({ texto: 'Orden marcada como recibida', severidad: 'success' })
            recargarDesdeElPrincipio()
          }}
          onProveedorDefinido={() => {
            setAviso({ texto: 'Proveedor definido', severidad: 'success' })
            recargarDesdeElPrincipio()
          }}
          onAnular={(ordenId) => {
            const fila = listado.filas.find((otra) => otra.orden_id === ordenId)
            setOrdenAAnular({ orden_id: ordenId, proveedor: fila?.proveedor ?? 'Sin definir', fecha: fila?.fecha ?? '' })
          }}
        />

        <AnularOrdenCompraDialog
          abierto={ordenAAnular !== null}
          orden={ordenAAnular}
          onCerrar={() => setOrdenAAnular(null)}
          onAnulada={() => {
            setOrdenAAnular(null)
            setOrdenAbierta(null)
            setAviso({ texto: 'Orden anulada', severidad: 'success' })
            recargarDesdeElPrincipio()
          }}
        />

        <Snackbar open={aviso !== null} autoHideDuration={4000} onClose={() => setAviso(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
          <Alert severity={aviso?.severidad ?? 'info'} onClose={() => setAviso(null)} variant="filled">{aviso?.texto}</Alert>
        </Snackbar>
      </ContenedorSeccion>
    </Box>
  )
}
