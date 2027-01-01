import { useState } from 'react'
import { Alert, Button, Card, CardContent, InputAdornment, Stack, TextField, Typography } from '@mui/material'
import { EstadoCargaPagina, EstadoError } from '../estados/EstadosPagina'
import type { ResultadoEscrituraDolar } from '../../hooks/useTiposDolar'
import { caracteresDelCampoDolar } from '../../lib/cotizacion'
import {
  type CambioTipo,
  type TipoDolar,
  MENSAJE_VALOR_TIPO_INVALIDO,
  TEXTO_SIN_CAMBIOS,
  calcularCambiosTipos,
  motivoBloqueoTipo,
  textoCambiosPendientes,
  textoProveedoresUsan,
  textoValorEditable,
  validarTipoDolar,
} from '../../lib/cotizacionProveedor'

type Props = {
  tipos: TipoDolar[]
  // Valor del General de la pantalla anterior; null si todavía no hay cotización o varía por empresa.
  valorGeneral: number | null
  proveedoresUsanGeneral: number
  soloLectura: boolean
  cargando: boolean
  hayError: boolean
  escribiendo: boolean
  onReintentar: () => void
  onCrear: (nombre: string, valor: number) => Promise<ResultadoEscrituraDolar>
  onCambiarEstado: (tipo: TipoDolar, activo: boolean) => Promise<ResultadoEscrituraDolar>
  onEliminar: (tipo: TipoDolar) => Promise<ResultadoEscrituraDolar>
  // Valores que se están editando (id del tipo → texto). El dueño los conserva para poder cerrar la revisión al cambiar de empresa.
  edicion: Readonly<Record<string, string>>
  onEditar: (tipo: TipoDolar, texto: string) => void
  onDescartar: () => void
  // «Guardar cotizaciones»: abre la vista previa con los cambios válidos.
  onGuardarCotizaciones: (cambios: CambioTipo[]) => void
}

// Una cotización que acá no se edita (el General, un tipo desactivado o sin permiso) se ve como campo, igual que en la maqueta.
function CampoSoloLectura({ nombre, valor }: { nombre: string; valor: number | null }) {
  return (
    <TextField
      size="small"
      value={valor === null ? '—' : textoValorEditable(valor)}
      slotProps={{
        input: { readOnly: true, startAdornment: <InputAdornment position="start">$</InputAdornment> },
        htmlInput: { 'aria-label': `Cotización de ${nombre}` },
      }}
    />
  )
}

// «Tipos de dólar» (F-PRE-16, FR-001; F-PRE-17, FR-004; CotizacionProveedor.dc.html). «General» va siempre primero y su valor se
// carga en la otra vista; los demás tipos se crean, desactivan, reactivan y eliminan acá. El valor de un tipo activo se edita en
// su campo: «N cambio(s) sin guardar», «Descartar» restaura y «Guardar cotizaciones» abre la vista previa del impacto. Un tipo
// desactivado no se edita. Los avisos de bloqueo son los de la maqueta y la base los exige igual.
export function TarjetaTiposDolar({
  tipos, valorGeneral, proveedoresUsanGeneral, soloLectura, cargando, hayError, escribiendo,
  onReintentar, onCrear, onCambiarEstado, onEliminar, edicion, onEditar, onDescartar, onGuardarCotizaciones,
}: Props) {
  const [agregando, setAgregando] = useState(false)
  const [nombre, setNombre] = useState('')
  const [valor, setValor] = useState('')
  const [errorForm, setErrorForm] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const cerrarFormulario = () => {
    setAgregando(false)
    setNombre('')
    setValor('')
    setErrorForm(null)
  }

  const crear = async () => {
    const validacion = validarTipoDolar(nombre, valor, tipos)
    if (!validacion.ok) {
      setErrorForm(validacion.mensaje)
      return
    }
    setErrorForm(null)
    const resultado = await onCrear(validacion.nombre, validacion.valor)
    if (!resultado.ok) {
      setErrorForm(resultado.mensaje)
      return
    }
    cerrarFormulario()
  }

  const ejecutar = async (tipo: TipoDolar, accion: 'desactivar' | 'eliminar' | 'reactivar') => {
    const bloqueo = accion === 'reactivar' ? null : motivoBloqueoTipo(tipo, accion)
    if (bloqueo) {
      setAviso(bloqueo)
      return
    }
    const resultado = accion === 'eliminar' ? await onEliminar(tipo) : await onCambiarEstado(tipo, accion === 'reactivar')
    setAviso(resultado.ok ? null : resultado.mensaje)
  }

  const { cambios, hayInvalido } = calcularCambiosTipos(tipos, edicion)
  const hayEdicion = tipos.some((tipo) => tipo.activo && edicion[tipo.id] !== undefined)
  const textoPendiente = hayInvalido ? MENSAJE_VALOR_TIPO_INVALIDO : cambios.length > 0 ? textoCambiosPendientes(cambios.length) : TEXTO_SIN_CAMBIOS

  let contenido
  if (hayError) contenido = <EstadoError descripcion="No pudimos leer los tipos de dólar." reintentar={onReintentar} />
  else if (cargando) contenido = <EstadoCargaPagina lineas={2} />
  else {
    contenido = (
      <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1.5} role="list" aria-label="Tipos de dólar">
        <Stack role="listitem" spacing={0.5} sx={{ width: 200 }}>
          <Typography variant="s" sx={{ fontWeight: 600 }}>General</Typography>
          <CampoSoloLectura nombre="General" valor={valorGeneral} />
          <Typography variant="xs">{textoProveedoresUsan(proveedoresUsanGeneral)}</Typography>
        </Stack>
        {tipos.map((tipo) => (
          <Stack key={tipo.id} role="listitem" spacing={0.5} sx={{ width: 200 }}>
            <Typography variant="s" sx={{ fontWeight: 600 }}>{tipo.nombre}</Typography>
            {soloLectura || !tipo.activo ? (
              <CampoSoloLectura nombre={tipo.nombre} valor={tipo.valor} />
            ) : (
              <TextField
                size="small"
                value={edicion[tipo.id] ?? textoValorEditable(tipo.valor)}
                onChange={(evento) => onEditar(tipo, caracteresDelCampoDolar(evento.target.value))}
                disabled={escribiendo}
                slotProps={{
                  input: { startAdornment: <InputAdornment position="start">$</InputAdornment> },
                  htmlInput: { inputMode: 'decimal', 'aria-label': `Cotización de ${tipo.nombre}` },
                }}
              />
            )}
            <Typography variant="xs">{`${tipo.activo ? '' : 'Desactivado · '}${textoProveedoresUsan(tipo.proveedoresUsan)}`}</Typography>
            {soloLectura ? null : (
              <Stack direction="row" spacing={0.75} sx={{ pt: 0.5 }}>
                <Button size="small" variant="outlined" disabled={escribiendo} aria-label={`${tipo.activo ? 'Desactivar' : 'Reactivar'} ${tipo.nombre}`} onClick={() => void ejecutar(tipo, tipo.activo ? 'desactivar' : 'reactivar')}>
                  {tipo.activo ? 'Desactivar' : 'Reactivar'}
                </Button>
                <Button size="small" color="inherit" disabled={escribiendo} aria-label={`Eliminar ${tipo.nombre}`} onClick={() => void ejecutar(tipo, 'eliminar')}>
                  Eliminar
                </Button>
              </Stack>
            )}
          </Stack>
        ))}
      </Stack>
    )
  }

  return (
    <Card variant="outlined" component="section" aria-labelledby="titulo-tipos-dolar">
      <CardContent>
        <Stack spacing={2}>
          <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography id="titulo-tipos-dolar" component="h2" variant="t3">Tipos de dólar</Typography>
            {soloLectura ? null : <Button size="small" variant="outlined" onClick={() => setAgregando(true)} disabled={agregando}>+ Nuevo tipo de dólar</Button>}
          </Stack>
          {agregando && !soloLectura ? (
            <Stack spacing={1}>
              <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
                <TextField
                  label="Nombre"
                  size="small"
                  value={nombre}
                  placeholder="Ej.: Dólar Coldplay"
                  onChange={(evento) => setNombre(evento.target.value)}
                  sx={{ width: 260 }}
                />
                <TextField
                  label="Cotización"
                  size="small"
                  value={valor}
                  slotProps={{ input: { startAdornment: <InputAdornment position="start">$</InputAdornment> }, htmlInput: { inputMode: 'decimal' } }}
                  onChange={(evento) => setValor(caracteresDelCampoDolar(evento.target.value))}
                  sx={{ width: 180 }}
                />
                <Button variant="contained" disabled={escribiendo} onClick={() => void crear()}>Crear</Button>
                <Button color="inherit" onClick={cerrarFormulario}>Cancelar</Button>
              </Stack>
              {errorForm ? <Alert severity="error">{errorForm}</Alert> : null}
            </Stack>
          ) : null}
          {contenido}
          {soloLectura ? null : (
            <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1.5} sx={{ alignItems: 'center', justifyContent: 'flex-end', borderTop: 1, borderColor: 'divider', pt: 1.5 }}>
              <Typography variant="s" aria-live="polite" role={hayInvalido ? 'alert' : undefined}>{textoPendiente}</Typography>
              <Button color="inherit" disabled={!hayEdicion || escribiendo} onClick={onDescartar}>Descartar</Button>
              <Button variant="contained" disabled={cambios.length === 0 || hayInvalido || escribiendo} onClick={() => onGuardarCotizaciones(cambios)}>Guardar cotizaciones</Button>
            </Stack>
          )}
          {aviso ? <Alert severity="warning" onClose={() => setAviso(null)}>{aviso}</Alert> : null}
        </Stack>
      </CardContent>
    </Card>
  )
}
