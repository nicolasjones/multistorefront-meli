import { Fragment, lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link as RouterLink, useNavigate } from 'react-router'
import { Alert, Box, Button, Checkbox, Chip, LinearProgress, Snackbar, Stack, Tab, Tabs, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { useNivelSeccion } from '../../hooks/useNivelSeccion'
import { usePuedeAccion } from '../../hooks/usePuedeAccion'
import { usePuedeEscribir } from '../../hooks/usePuedeEscribir'
import { ExportarClientes } from '../../components/clientes/ExportarClientes'
import { ImportarClientes } from '../../components/clientes/ImportarClientes'
import { useBuscarClientes, type ClienteListado } from '../../hooks/useBuscarClientes'
import { useListadoAcumulado } from '../../hooks/useListadoAcumulado'
import { CargaInfinita } from '../../components/pagina/CargaInfinita'
import { useFiltroPorEmpresaActiva } from '../../hooks/useFiltroPorEmpresaActiva'
import { FiltroTienda } from '../../components/clientes/FiltroTienda'
import type { TipoCliente } from '../../lib/clientes'
import { rutaEtiquetas } from '../../lib/etiquetasCliente'
import { DialogoCorreoSeleccionados } from '../../components/clientes/DialogoCorreoSeleccionados'
import { DialogoMarcarAceptacion } from '../../components/clientes/DialogoMarcarAceptacion'
import { DialogoAsignarListaMasiva } from '../../components/clientes/DialogoAsignarListaMasiva'
import { textoResultadoMasivo } from '../../lib/listasPrecios'
import { textoAceptacionMarcada } from '../../lib/aceptacionCorreo'
import { estadoCuentaWebListado, TEXTOS_ESTADO_CUENTA_WEB } from '../../lib/cuentasCliente'
import { EtiquetaEstado } from '../../components/base/EtiquetaEstado'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../../components/estados/EstadosPagina'
import { EncabezadoPagina } from '../../components/pagina/EncabezadoPagina'
import { ContenedorSeccion } from '../../components/pagina/ContenedorSeccion'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../../components/pagina/ContenidoAdaptable'
import { BarraHerramientas } from '../../components/pagina/BarraHerramientas'
import { ContextoOrganizacionActiva } from '../../components/pagina/ContextoOrganizacionActiva'
import { SOLO_LECTORES } from '../../components/base/solo-lectores'

// El popup de alta/edición trae el formulario completo: se descarga solo al abrirlo.
const DialogoCliente = lazy(() => import('../../components/clientes/DialogoCliente').then((modulo) => ({ default: modulo.DialogoCliente })))

// El ranking se descarga solo al abrir su solapa: el peso inicial del listado no crece (FR-015).
const RankingClientes = lazy(() => import('../../components/clientes/RankingClientes').then((modulo) => ({ default: modulo.RankingClientes })))

// Igual que el ranking: la lista de inactivos (F-CLI-16) se descarga solo al abrir su solapa.
const ClientesInactivos = lazy(() => import('../../components/clientes/ClientesInactivos').then((modulo) => ({ default: modulo.ClientesInactivos })))

type Solapa = 'listado' | 'ranking' | 'inactivos'

const AVISO_SIN_SELECCION = 'Elegí al menos un cliente con las casillas'
const ESPERA_BUSQUEDA_MS = 300
const TAMANO_TANDA = 25
// Barra de progreso indeterminada: alto fino propio del componente, no un valor del sistema.
const ALTO_BARRA_CARGA = 2

const etiquetaTipo: Record<TipoCliente, string> = { minorista: 'Minorista', mayorista: 'Mayorista' }

// Un correo largo baja de renglón después de la arroba y de cada punto (antes de partir una palabra): así no se pasa de ancho.
const conCortesEnElCorreo = (correo: string) =>
  correo.split(/(?<=[@.])/).map((parte, indice) => <Fragment key={indice}>{indice > 0 ? <wbr /> : null}{parte}</Fragment>)

const columnas = (empresaId: string | null): ColumnaAdaptable<ClienteListado>[] => [
  {
    clave: 'cliente', encabezado: 'Cliente',
    render: (cliente) => (
      <Stack spacing={0}>
        <Typography component="span" sx={{ fontWeight: 600 }}>{cliente.nombre}</Typography>
        <Typography component="span" variant="xs">N.º {cliente.numero} · {cliente.documento ?? '—'}</Typography>
      </Stack>
    ),
  },
  { clave: 'tipo', encabezado: 'Tipo', render: (cliente) => <Chip size="small" label={etiquetaTipo[cliente.tipo]} /> },
  {
    clave: 'tiendas', encabezado: 'Tiendas',
    render: (cliente) => cliente.empresas.length === 0 ? (
      <Typography component="span" color="text.disabled">—</Typography>
    ) : (
      <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
        {cliente.empresas.map((empresa) => <Chip key={empresa.id} size="small" label={empresa.nombre} />)}
      </Stack>
    ),
  },
  {
    clave: 'contacto', encabezado: 'Contacto',
    render: (cliente) => (
      <Stack spacing={0}>
        <Typography component="span" sx={{ overflowWrap: 'anywhere' }}>{cliente.correo ? conCortesEnElCorreo(cliente.correo) : '—'}</Typography>
        <Typography component="span" variant="xs">
          {[cliente.telefono, cliente.celular].filter(Boolean).join(' · ') || '—'}
        </Typography>
      </Stack>
    ),
  },
  { clave: 'localidad', encabezado: 'Localidad', render: (cliente) => cliente.localidad ?? '—' },
  { clave: 'expreso', encabezado: 'Expreso preferido', render: (cliente) => cliente.expreso_preferido ?? '—' },
  {
    clave: 'cuenta', encabezado: 'Cuenta web',
    render: (cliente) => {
      const estado = estadoCuentaWebListado(cliente.cuentas_web ?? [], empresaId)
      return <EtiquetaEstado texto={TEXTOS_ESTADO_CUENTA_WEB[estado].etiqueta} variante={TEXTOS_ESTADO_CUENTA_WEB[estado].variante} />
    },
  },
]

// Quien tiene lectura ve el listado; quien tiene edición en Clientes
// (nivel_seccion) suma «Nuevo cliente». RLS aplica el mismo límite en la base
// aunque alguien llegue a /clientes/edit/:id directamente (FR-004). La
// búsqueda, los filtros y la paginación se resuelven en el servidor
// (`buscar_clientes`, FR-006); el buscador espera a que se deje de tipear.
export function ClienteList() {
  const { nivel } = useNivelSeccion('clientes')
  const navegar = useNavigate()
  const puedeEditar = nivel === 'edicion'
  // Misma regla que la función `ranking_clientes`: sección Clientes en lectura o edición (FR-009).
  const puedeVerRanking = nivel === 'lectura' || nivel === 'edicion'
  const [solapa, setSolapa] = useState<Solapa>('listado')
  const puedeExportar = usePuedeAccion('clientes', 'exportar').puede === true
  // Migrar es una herramienta de Administrador (FR-009), no de cualquiera con
  // edición en Clientes: el botón sigue a puede_escribir de la base.
  const puedeMigrar = usePuedeEscribir().puedeEscribir === true
  const [texto, setTexto] = useState('')
  const [textoAplicado, setTextoAplicado] = useState('')
  const [tipo, setTipo] = useState<TipoCliente | null>(null)
  const [archivados, setArchivados] = useState(false)
  const [conCuentaWeb, setConCuentaWeb] = useState(false)
  // Filtro de tienda (F-CLI-11, `{{tFilt}}`): comparte la empresa activa de la
  // barra superior y la sigue al cambiarla; el chip de la pantalla la sobreescribe
  // sin tocar la activa persistida (ver useFiltroPorEmpresaActiva).
  const { empresas, valor: empresaId, cambiar: elegirEmpresa, empresaActivaId, cargando: cargandoTiendas, hayError: errorTiendas } = useFiltroPorEmpresaActiva()
  const [pagina, setPagina] = useState(1)
  const [seleccion, setSeleccion] = useState<ReadonlySet<string>>(new Set())
  const [avisoSeleccion, setAvisoSeleccion] = useState(false)
  const [dialogoCorreo, setDialogoCorreo] = useState(false)
  const [dialogoAceptacion, setDialogoAceptacion] = useState(false)
  const [dialogoLista, setDialogoLista] = useState(false)
  // undefined = cerrado, null = cliente nuevo, id = editar ese cliente.
  const [clienteEnDialogo, setClienteEnDialogo] = useState<string | null | undefined>(undefined)
  const [avisoGuardado, setAvisoGuardado] = useState<string | null>(null)
  const [avisoCorreo, setAvisoCorreo] = useState<string | null>(null)
  const dialogoCorreoAbierto = useRef(false)
  dialogoCorreoAbierto.current = dialogoCorreo
  const dialogoAceptacionAbierto = useRef(false)
  dialogoAceptacionAbierto.current = dialogoAceptacion
  const dialogoListaAbierto = useRef(false)
  dialogoListaAbierto.current = dialogoLista

  useEffect(() => {
    const espera = setTimeout(() => {
      // Solo reinicia la página si el texto cambió: al montar o al tipear y
      // volver al mismo valor no se pisa la página que eligió la persona.
      if (texto !== textoAplicado) {
        setTextoAplicado(texto)
        setPagina(1)
      }
    }, ESPERA_BUSQUEDA_MS)
    return () => clearTimeout(espera)
  }, [texto, textoAplicado])

  const { clientes, total, isLoading, isFetching, isError, refetch } = useBuscarClientes({
    texto: textoAplicado, tipo, archivados, empresaId, conCuentaWeb, pagina, tamano: TAMANO_TANDA,
  })

  // Cambió la empresa (barra superior o chip): se reencuadra la paginación y se
  // descarta la selección de la empresa anterior (Principio VIII, FR-017).
  // Un diálogo de correo abierto se cierra con aviso: no guarda los marcados de la empresa anterior bajo la nueva.
  useEffect(() => {
    setPagina(1)
    setSeleccion(new Set())
    if (dialogoAceptacionAbierto.current) {
      setDialogoAceptacion(false)
      setAvisoCorreo('Cambiaste de empresa: se cerró «Marcar aceptación» y se descartó la selección.')
    }
    if (dialogoListaAbierto.current) {
      setDialogoLista(false)
      setAvisoCorreo('Cambiaste de empresa: se cerró «Asignar lista de precios» y se descartó la selección.')
    }
    if (dialogoCorreoAbierto.current) {
      setDialogoCorreo(false)
      setAvisoCorreo('Cambiaste de empresa: se cerró el envío de correo y se descartó la selección.')
    }
  }, [empresaId])

  // Carga infinita (Principio VI): cada tanda se suma a las anteriores; buscar, filtrar o cambiar de tienda vuelve a la primera.
  const listado = useListadoAcumulado({
    items: clientes, pagina, setPagina, total, cargando: isFetching,
    reinicio: { textoAplicado, tipo, archivados, empresaId, conCuentaWeb },
  })
  // Falló una tanda posterior: se conserva lo ya cargado y el error se muestra al pie.
  const falloTanda = isError && listado.filas.length > 0

  const hayFiltros = textoAplicado.trim() !== '' || tipo !== null || archivados || empresaId !== null || conCuentaWeb

  const cambiarTienda = (id: string | null) => {
    elegirEmpresa(id)
    setPagina(1)
  }

  // «Enviar correo a seleccionados (N)» (FR-005): abre el diálogo con los marcados. Quienes no son elegibles (sin
  // correo o sin aceptación) se excluyen igual que al armar el grupo (FR-004); sin selección avisa.
  const enviarCorreo = () => {
    if (seleccion.size === 0) {
      setAvisoSeleccion(true)
      return
    }
    setDialogoCorreo(true)
  }

  const correoEnviado = (marcados: number) => {
    setDialogoCorreo(false)
    setSeleccion(new Set())
    setAvisoCorreo(`Campaña creada: el correo se envía en lotes a los ${marcados} clientes marcados que lo aceptan.`)
  }

  const alternar = (id: string) => {
    setSeleccion((actual) => {
      const copia = new Set(actual)
      if (copia.has(id)) copia.delete(id)
      else copia.add(id)
      return copia
    })
  }

  return (
    <Box>
      <EncabezadoPagina titulo="Clientes" descripcion="Cada tipo define el precio que se aplica." accion={puedeEditar || puedeExportar || puedeMigrar ? (
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          {puedeMigrar ? <ImportarClientes /> : null}
          {puedeExportar ? <ExportarClientes filtros={{ texto: textoAplicado, tipo, archivados, empresaId, conCuentaWeb }} total={total} /> : null}
          {puedeEditar ? (
            <Button
              variant="outlined"
              disabled={seleccion.size === 0}
              onClick={() => navegar(rutaEtiquetas([...seleccion]), { state: { volverA: '/clientes' } })}
            >
              {seleccion.size > 0 ? `Imprimir etiquetas (${seleccion.size})` : 'Imprimir etiquetas'}
            </Button>
          ) : null}
          {puedeEditar ? <Button variant="contained" onClick={() => setClienteEnDialogo(null)}>Nuevo cliente</Button> : null}
        </Stack>
      ) : undefined} contexto={<ContextoOrganizacionActiva />} />
      <ContenedorSeccion>
        {cargandoTiendas || errorTiendas || empresas.length > 0 ? (
          <Box sx={{ mb: 2 }}>
            <FiltroTienda
              empresas={empresas}
              valor={empresaId}
              onCambiar={cambiarTienda}
              cargando={cargandoTiendas}
              hayError={errorTiendas}
            />
          </Box>
        ) : null}
        {puedeVerRanking ? (
          <Tabs value={solapa} onChange={(_, valor: Solapa) => setSolapa(valor)} aria-label="Vistas de clientes" variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile sx={{ mb: 2 }}>
            <Tab value="listado" label="Listado" id="solapa-clientes-listado" aria-controls="panel-clientes" />
            <Tab value="ranking" label="Ranking por facturación" id="solapa-clientes-ranking" aria-controls="panel-clientes" />
            <Tab value="inactivos" label="Clientes inactivos" id="solapa-clientes-inactivos" aria-controls="panel-clientes" />
          </Tabs>
        ) : null}
        {puedeVerRanking && solapa === 'ranking' ? (
          <Box role="tabpanel" id="panel-clientes" aria-labelledby="solapa-clientes-ranking">
            <Suspense fallback={<EstadoCargaPagina />}>
              <RankingClientes empresaId={empresaId} />
            </Suspense>
          </Box>
        ) : puedeVerRanking && solapa === 'inactivos' ? (
          <Box role="tabpanel" id="panel-clientes" aria-labelledby="solapa-clientes-inactivos">
            <Suspense fallback={<EstadoCargaPagina />}>
              <ClientesInactivos empresaId={empresaId} />
            </Suspense>
          </Box>
        ) : (
        <Stack spacing={2} role={puedeVerRanking ? 'tabpanel' : undefined} id="panel-clientes" aria-labelledby={puedeVerRanking ? 'solapa-clientes-listado' : undefined}>
          <BarraHerramientas
            contador={isLoading || isError ? undefined : `${total} ${total === 1 ? 'cliente' : 'clientes'}`}
          >
            <TextField
              type="search"
              label="Buscar clientes"
              placeholder="Nombre, DNI/CUIT, correo, teléfono, localidad o número"
              value={texto}
              onChange={(evento) => setTexto(evento.target.value)}
              size="small"
              sx={{ width: 320, maxWidth: '100%' }}
            />
            <ToggleButtonGroup
              exclusive
              size="small"
              aria-label="Filtrar por tipo de cliente"
              value={tipo ?? 'todos'}
              onChange={(_, valor: string | null) => {
                if (valor === null) return
                setTipo(valor === 'todos' ? null : (valor as TipoCliente))
                setPagina(1)
              }}
            >
              <ToggleButton value="todos">Todos</ToggleButton>
              <ToggleButton value="minorista">Minorista</ToggleButton>
              <ToggleButton value="mayorista">Mayorista</ToggleButton>
            </ToggleButtonGroup>
            <ToggleButton
              value="con-cuenta"
              selected={conCuentaWeb}
              onChange={() => {
                setConCuentaWeb((actual) => !actual)
                setPagina(1)
              }}
            >
              Con cuenta web
            </ToggleButton>
            <ToggleButtonGroup
              exclusive
              size="small"
              aria-label="Filtrar por estado"
              value={archivados ? 'archivados' : 'activos'}
              onChange={(_, valor: string | null) => {
                if (valor === null) return
                setArchivados(valor === 'archivados')
                setPagina(1)
              }}
            >
              <ToggleButton value="activos">Activos</ToggleButton>
              <ToggleButton value="archivados">Archivados</ToggleButton>
            </ToggleButtonGroup>
            {puedeEditar ? (
              <Button variant="outlined" size="small" onClick={enviarCorreo}>
                {seleccion.size > 0 ? `Enviar correo a seleccionados (${seleccion.size})` : 'Enviar correo a seleccionados'}
              </Button>
            ) : null}
            {puedeMigrar ? (
              <Button variant="outlined" size="small" disabled={seleccion.size === 0 && (archivados || total === 0)} onClick={() => setDialogoLista(true)}>
                {seleccion.size > 0 ? `Asignar lista de precios (${seleccion.size})` : 'Asignar lista de precios'}
              </Button>
            ) : null}
            {puedeMigrar ? (
              <Button variant="outlined" size="small" disabled={seleccion.size === 0} onClick={() => setDialogoAceptacion(true)}>
                {seleccion.size > 0 ? `Marcar aceptación (${seleccion.size})` : 'Marcar aceptación'}
              </Button>
            ) : null}
          </BarraHerramientas>

          <Box role="status" aria-live="polite" sx={SOLO_LECTORES}>
            {isLoading || isError ? '' : `${total} ${total === 1 ? 'resultado' : 'resultados'}`}
          </Box>
          {isFetching && !isLoading ? <LinearProgress aria-label="Actualizando clientes" sx={{ height: ALTO_BARRA_CARGA }} /> : null}

          <Box aria-busy={isFetching}>
            {isLoading ? (
              <EstadoCargaPagina />
            ) : isError && !falloTanda ? (
              <EstadoError descripcion="No pudimos cargar los clientes." reintentar={() => void refetch()} />
            ) : listado.filas.length === 0 ? (
              hayFiltros ? (
                <EstadoVacio titulo="No encontramos clientes con esos criterios." descripcion="Probá con otro texto o quitá algún filtro." />
              ) : (
                <EstadoVacio titulo="Todavía no hay clientes cargados." />
              )
            ) : (
              <>
                <ContenidoAdaptable
                  items={listado.filas}
                  columnas={columnas(empresaId)}
                  obtenerClave={(cliente) => cliente.id}
                  etiquetaTabla="Clientes"
                  acciones={(cliente) => (
                    <Stack direction="row" spacing={1} alignItems="center" justifyContent="flex-end" flexWrap="wrap" useFlexGap>
                      {puedeEditar ? (
                        <Checkbox
                          checked={seleccion.has(cliente.id)}
                          onChange={() => alternar(cliente.id)}
                          slotProps={{ input: { 'aria-label': `Seleccionar ${cliente.nombre}` } }}
                          size="small"
                        />
                      ) : null}
                      {cliente.archivado_en ? <Chip size="small" label="Archivado" /> : null}
                      <Button component={RouterLink} to={`/clientes/show/${cliente.id}`} aria-label={`Ver ${cliente.nombre}`} size="small" variant="outlined">Ver ficha</Button>
                      {puedeEditar ? <Button onClick={() => setClienteEnDialogo(cliente.id)} size="small">Editar</Button> : null}
                    </Stack>
                  )}
                />
                <CargaInfinita
                  hayMas={listado.hayMas}
                  cargando={listado.cargandoMas}
                  hayError={falloTanda}
                  onCargarMas={falloTanda ? () => void refetch() : listado.cargarMas}
                />
              </>
            )}
          </Box>
        </Stack>
        )}
      </ContenedorSeccion>
      <DialogoMarcarAceptacion
        open={dialogoAceptacion}
        clientes={[...seleccion]}
        onCerrar={() => setDialogoAceptacion(false)}
        onMarcado={(cambiados, acepta) => {
          setDialogoAceptacion(false)
          setAvisoCorreo(textoAceptacionMarcada(cambiados, seleccion.size, acepta))
          setSeleccion(new Set())
          void refetch()
        }}
      />
      {/* Se monta solo al abrir: no pide listas ni bandera mientras nadie asigna. */}
      {dialogoLista ? (
        <DialogoAsignarListaMasiva
          open={dialogoLista}
          seleccion={[...seleccion]}
          filtro={{ texto: textoAplicado, tipo, empresaId, conCuentaWeb }}
          totalFiltro={total}
          mostrandoArchivados={archivados}
          onCerrar={() => setDialogoLista(false)}
          onAsignado={(resultado, listaNombre) => {
            setDialogoLista(false)
            setAvisoCorreo(textoResultadoMasivo(resultado, listaNombre))
            setSeleccion(new Set())
            void refetch()
          }}
        />
      ) : null}
      <DialogoCorreoSeleccionados
        open={dialogoCorreo}
        clientes={[...seleccion]}
        empresaId={empresaActivaId}
        onCerrar={() => setDialogoCorreo(false)}
        onEnviado={correoEnviado}
      />
      {clienteEnDialogo !== undefined ? (
        <Suspense fallback={null}>
          <DialogoCliente
            clienteId={clienteEnDialogo}
            onCerrar={() => setClienteEnDialogo(undefined)}
            onGuardado={(mensaje) => {
              setClienteEnDialogo(undefined)
              setAvisoGuardado(mensaje)
              setPagina(1)
              void refetch()
            }}
          />
        </Suspense>
      ) : null}
      <Snackbar open={avisoGuardado !== null} autoHideDuration={6000} onClose={() => setAvisoGuardado(null)}>
        <Alert severity="success" onClose={() => setAvisoGuardado(null)}>{avisoGuardado}</Alert>
      </Snackbar>
      <Snackbar open={avisoCorreo !== null} autoHideDuration={6000} onClose={() => setAvisoCorreo(null)}>
        <Alert severity="info" onClose={() => setAvisoCorreo(null)}>{avisoCorreo}</Alert>
      </Snackbar>
      <Snackbar open={avisoSeleccion} autoHideDuration={4000} onClose={() => setAvisoSeleccion(false)}>
        <Alert severity="info" onClose={() => setAvisoSeleccion(false)}>{AVISO_SIN_SELECCION}</Alert>
      </Snackbar>
    </Box>
  )
}
