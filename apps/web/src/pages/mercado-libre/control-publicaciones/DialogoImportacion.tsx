import { useEffect, useRef, useState } from 'react'
import {
  Alert, Button, Dialog, DialogActions, DialogContent, LinearProgress, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography,
} from '@mui/material'
import { SelectorEmpresas } from '../../../components/base/SelectorEmpresas'
import { TituloDialogo } from '../../../components/base/TituloDialogo'
import {
  ErrorImportacionControl, MAXIMO_FILAS_IMPORTACION, descargarPlantillaControl, importarPublicacionesControl, leerPlanillaControl,
  validarImportacionControl, type FilaImportacion, type ResumenImportacion, type VistaPrevia,
} from '../../../lib/importarPublicacionesControl'

type EmpresaOpcion = { id: string; nombre: string }
type Props = {
  empresas: ReadonlyArray<EmpresaOpcion>
  empresaInicialId: string | null
  onCerrar: () => void
  // Se avisa al terminar (aunque haya filas con error) para recargar la lista y las opciones de los filtros.
  onImportado: (resumen: ResumenImportacion) => void
}

const FILAS_DE_ERROR_VISIBLES = 50
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

// «Importar Excel» (prototipo MLControlPublicaciones): se elige la tienda (el Excel no trae columna Empresa), se sube el .xlsx, se ve la
// VISTA PREVIA (válidas, ya existen, con error y su motivo, cuentas nuevas) y recién al confirmar se carga lo válido. El dueño lo monta al
// abrir y lo desmonta al cerrar o al cambiar la empresa activa: nunca carga con la tienda anterior (Principio VIII).
export function DialogoImportacion({ empresas, empresaInicialId, onCerrar, onImportado }: Props) {
  const [empresaIds, setEmpresaIds] = useState<string[]>(
    empresaInicialId && empresas.some((e) => e.id === empresaInicialId) ? [empresaInicialId] : empresas.length === 1 ? [empresas[0].id] : [],
  )
  const [filas, setFilas] = useState<FilaImportacion[] | null>(null)
  const [nombreArchivo, setNombreArchivo] = useState('')
  const [vista, setVista] = useState<VistaPrevia | null>(null)
  const [resumen, setResumen] = useState<ResumenImportacion | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [trabajando, setTrabajando] = useState<'leyendo' | 'cargando' | null>(null)
  const [progreso, setProgreso] = useState<[number, number] | null>(null)
  const entrada = useRef<HTMLInputElement>(null)
  const enCurso = useRef(false)
  // Al desmontar (cierre o cambio de la empresa activa) se corta la carga: no sigue en segundo plano con la tienda anterior.
  // El controlador se crea EN el efecto: con el doble montaje de StrictMode el del primer ciclo queda abortado y el segundo parte limpio.
  const cancelar = useRef<AbortController | null>(null)
  useEffect(() => {
    const controlador = new AbortController()
    cancelar.current = controlador
    return () => controlador.abort()
  }, [])
  const empresaId = empresaIds[0] ?? null

  const elegirEmpresa = (ids: string[]) => {
    setEmpresaIds(ids)
    // La vista previa es de la tienda elegida: otra tienda la invalida (hay que revisar de nuevo antes de cargar).
    setVista(null)
    setFilas(null)
    setNombreArchivo('')
    setError(null)
  }

  const elegirArchivo = async (archivo: File | undefined) => {
    if (!archivo || !empresaId || enCurso.current) return
    enCurso.current = true
    setError(null)
    setVista(null)
    setFilas(null)
    setTrabajando('leyendo')
    try {
      const leidas = await leerPlanillaControl(archivo)
      const previa = await validarImportacionControl(empresaId, leidas)
      setFilas(leidas)
      setNombreArchivo(archivo.name)
      setVista(previa)
    } catch (e) {
      setError(e instanceof ErrorImportacionControl ? e.message : 'No pudimos revisar el archivo. Intentá de nuevo.')
    } finally {
      enCurso.current = false
      setTrabajando(null)
      if (entrada.current) entrada.current.value = ''
    }
  }

  const confirmar = async () => {
    if (!empresaId || !filas || !vista || vista.validas === 0 || enCurso.current) return
    enCurso.current = true
    setError(null)
    setTrabajando('cargando')
    setProgreso([0, filas.length])
    try {
      const resultado = await importarPublicacionesControl(empresaId, filas, {
        alProgresar: (hechas, total) => setProgreso([hechas, total]),
        signal: cancelar.current?.signal,
      })
      if (cancelar.current?.signal.aborted) return
      setResumen(resultado)
      onImportado(resultado)
    } catch (e) {
      if (cancelar.current?.signal.aborted) return
      setError(e instanceof ErrorImportacionControl ? e.message : 'No pudimos importar las publicaciones. Intentá de nuevo.')
      // Una tanda posterior falló pero las anteriores ya se cargaron: se muestra lo cargado y la lista se actualiza.
      if (e instanceof ErrorImportacionControl && e.parcial) {
        setResumen(e.parcial)
        onImportado(e.parcial)
      }
    } finally {
      enCurso.current = false
      setTrabajando(null)
      setProgreso(null)
    }
  }

  const erroresVista = vista?.filas.filter((f) => f.resultado === 'error') ?? []
  const erroresVisibles = resumen ? resumen.errores : erroresVista.map((f) => ({ indice: f.indice, motivo: f.motivo ?? '' }))

  return (
    <Dialog open onClose={trabajando ? undefined : onCerrar} fullWidth maxWidth="md" aria-labelledby="titulo-importacion">
      <TituloDialogo id="titulo-importacion" onCerrar={trabajando ? undefined : onCerrar}>Importar Excel</TituloDialogo>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error ? <Alert severity="error" role="alert">{error}</Alert> : null}
          {resumen ? (
            <Alert severity={resumen.cargadas > 0 ? 'success' : 'info'}>
              {`Se cargaron ${plural(resumen.cargadas, 'publicación', 'publicaciones')}. ${plural(resumen.yaExistian, 'ya existía', 'ya existían')} y ${plural(resumen.conError, 'fila tuvo error', 'filas tuvieron error')}.`}
            </Alert>
          ) : (
            <>
              <Typography variant="body2" color="text.secondary">
                Subí la planilla actual (.xlsx, hasta 5 MB y {MAXIMO_FILAS_IMPORTACION} filas). Antes de cargar nada vas a ver qué filas entran, cuáles ya existen y cuáles tienen error.
              </Typography>
              {empresas.length > 1 ? (
                <SelectorEmpresas unica etiqueta="Tienda donde se cargan las publicaciones" empresas={empresas} seleccion={empresaIds} onCambiar={elegirEmpresa} deshabilitado={trabajando !== null} />
              ) : null}
              <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                <Button variant="outlined" component="label" disabled={!empresaId || trabajando !== null}>
                  Elegir archivo .xlsx
                  <input
                    ref={entrada}
                    hidden
                    type="file"
                    accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    aria-label="Archivo .xlsx a importar"
                    onChange={(evento) => void elegirArchivo(evento.target.files?.[0])}
                  />
                </Button>
                <Button variant="text" onClick={() => void descargarPlantillaControl()}>Descargar plantilla</Button>
              </Stack>
              {!empresaId ? <Typography variant="body2" color="text.secondary">Elegí la tienda para poder subir el archivo.</Typography> : null}
              {trabajando === 'leyendo' ? <LinearProgress aria-label="Revisando el archivo" /> : null}
              {vista ? (
                <Stack spacing={1} aria-live="polite">
                  <Typography sx={{ fontWeight: 600 }}>{nombreArchivo}</Typography>
                  <Typography>
                    {`${plural(vista.validas, 'fila válida', 'filas válidas')} · ${plural(vista.existen, 'ya existe', 'ya existen')} · ${plural(vista.errores, 'con error', 'con error')}`}
                  </Typography>
                  {vista.cuentasNuevas > 0 ? <Typography variant="body2" color="text.secondary">{`Se crearán ${plural(vista.cuentasNuevas, 'cuenta nueva', 'cuentas nuevas')}.`}</Typography> : null}
                </Stack>
              ) : null}
            </>
          )}
          {trabajando === 'cargando' && progreso ? <LinearProgress variant="determinate" value={(progreso[0] / progreso[1]) * 100} aria-label="Cargando publicaciones" /> : null}
          {erroresVisibles.length > 0 ? (
            <Stack spacing={0.5}>
              <Typography sx={{ fontWeight: 600 }}>Filas con error</Typography>
              <Table size="small" aria-label="Filas con error">
                <TableHead><TableRow><TableCell>Fila</TableCell><TableCell>Motivo</TableCell></TableRow></TableHead>
                <TableBody>
                  {erroresVisibles.slice(0, FILAS_DE_ERROR_VISIBLES).map((f) => (
                    <TableRow key={f.indice}><TableCell>{f.indice}</TableCell><TableCell>{f.motivo}</TableCell></TableRow>
                  ))}
                </TableBody>
              </Table>
              {erroresVisibles.length > FILAS_DE_ERROR_VISIBLES ? (
                <Typography variant="body2" color="text.secondary">{`Y ${erroresVisibles.length - FILAS_DE_ERROR_VISIBLES} más.`}</Typography>
              ) : null}
            </Stack>
          ) : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        {resumen ? (
          <Button variant="contained" onClick={onCerrar}>Cerrar</Button>
        ) : (
          <>
            <Button onClick={onCerrar} disabled={trabajando !== null}>Cancelar</Button>
            <Button variant="contained" onClick={() => void confirmar()} disabled={!vista || vista.validas === 0 || trabajando !== null}>
              {vista && vista.validas > 0 ? `Importar ${plural(vista.validas, 'fila', 'filas')}` : 'Importar'}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  )
}
