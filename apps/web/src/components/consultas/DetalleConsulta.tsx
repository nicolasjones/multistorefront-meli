import { type FormEvent, useRef, useState } from 'react'
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, MenuItem, Stack, TextField, Tooltip, Typography, useMediaQuery } from '@mui/material'
import { useResponsablesConsultas } from '../../hooks/useConsultas'
import { useItemsConsulta, type ItemsConsulta } from '../../hooks/useItemsConsulta'
import { useRespuestasRapidas } from '../../hooks/useRespuestasRapidas'
import {
  ETIQUETA_ORIGEN_CONSULTA,
  NOTA_MAXIMA,
  actualizarConsulta,
  esConflicto,
  formatearCuando,
  mensajeDeError,
  nombreProducto,
  type Consulta,
  type EstadoConsulta,
  colorEstadoConsulta,
  etiquetaEstadoConsulta,
  opcionesParaElegir,
  NOMBRE_REPORTE_ERROR,
  SIN_CONTACTO,
} from '../../lib/consultas'
import { useOpcionesEstadoConsulta } from '../../hooks/useOpcionesEstadoConsulta'
import { avisoRespuestaRegistrada, enlaceRespuesta, registrarRespuesta } from '../../lib/responderConsulta'
import { ContactoConsulta } from '../../pages/consultas/ContactoConsulta'
import { TituloDialogo } from '../base/TituloDialogo'
import { BloquePedido } from './BloquePedido'
import { BotonCrearPresupuesto } from './BotonCrearPresupuesto'
import { ClientePedido } from './ClientePedido'
import { EstadoError } from '../estados/EstadosPagina'

type Props = {
  consulta: Consulta
  /** `consultas` = edición. Con lectura el diálogo muestra todo y no deja cambiar nada. */
  puedeEditar: boolean
  onCerrar: () => void
  onGuardado: (mensaje: string) => void
  /** Ante un conflicto de edición: volver a leer la consulta con los datos de la otra persona. */
  onRecargar: () => void
}

// Diálogo «Consulta de <nombre>» (FR-007, `Consultas.dc.html`): chips de empresa, origen y estado,
// fecha, Contacto, Producto de interés y Mensaje, más —por la épica— Estado, Responsable y Nota
// interna. «Responder por…» (F-CON-04) abre el cliente externo (correo o WhatsApp) con un texto inicial y deja la
// consulta En curso con responsable: el panel no envía nada.
// Un pedido de la tienda (MSF-176, B1, P-6) lleva su tabla de ítems: el diálogo es más ancho (`md`) y, en celular, de pantalla completa.
export function DetalleConsulta(props: Props) {
  const esPedido = props.consulta.origen === 'pedido'
  const celular = useMediaQuery('(max-width:599.95px)')
  return (
    <Dialog open onClose={props.onCerrar} fullWidth maxWidth={esPedido ? 'md' : 'sm'} fullScreen={esPedido && celular} aria-labelledby="titulo-consulta">
      {/* El formulario se monta con el sello vigente: tras «Recargar» parte de los datos nuevos. */}
      {esPedido
        ? <FormularioDePedido key={`${props.consulta.id}|${props.consulta.updated_at}`} {...props} />
        : <Formulario key={`${props.consulta.id}|${props.consulta.updated_at}`} {...props} items={null} />}
    </Dialog>
  )
}

// Un pedido lee sus ítems (`public.consulta_items_bandeja`) y los pasa al formulario: el bloque «Pedido» y el texto inicial de «Responder» los usan. El resto de las
// consultas no llama a nada de esto.
function FormularioDePedido(props: Props) {
  const items = useItemsConsulta(props.consulta.id)
  return <Formulario {...props} items={items} />
}

function Formulario({ consulta, puedeEditar, onCerrar, onGuardado, onRecargar, items }: Props & { items: ItemsConsulta | null }) {
  const [estado, setEstado] = useState<EstadoConsulta>(consulta.estado)
  // Estados configurados de la organización; el que la consulta ya tiene se ofrece aunque se haya desactivado.
  const { opciones: opcionesEstado } = useOpcionesEstadoConsulta()
  const [responsableId, setResponsableId] = useState(consulta.responsable_id ?? '')
  const [nota, setNota] = useState(consulta.nota_interna ?? '')
  const [errorServidor, setErrorServidor] = useState<{ texto: string; conflicto: boolean; alResponder?: boolean } | null>(null)
  const [guardando, setGuardando] = useState(false)
  // El estado asíncrono llega tarde a un segundo clic inmediato: el ref lo frena.
  const enVuelo = useRef(false)
  const { responsables, isLoading: cargandoResponsables, isError: errorResponsables } = useResponsablesConsultas(
    puedeEditar ? consulta.empresa_id : null,
  )

  // Respuesta rápida opcional (F-CON-06): solo las de la empresa de ESTA consulta; solo quien puede responder.
  const [respuestaRapidaId, setRespuestaRapidaId] = useState('')
  const { respuestas: respuestasRapidas } = useRespuestasRapidas(puedeEditar ? consulta.empresa_id : null)
  const respuestaRapida = respuestasRapidas.find((r) => r.id === respuestaRapidaId) ?? null
  // Un pedido (B1): los ítems alimentan el bloque «Pedido» y el texto inicial de «Responder».
  const respuesta = enlaceRespuesta(consulta, respuestaRapida, items?.fase === 'lista' ? items.items : null)
  // H-2: en un pedido, «Responder» espera a que carguen los ítems (el texto inicial los lista); con la carga fallida se reintenta antes de responder.
  const itemsPendientes = items !== null && items.fase !== 'lista'
  // La persona asignada puede haber dejado de ser elegible: se la sigue mostrando para no perderla de vista.
  const opcionesResponsable = responsables.some((r) => r.user_id === consulta.responsable_id) || !consulta.responsable_id
    ? responsables
    : [{ user_id: consulta.responsable_id, nombre: consulta.responsable_nombre ?? 'Responsable actual' }, ...responsables]

  const enviar = async (evento: FormEvent) => {
    evento.preventDefault()
    if (!puedeEditar || enVuelo.current) return
    enVuelo.current = true
    setGuardando(true)
    setErrorServidor(null)
    try {
      await actualizarConsulta({
        id: consulta.id,
        estado,
        responsableId: responsableId === '' ? null : responsableId,
        nota,
        actualizadoEn: consulta.updated_at,
      })
      onGuardado(`Consulta guardada · ${consulta.nombre ?? NOMBRE_REPORTE_ERROR}`)
    } catch (error) {
      setErrorServidor({
        texto: mensajeDeError(error, 'No pudimos guardar la consulta. Intentá de nuevo.'),
        conflicto: esConflicto(error),
      })
    } finally {
      enVuelo.current = false
      setGuardando(false)
    }
  }

  // Registra la respuesta (FR-010). Se llama tras abrir la app externa y también al reintentar, sin reabrirla.
  // Registra lo que la persona tiene en el formulario (estado, responsable y nota), no la foto leída al
  // abrir: si no, lo recién editado se pierde sin aviso (MSF-698).
  const registrar = async () => {
    if (!puedeEditar || enVuelo.current) return
    enVuelo.current = true
    setGuardando(true)
    setErrorServidor(null)
    try {
      const { usuarioId, cambios } = await registrarRespuesta(consulta, {
        estado,
        responsableId: responsableId === '' ? null : responsableId,
        nota,
      })
      onGuardado(avisoRespuestaRegistrada(cambios, {
        nombreConsulta: consulta.nombre ?? NOMBRE_REPORTE_ERROR,
        nombreEstado: etiquetaEstadoConsulta(cambios.estado, opcionesEstado),
        nombreResponsable:
          opcionesResponsable.find((persona) => persona.user_id === cambios.responsableId)?.nombre
          ?? consulta.responsable_nombre,
      }, usuarioId))
    } catch (error) {
      setErrorServidor({
        texto: mensajeDeError(error, 'Abrimos la aplicación, pero no pudimos registrar la respuesta. Intentá de nuevo.'),
        conflicto: esConflicto(error),
        alResponder: true,
      })
    } finally {
      enVuelo.current = false
      setGuardando(false)
    }
  }

  // El enlace se abre en el mismo gesto del clic (para que no lo bloquee el navegador) y recién después
  // se registra. El panel no envía nada: la persona manda el mensaje desde WhatsApp o su correo.
  const responder = () => {
    if (!respuesta || !puedeEditar || itemsPendientes || enVuelo.current) return
    window.open(respuesta.href, '_blank', 'noopener,noreferrer')
    void registrar()
  }

  return (
    <Box component="form" onSubmit={enviar} noValidate>
      <TituloDialogo id="titulo-consulta" onCerrar={guardando ? undefined : onCerrar}>
        Consulta de {consulta.nombre ?? NOMBRE_REPORTE_ERROR}
      </TituloDialogo>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {errorServidor ? (
            <EstadoError
              titulo={errorServidor.conflicto
                ? 'La consulta cambió.'
                : errorServidor.alResponder ? 'No se registró la respuesta.' : 'No se guardó la consulta.'}
              descripcion={errorServidor.texto}
              reintentar={errorServidor.conflicto ? onRecargar : errorServidor.alResponder ? () => void registrar() : undefined}
              etiquetaReintentar={errorServidor.conflicto ? 'Recargar' : 'Reintentar'}
            />
          ) : null}

          <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap">
            <Chip size="small" color="primary" variant="outlined" label={consulta.empresa_nombre} />
            <Chip size="small" variant="outlined" label={ETIQUETA_ORIGEN_CONSULTA[consulta.origen]} />
            <Chip size="small" color={colorEstadoConsulta(consulta.estado)} label={etiquetaEstadoConsulta(consulta.estado, opcionesEstado)} />
            <Typography variant="xs" sx={{ ml: 'auto' }}>{formatearCuando(consulta.created_at)}</Typography>
          </Stack>

          <Box>
            <Typography variant="xs">Contacto</Typography>
            <Typography sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{consulta.contacto ?? SIN_CONTACTO}</Typography>
          </Box>
          <ContactoConsulta consulta={consulta} puedeEditar={puedeEditar} onVinculada={onRecargar} />
          {items ? (
            <>
              {consulta.cliente_id ? (
                <ClientePedido clienteId={consulta.cliente_id} numero={consulta.cliente_numero} nombre={consulta.cliente_nombre} />
              ) : null}
              <BloquePedido items={items} />
            </>
          ) : (
            <Box>
              <Typography variant="xs">Producto de interés</Typography>
              <Typography sx={{ fontWeight: 600 }}>{nombreProducto(consulta)}</Typography>
            </Box>
          )}
          <Box>
            <Typography variant="xs">{items ? 'Nota de la persona' : 'Mensaje'}</Typography>
            {/* Texto del visitante: se muestra como texto plano (React lo escapa) y respeta los saltos de línea. */}
            <Typography variant="bl" sx={{ display: 'block', mt: 0.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', bgcolor: 'action.hover', borderRadius: 1, p: 1.5 }}>
              {consulta.mensaje ?? (consulta.origen === 'whatsapp'
                ? 'Interés desde la ficha del producto: abrió el chat de WhatsApp. No dejó mensaje.'
                : items ? 'Sin nota' : 'No dejó mensaje.')}
            </Typography>
          </Box>

          {puedeEditar ? null : (
            <Typography variant="xs" role="note">Solo lectura: tu rol puede ver las consultas pero no cambiarlas.</Typography>
          )}

          <TextField
            select
            label="Estado"
            size="small"
            value={estado}
            onChange={(evento) => setEstado(evento.target.value)}
            disabled={!puedeEditar || guardando}
          >
            {opcionesParaElegir(opcionesEstado, consulta.estado).map((opcion) => (
              <MenuItem key={opcion.clave} value={opcion.clave}>{opcion.nombre}{opcion.activo ? '' : ' (desactivado)'}</MenuItem>
            ))}
          </TextField>
          {puedeEditar ? (
            <TextField
              select
              label="Responsable"
              size="small"
              value={responsableId}
              onChange={(evento) => setResponsableId(evento.target.value)}
              disabled={guardando || cargandoResponsables}
              error={errorResponsables}
              helperText={errorResponsables ? 'No pudimos cargar a las personas que se pueden asignar.' : undefined}
            >
              <MenuItem value="">Sin responsable</MenuItem>
              {opcionesResponsable.map((persona) => (
                <MenuItem key={persona.user_id} value={persona.user_id}>{persona.nombre}</MenuItem>
              ))}
            </TextField>
          ) : (
            <TextField label="Responsable" size="small" value={consulta.responsable_nombre ?? 'Sin responsable'} disabled />
          )}
          {puedeEditar && respuestasRapidas.length > 0 ? (
            <TextField
              select
              label="Respuesta rápida"
              size="small"
              value={respuestaRapida ? respuestaRapida.id : ''}
              onChange={(evento) => setRespuestaRapidaId(evento.target.value)}
              disabled={guardando}
              helperText="Opcional: arma el texto inicial de «Responder». No envía nada."
            >
              <MenuItem value="">Texto de siempre</MenuItem>
              {respuestasRapidas.map((r) => (
                <MenuItem key={r.id} value={r.id}>{r.titulo}</MenuItem>
              ))}
            </TextField>
          ) : null}
          <TextField
            label="Nota interna"
            size="small"
            multiline
            minRows={3}
            value={nota}
            onChange={(evento) => setNota(evento.target.value)}
            disabled={!puedeEditar || guardando}
            slotProps={{ htmlInput: { maxLength: NOTA_MAXIMA } }}
            helperText={puedeEditar ? `Solo la ve el equipo. ${nota.length}/${NOTA_MAXIMA}` : undefined}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCerrar} disabled={guardando}>Cerrar</Button>
        {respuesta ? (
          <Tooltip title={!puedeEditar ? 'Necesitás permiso de edición' : itemsPendientes ? 'Esperá a que carguen los productos del pedido' : ''}>
            <span>
              <Button type="button" variant="outlined" onClick={responder} disabled={!puedeEditar || guardando || itemsPendientes}>
                Responder por {respuesta.via}
              </Button>
            </span>
          </Tooltip>
        ) : null}
        {items !== null && puedeEditar ? (
          <BotonCrearPresupuesto
            consulta={consulta}
            items={items}
            ocupado={guardando}
            onOcupado={(ocupado) => { enVuelo.current = ocupado; setGuardando(ocupado) }}
            onError={(texto) => setErrorServidor(texto === null ? null : { texto, conflicto: false })}
            onCreado={onGuardado}
          />
        ) : null}
        {puedeEditar ? (
          <Button type="submit" variant="contained" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</Button>
        ) : null}
      </DialogActions>
    </Box>
  )
}
