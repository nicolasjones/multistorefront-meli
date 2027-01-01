import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert, Box, Button, Card, CardContent, Snackbar, Stack, TextField, Typography,
} from '@mui/material'
import { useNivelSeccion } from '../../../hooks/useNivelSeccion'
import { useFiltroPorEmpresaActiva } from '../../../hooks/useFiltroPorEmpresaActiva'
import { useHistorialControl, useOpcionesFiltroControl, useProductividadControl, useRegistroControl } from '../../../hooks/useControlPublicaciones'
import { descargarArchivo, exportarPublicacionesControl, nombreArchivoControl, ErrorExportacionControl } from '../../../lib/exportarPublicacionesControl'
import {
  ESTADOS_CONTROL, FILTROS_CONTROL_VACIOS, PERIODOS_CONTROL, SECCION_MERCADO_LIBRE, textoFechaControl,
  type CuentaControl, type EstadoControl, type FiltrosControl, type FiltrosHistorial, type PeriodoControl, type PersonaControl, type PublicacionControl,
} from '../../../lib/controlPublicaciones'
import { FiltroEmpresa } from '../../../components/pagina/FiltroEmpresa'
import { CargaInfinita } from '../../../components/pagina/CargaInfinita'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../../../components/estados/EstadosPagina'
import { EncabezadoPagina } from '../../../components/pagina/EncabezadoPagina'
import { ContenedorSeccion } from '../../../components/pagina/ContenedorSeccion'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../../../components/pagina/ContenidoAdaptable'
import { BarraHerramientas } from '../../../components/pagina/BarraHerramientas'
import { ContextoOrganizacionActiva } from '../../../components/pagina/ContextoOrganizacionActiva'
import { GrupoPildoras } from '../../../components/pagina/GrupoPildoras'
import { PestanasPildoras } from '../../../components/pagina/PestanasPildoras'
import { EtiquetaEstado, type VarianteEtiqueta } from '../../../components/base/EtiquetaEstado'
import { tokens } from '../../../tema/tokens'
import { MiniaturaProducto } from '../../../components/base/MiniaturaProducto'
import { useImagenesProductos } from '../../../hooks/useImagenesProductos'
import { TablaHistorial } from './TablaHistorial'
import { TablaProductividad } from './TablaProductividad'

const DialogoPublicacion = lazy(() => import('./DialogoPublicacion').then((m) => ({ default: m.DialogoPublicacion })))
const DialogoImportacion = lazy(() => import('./DialogoImportacion').then((m) => ({ default: m.DialogoImportacion })))

// Diálogo abierto con la empresa activa de la barra superior con la que se abrió (`base`): si la activa cambia, ya no vale y se
// cierra con aviso, sin guardar nada (Principio VIII).
type Abierto = { publicacion: PublicacionControl | null; base: string | null }

type Pestana = 'registro' | 'historial' | 'productividad'

// Colores de los chips de estado del prototipo (`.chip.w/.i/.ok/.p`).
const TONO_ESTADO: Record<EstadoControl, VarianteEtiqueta> = { Revisar: 'aviso', Analizar: 'info', Publicar: 'exito', Sumar: 'primario' }

const DURACION_AVISO_CAMBIO_MS = 8000
const ESPERA_BUSQUEDA_MS = 300

// «Control de publicaciones» de Mercado Libre (F-MLP-08; prototipo MLControlPublicaciones). Registro manual de las publicaciones
// subidas o vinculadas: lista con carga infinita, filtros, alta y edición. Ver = `lectura` en `mercado_libre`; registrar y editar =
// `edicion` (la base valida igual). «Suma stock» es solo una marca: esta pantalla no toca el stock.
export function ControlPublicaciones() {
  const { nivel } = useNivelSeccion(SECCION_MERCADO_LIBRE)
  if (nivel === 'lectura' || nivel === 'edicion') return <Registro puedeEditar={nivel === 'edicion'} />
  // Sin permiso (o mientras se confirma) no se monta nada que consulte datos.
  return (
    <Box>
      <EncabezadoPagina titulo="Control de publicaciones" contexto={<ContextoOrganizacionActiva />} />
      <ContenedorSeccion>
        {nivel === null ? <EstadoCargaPagina /> : <EstadoError titulo="Sin permiso" descripcion="Tu rol no puede ver el control de publicaciones." />}
      </ContenedorSeccion>
    </Box>
  )
}

function Registro({ puedeEditar }: { puedeEditar: boolean }) {
  const { empresas, valor: empresaId, cambiar: elegirEmpresa, empresaActivaId, cargando: cargandoTiendas, hayError: errorTiendas } = useFiltroPorEmpresaActiva()
  const [filtros, setFiltros] = useState<Omit<FiltrosControl, 'empresaId' | 'texto' | 'personaId'>>({
     cuentaId: null, estado: null, periodo: FILTROS_CONTROL_VACIOS.periodo, desde: null, hasta: null,
  })
  // La persona se guarda con su nombre: el filtro se mantiene entre pestañas aunque las opciones de cada una no la incluyan.
  const [persona, setPersona] = useState<PersonaControl | null>(null)
  const [textoBusqueda, setTextoBusqueda] = useState('')
  const [texto, setTexto] = useState('')
  const [abierto, setAbierto] = useState<Abierto | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [avisoCodigo, setAvisoCodigo] = useState<string | null>(null)
  const [recargaOpciones, setRecargaOpciones] = useState(0)
  const [pestana, setPestana] = useState<Pestana>('registro')
  // Importar Excel: igual que el diálogo de alta, con la empresa activa con la que se abrió.
  const [importacion, setImportacion] = useState<{ base: string | null } | null>(null)
  const [exportando, setExportando] = useState(false)
  const [errorExportacion, setErrorExportacion] = useState<string | null>(null)
  const cancelarExportacion = useRef<AbortController | null>(null)

  useEffect(() => {
    const temporizador = setTimeout(() => setTexto(textoBusqueda), ESPERA_BUSQUEDA_MS)
    return () => clearTimeout(temporizador)
  }, [textoBusqueda])

  // Persona y Cuenta son de la empresa elegida: al cambiarla se descartan (se ajusta durante el render, sin efecto).
  const [empresaPrevia, setEmpresaPrevia] = useState(empresaId)
  if (empresaPrevia !== empresaId) {
    setEmpresaPrevia(empresaId)
    setPersona(null)
    setAvisoCodigo(null)
    setFiltros((f) => ({ ...f, cuentaId: null }))
  }

  // Al cambiar la empresa activa de la barra superior el diálogo abierto se DESCARTA (no solo se oculta) y se avisa.
  const [activaPrevia, setActivaPrevia] = useState(empresaActivaId)
  const [cerradoPorCambio, setCerradoPorCambio] = useState(false)
  if (activaPrevia !== empresaActivaId) {
    setActivaPrevia(empresaActivaId)
    setAbierto(null)
    setAvisoCodigo(null)
    setImportacion(null)
    setCerradoPorCambio(abierto !== null || importacion !== null)
  }
  useEffect(() => {
    if (!cerradoPorCambio) return undefined
    const temporizador = setTimeout(() => setCerradoPorCambio(false), DURACION_AVISO_CAMBIO_MS)
    return () => clearTimeout(temporizador)
  }, [cerradoPorCambio])
  const vigente = abierto && abierto.base === empresaActivaId ? abierto : null
  // Cambiar la empresa activa (o salir de la pantalla) corta una exportación en curso.
  useEffect(() => {
    const controlador = cancelarExportacion
    return () => { controlador.current?.abort(); controlador.current = null; setExportando(false) }
  }, [empresaActivaId])
  const importacionVigente = importacion && importacion.base === empresaActivaId ? importacion : null
  const abrir = (publicacion: PublicacionControl | null) => { setAviso(null); setAvisoCodigo(null); setCerradoPorCambio(false); setAbierto({ publicacion, base: empresaActivaId }) }

  // «Exportar» baja las publicaciones del Registro con los filtros que se ven (todas las filas del filtro, no lo cargado). En
  // Historial y Productividad no hay Estado ni búsqueda a la vista, así que no se aplican.
  const exportar = async () => {
    if (exportando) return
    const controlador = new AbortController()
    cancelarExportacion.current = controlador
    setExportando(true)
    setErrorExportacion(null)
    try {
      let filasExportadas = 0
      const archivo = await exportarPublicacionesControl(
        pestana === 'registro' ? consulta : { ...consultaHistorial, estado: null, texto: '' },
        { signal: controlador.signal, alProgresar: (n) => { filasExportadas = n } },
      )
      // Si cambió la empresa activa mientras se bajaba, el archivo es de la anterior: no se descarga (Principio VIII).
      if (controlador.signal.aborted) return
      if (filasExportadas === 0) {
        setErrorExportacion('No se descargó nada: el Registro no tiene publicaciones con esos filtros.')
        return
      }
      descargarArchivo(archivo, nombreArchivoControl())
      setAviso('Exportación lista: se descargó el archivo.')
    } catch (e) {
      if (controlador.signal.aborted) return
      setErrorExportacion(e instanceof ErrorExportacionControl ? e.message : 'No pudimos exportar las publicaciones. Intentá de nuevo.')
    } finally {
      if (cancelarExportacion.current === controlador) { cancelarExportacion.current = null; setExportando(false) }
    }
  }

  const personaId = persona?.id ?? null
  const consulta: FiltrosControl = { ...filtros, personaId, empresaId, texto }
  const { filas, total, hayMas, cargando, cargandoMas, hayError, errorTanda, recargar, cargarMas } = useRegistroControl(consulta, pestana === 'registro')
  // El Historial comparte empresa, persona, cuenta, período y Desde–hasta con el Registro; no usa estado ni búsqueda.
  const consultaHistorial: FiltrosHistorial = {
    empresaId, personaId, cuentaId: filtros.cuentaId, periodo: filtros.periodo, desde: filtros.desde, hasta: filtros.hasta,
  }
  const historial = useHistorialControl(consultaHistorial, pestana === 'historial')
  // La Productividad usa los mismos filtros que el Historial (sin estado ni búsqueda).
  const productividad = useProductividadControl(consultaHistorial, pestana === 'productividad')
  // Solo se recarga la pestaña que se ve: la otra consulta de nuevo al reactivarse (la pestaña oculta no consulta nada).
  const recargarActiva = () => {
    if (pestana === 'registro') void recargar()
    else if (pestana === 'historial') void historial.recargar()
    else void productividad.recargar()
  }
  const { personas, cuentas } = useOpcionesFiltroControl(empresaId, recargaOpciones, pestana === 'historial')
  const imagenes = useImagenesProductos(filas.map((f) => f.productoId))
  const verEmpresa = empresaId === null && empresas.length > 1

  const columnas = useMemo<ColumnaAdaptable<PublicacionControl>[]>(() => {
    const base: ColumnaAdaptable<PublicacionControl>[] = [
      { clave: 'fecha', encabezado: 'Fecha', render: (p) => <Typography component="span" variant="b" color="text.secondary">{textoFechaControl(p.fecha)}</Typography> },
      {
        clave: 'producto',
        encabezado: 'Producto',
        render: (p) => (
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <MiniaturaProducto alt={p.productoNombre} src={imagenes.get(p.productoId)} />
            <Box sx={{ minWidth: 0 }}>
              <Typography component="span" variant="b" sx={{ fontWeight: tokens.tipografia.pesoEnfasis }}>{p.productoNombre}</Typography>
              {p.productoSku ? <Typography component="span" variant="xs" color="text.secondary" sx={{ display: 'block' }}>{p.productoSku}</Typography> : null}
              {/* La referencia es texto, nunca un enlace: no se sigue lo que alguien pegó (RF-MLP-20). */}
              {p.referencia ? <Typography component="span" variant="xs" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>{p.referencia}</Typography> : null}
            </Box>
          </Stack>
        ),
      },
      { clave: 'codigo_web', encabezado: 'Código web', render: (p) => p.productoCodigoWeb ?? '—' },
      { clave: 'accion', encabezado: 'Acción', render: (p) => p.accion },
      { clave: 'cuenta', encabezado: 'Cuenta', render: (p) => <EtiquetaEstado variante="contorno" texto={p.cuentaNombre} /> },
      { clave: 'cantidad', encabezado: 'Cant.', align: 'right', render: (p) => p.cantidad },
      { clave: 'suma', encabezado: 'Suma stock', render: (p) => (p.sumaStock ? 'Sí' : 'No') },
      { clave: 'estado', encabezado: 'Estado', render: (p) => <EtiquetaEstado variante={TONO_ESTADO[p.estado]} texto={p.estado} /> },
      { clave: 'cargo', encabezado: 'Cargó', render: (p) => p.cargadoPorNombre },
    ]
    if (verEmpresa) base.splice(1, 0, { clave: 'empresa', encabezado: 'Empresa', render: (p) => p.empresaNombre })
    return base
  }, [imagenes, verEmpresa])

  const cambiar = (parcial: Partial<typeof filtros>) => setFiltros((f) => ({ ...f, ...parcial }))
  const conFechas = filtros.desde !== null || filtros.hasta !== null
  const sinResultados = !cargando && !hayError && filas.length === 0
  const hayFiltros = texto !== '' || personaId !== null || filtros.cuentaId !== null || filtros.estado !== null || conFechas
    || filtros.periodo !== FILTROS_CONTROL_VACIOS.periodo
  const hayFiltrosHistorial = personaId !== null || filtros.cuentaId !== null || conFechas || filtros.periodo !== FILTROS_CONTROL_VACIOS.periodo
  const totalVisible = pestana === 'registro' ? total : pestana === 'historial' ? historial.total : productividad.total
  const conteoEtiqueta = (n: number) => {
    if (pestana === 'registro') return n === 1 ? 'publicación' : 'publicaciones'
    if (pestana === 'historial') return n === 1 ? 'movimiento' : 'movimientos'
    return n === 1 ? 'persona' : 'personas'
  }

  // La persona elegida sigue a la vista aunque esta pestaña todavía no la ofrezca.
  const opcionesPersona = persona && !personas.some((p) => p.id === persona.id) ? [...personas, persona] : personas
  const nombreDeCuenta = (c: CuentaControl) => (verEmpresa ? `${c.nombre} · ${empresas.find((e) => e.id === c.empresaId)?.nombre ?? ''}` : c.nombre)

  return (
    <Box>
      <EncabezadoPagina
        titulo="Control de publicaciones"
        descripcion="Quién subió o vinculó cada publicación. Carga manual."
        contexto={<ContextoOrganizacionActiva />}
        accion={
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
            {puedeEditar ? <Button variant="outlined" onClick={() => { setAviso(null); setAvisoCodigo(null); setCerradoPorCambio(false); setImportacion({ base: empresaActivaId }) }}>Importar Excel</Button> : null}
            <Button variant="outlined" onClick={() => void exportar()} disabled={exportando}>{exportando ? 'Exportando…' : 'Exportar'}</Button>
            {puedeEditar ? <Button variant="contained" onClick={() => abrir(null)}>+ Registrar publicación</Button> : null}
          </Stack>
        }
      />
      <Stack spacing={1.75}>
        {errorExportacion ? <Alert severity="error" role="alert" onClose={() => setErrorExportacion(null)}>{errorExportacion}</Alert> : null}
        {avisoCodigo ? <Alert severity="warning" role="alert" onClose={() => setAvisoCodigo(null)}>{avisoCodigo}</Alert> : null}
        {cerradoPorCambio ? <Alert severity="info" onClose={() => setCerradoPorCambio(false)}>Cambiaste de empresa: cerramos el diálogo sin guardar nada.</Alert> : null}
        <FiltroEmpresa
          empresas={empresas}
          valor={empresaId}
          onCambiar={elegirEmpresa}
          cargando={cargandoTiendas}
          hayError={errorTiendas}
          textoAyuda="Por defecto se ve la tienda activa de la barra superior; elegí «Todas las tiendas» para sumarlas."
        />
        <PestanasPildoras
          etiqueta="Secciones del control de publicaciones"
          valor={pestana}
          onCambiar={setPestana}
          idPanel="panel-control"
          pestanas={[{ valor: 'registro', etiqueta: 'Registro' }, { valor: 'historial', etiqueta: 'Historial' }, { valor: 'productividad', etiqueta: 'Productividad' }]}
        />
        <Card variant="outlined">
          <CardContent>
            <Stack direction="row" spacing={3} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
              <GrupoPildoras
                etiqueta="Persona"
                valor={persona?.id ?? ''}
                onCambiar={(id) => setPersona(opcionesPersona.find((p) => p.id === id) ?? null)}
                opciones={[{ valor: '', etiqueta: 'Todos' }, ...opcionesPersona.map((p) => ({ valor: p.id, etiqueta: p.nombre }))]}
              />
              <GrupoPildoras
                etiqueta="Cuenta"
                valor={filtros.cuentaId ?? ''}
                onCambiar={(id) => cambiar({ cuentaId: id || null })}
                opciones={[{ valor: '', etiqueta: 'Todas' }, ...cuentas.map((c) => ({ valor: c.id, etiqueta: nombreDeCuenta(c) }))]}
              />
              {/* Con Desde–hasta se marca «Todo», como el prototipo: el período rápido no acota; tocarlo limpia las fechas. */}
              <GrupoPildoras<PeriodoControl>
                etiqueta="Período"
                valor={conFechas ? 'todo' : filtros.periodo}
                onCambiar={(periodo) => cambiar({ periodo, desde: null, hasta: null })}
                opciones={PERIODOS_CONTROL}
              />
              <Box>
                <Typography variant="s" component="p" sx={{ fontWeight: tokens.tipografia.pesoEnfasis, mb: 0.75 }}>Desde – hasta</Typography>
                {/* Elegir Desde–hasta limpia el período rápido (RF-MLP-11). */}
                <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: 'wrap' }}>
                  <TextField size="small" type="date" value={filtros.desde ?? ''} onChange={(e) => cambiar({ desde: e.target.value || null, periodo: null })} slotProps={{ htmlInput: { 'aria-label': 'Desde' } }} />
                  <TextField size="small" type="date" value={filtros.hasta ?? ''} onChange={(e) => cambiar({ hasta: e.target.value || null, periodo: null })} slotProps={{ htmlInput: { 'aria-label': 'Hasta' } }} />
                </Stack>
              </Box>
              {pestana === 'registro' ? (
                <GrupoPildoras<EstadoControl | ''>
                  etiqueta="Estado"
                  valor={filtros.estado ?? ''}
                  onCambiar={(estado) => cambiar({ estado: estado || null })}
                  opciones={[{ valor: '', etiqueta: 'Todos' }, ...ESTADOS_CONTROL.map((e) => ({ valor: e, etiqueta: e }))]}
                />
              ) : null}
            </Stack>
          </CardContent>
        </Card>
        <Card variant="outlined" id="panel-control" role="tabpanel" aria-labelledby={`pestana-${pestana}`} aria-busy={pestana === 'registro' ? cargando : pestana === 'historial' ? historial.cargando : productividad.cargando}>
          <CardContent>
            <BarraHerramientas contador={totalVisible === null ? undefined : `${totalVisible} ${conteoEtiqueta(totalVisible)}`}>
              {pestana === 'registro' ? (
                <TextField
                  size="small"
                  placeholder="Buscar producto, código web o publicación"
                  value={textoBusqueda}
                  onChange={(evento) => setTextoBusqueda(evento.target.value)}
                  slotProps={{ htmlInput: { maxLength: 100, 'aria-label': 'Buscar' } }}
                  sx={{ width: { xs: '100%', sm: 340 } }}
                />
              ) : null}
            </BarraHerramientas>
            {pestana === 'productividad' ? (
              <TablaProductividad filas={productividad.filas} cargando={productividad.cargando} hayError={productividad.hayError} recargar={() => void productividad.recargar()} />
            ) : pestana === 'historial' ? (
              <TablaHistorial
                filas={historial.filas}
                hayMas={historial.hayMas}
                cargando={historial.cargando}
                cargandoMas={historial.cargandoMas}
                hayError={historial.hayError}
                errorTanda={historial.errorTanda}
                hayFiltros={hayFiltrosHistorial}
                verEmpresa={verEmpresa}
                recargar={() => void historial.recargar()}
                cargarMas={() => void historial.cargarMas()}
              />
            ) : cargando && filas.length === 0 && !hayError ? (
              <EstadoCargaPagina />
            ) : hayError ? (
              <EstadoError descripcion="No pudimos cargar las publicaciones." reintentar={() => void recargar()} />
            ) : sinResultados ? (
              <EstadoVacio titulo={hayFiltros ? 'No hay publicaciones con esos filtros' : 'Todavía no registraste ninguna publicación'} />
            ) : (
              <>
                <ContenidoAdaptable
                  items={filas}
                  columnas={columnas}
                  obtenerClave={(p) => p.id}
                  etiquetaTabla="Publicaciones registradas"
                  accionesSinTitulo
                  compacta={verEmpresa}
                  acciones={puedeEditar ? (p) => <Button variant="outlined" size="small" onClick={() => abrir(p)} aria-label={`Editar la publicación de ${p.productoNombre}`}>Editar</Button> : undefined}
                />
                <CargaInfinita
                  hayMas={hayMas}
                  cargando={cargandoMas}
                  hayError={errorTanda}
                  onCargarMas={() => void cargarMas()}
                  sustantivo="publicaciones"
                  cargados={filas.length}
                />
              </>
            )}
          </CardContent>
        </Card>
      </Stack>

      <Suspense fallback={null}>
        {vigente ? (
          <DialogoPublicacion
            publicacion={vigente.publicacion}
            empresas={empresas}
            empresaInicialId={empresaId ?? empresaActivaId}
            onCerrar={() => setAbierto(null)}
            onConflicto={recargarActiva}
            onGuardado={(alta, huboCambios, fallaCodigo) => {
              setAbierto(null)
              setAvisoCodigo(fallaCodigo ?? null)
              setAviso(alta ? 'Publicación registrada.' : huboCambios ? 'Publicación actualizada.' : fallaCodigo ? null : 'No había cambios que guardar.')
              setRecargaOpciones((n) => n + 1)
              recargarActiva()
            }}
          />
        ) : null}
      </Suspense>

      <Suspense fallback={null}>
        {importacionVigente ? (
          <DialogoImportacion
            empresas={empresas}
            // Con «Todas las tiendas» no hay tienda preelegida: el Excel no trae columna Empresa y hay que elegir una.
            empresaInicialId={empresaId}
            onCerrar={() => setImportacion(null)}
            onImportado={(resumen) => {
              setAviso(`Importación terminada: ${resumen.cargadas} cargadas.`)
              setRecargaOpciones((n) => n + 1)
              recargarActiva()
            }}
          />
        ) : null}
      </Suspense>

      <Snackbar open={aviso !== null} autoHideDuration={5000} onClose={() => setAviso(null)}>
        <Alert severity="success" onClose={() => setAviso(null)}>{aviso}</Alert>
      </Snackbar>
    </Box>
  )
}
