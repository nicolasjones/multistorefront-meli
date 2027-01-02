import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Badge, Box, Button, Divider, IconButton, Popover, Stack, Typography } from '@mui/material'
import NotificationsNoneIcon from '@mui/icons-material/NotificationsNone'
import { useEmpresaActiva } from '../../hooks/useEmpresaActiva'
import { anularAperturaDeAviso, registrarAperturaDeAviso } from '../../lib/aperturaDeAviso'
import { listarEmpresasSelector } from '../../lib/empresaActiva'
import { supabaseClient } from '../../lib/supabase'
import { tokens } from '../../tema/tokens'
import { validarDestino } from './destinoNotificacion'
import { ListaNotificaciones } from './ListaNotificaciones'
import type { Notificacion } from './notificaciones'
import { useConteoSinLeer, useListaNotificaciones } from './useNotificaciones'

// F-NOT-02 (MSF-378): campanita de la barra superior. Lee los avisos propios de la sesión
// (`public.avisos_pendientes` por RPC `security definer`). Empresa activa: la lista es personal y no se filtra por ella; el toque
// sí la usa (F-NOT-03): activa la empresa del contenido, salvo en «Todas mis empresas».
export function CampanitaNotificaciones() {
  const [ancla, setAncla] = useState<HTMLButtonElement | null>(null)
  const abierta = ancla !== null
  const [falloMarcar, setFalloMarcar] = useState(false)
  const [falloEmpresa, setFalloEmpresa] = useState(false)
  const navegar = useNavigate()
  const { empresas, esTodas, cambiar } = useEmpresaActiva()
  const { conteo, setConteo, refrescar } = useConteoSinLeer()
  const lista = useListaNotificaciones(abierta)
  const marcando = useRef(new Set<string>())
  const abriendo = useRef(false)

  const abrir = (evento: React.MouseEvent<HTMLButtonElement>) => {
    setAncla(evento.currentTarget)
    setFalloMarcar(false)
    setFalloEmpresa(false)
    void refrescar()
  }

  const marcar = async (ids: string[] | null) => {
    setFalloMarcar(false)
    const { error } = await supabaseClient.rpc('marcar_notificaciones_leidas', ids === null ? { p_ids: null, p_todas: true } : { p_ids: ids })
    if (error) {
      setFalloMarcar(true)
      void refrescar()
      return
    }
    lista.marcarLocal(ids)
    if (ids === null) setConteo(0)
    else void refrescar()
  }

  // Tocar un aviso: marca leído, activa la empresa del contenido (si la persona accede a ella y no está en «Todas mis empresas»),
  // navega al destino y cierra el desplegable. Un destino inválido o ausente solo marca. Si marcar falla igual navega; si no se
  // puede activar la empresa no se navega (el contenido no aparecería con otra empresa activa) y se avisa.
  const abrirAviso = async (notificacion: Notificacion) => {
    // Un doble clic no repite la marca, el cambio de empresa ni la navegación mientras el aviso se está abriendo.
    if (abriendo.current) return
    abriendo.current = true
    try {
      if (notificacion.leido_en === null && !marcando.current.has(notificacion.id)) {
        marcando.current.add(notificacion.id)
        setConteo((actual) => Math.max(0, actual - 1))
        void marcar([notificacion.id]).finally(() => marcando.current.delete(notificacion.id))
      }
      const destino = validarDestino(notificacion.destino)
      if (destino === null) return
      setFalloEmpresa(false)
      const empresaId = notificacion.empresa_id
      if (empresaId) {
        // Con las empresas todavía sin cargar (toque justo tras entrar) se leen en el momento. Si no se pueden leer no se sabe si hay
        // que activar la empresa del aviso: no se navega (el contenido aparecería con otra empresa activa) y se avisa.
        const leidas = empresas.length > 0 ? empresas : await listarEmpresasSelector().catch((): null => null)
        if (leidas === null) {
          setFalloEmpresa(true)
          return
        }
        const todas = empresas.length > 0 ? esTodas : leidas.length > 0 && !leidas.some((empresa) => empresa.esActiva)
        const activa = leidas.find((empresa) => empresa.esActiva)
        if (!todas && activa?.id !== empresaId && leidas.some((empresa) => empresa.id === empresaId)) {
          registrarAperturaDeAviso(empresaId)
          if (!(await cambiar(empresaId))) {
            anularAperturaDeAviso()
            setFalloEmpresa(true)
            return
          }
        }
      }
      setAncla(null)
      navegar(destino)
    } finally {
      abriendo.current = false
    }
  }

  const etiqueta = conteo > 0 ? `Notificaciones, ${conteo} sin leer` : 'Notificaciones'

  return (
    <>
      <IconButton aria-label={etiqueta} aria-haspopup="dialog" aria-expanded={abierta} onClick={abrir} size="large">
        <Badge
          variant="dot"
          invisible={conteo === 0}
          sx={{ '& .MuiBadge-badge': { bgcolor: tokens.color.peligro, border: `2px solid ${tokens.color.superficie}`, width: 12, height: 12, borderRadius: '50%' } }}
        >
          <NotificationsNoneIcon />
        </Badge>
      </IconButton>
      <Popover
        open={abierta}
        anchorEl={ancla}
        onClose={() => setAncla(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { role: 'dialog', 'aria-label': 'Notificaciones', sx: { width: 'min(400px, calc(100vw - 16px))', maxHeight: '70vh' } } }}
      >
        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ px: 2, py: 1 }}>
          <Typography component="h2" variant="h6">Notificaciones</Typography>
          <Button size="small" disabled={conteo === 0} onClick={() => { void marcar(null) }}>Marcar todas como leídas</Button>
        </Stack>
        <Divider />
        {falloEmpresa ? (
          <Box role="alert" sx={{ px: 2, py: 1 }}>
            <Typography variant="s" color="error">No pudimos abrir la empresa del aviso. Probá de nuevo.</Typography>
          </Box>
        ) : null}
        {falloMarcar ? (
          <Box role="alert" sx={{ px: 2, py: 1 }}>
            <Typography variant="s" color="error">No pudimos marcar las notificaciones. Probá de nuevo.</Typography>
          </Box>
        ) : null}
        <ListaNotificaciones
          items={lista.items}
          total={lista.total}
          cargando={lista.cargando}
          error={lista.error}
          errorMas={lista.errorMas}
          cargada={lista.cargada}
          hayMas={lista.hayMas}
          onCargarMas={lista.cargarMas}
          onReintentar={lista.recargar}
          onAbrir={(notificacion) => { void abrirAviso(notificacion) }}
        />
      </Popover>
    </>
  )
}
