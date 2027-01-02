import { Box } from '@mui/material'
import { useCallback, useEffect, useRef, useState } from 'react'
import { MiniaturaProducto } from '../../../components/base/MiniaturaProducto'
import { firmarFotoOpinion, jwtDeSesion } from '../../../lib/tiendaOpinionesFotos'

// Miniatura de una foto de opinión: pide la URL firmada (60 s) al montar y usa `MiniaturaProducto` (miniatura chica con zoom al
// pasar el mouse). Si la URL vence y la imagen falla, pide una nueva una sola vez; si el servidor no firma (404), no dibuja nada.
export function FotoFirmadaOpinion({ host, fotoId, alt }: { host: string; fotoId: string; alt: string }) {
  // La URL se guarda con la foto a la que corresponde: al cambiar `fotoId` la anterior deja de mostrarse sin setState en el efecto.
  const [firmada, setFirmada] = useState<{ fotoId: string; url: string | null } | null>(null)
  const renovada = useRef(false)
  // Token del efecto vigente: cambia al cambiar de foto y al desmontar, así una respuesta tardía (o un reintento) de una foto
  // anterior nunca pisa la URL ni setea estado después de desmontar.
  const token = useRef(0)

  const pedir = useCallback(async (mio: number) => {
    const direccion = await firmarFotoOpinion(host, fotoId, await jwtDeSesion())
    if (token.current === mio) setFirmada({ fotoId, url: direccion })
  }, [host, fotoId])

  useEffect(() => {
    token.current += 1
    const mio = token.current
    renovada.current = false
    void pedir(mio)
    return () => { token.current += 1 }
  }, [pedir])

  const url = firmada?.fotoId === fotoId ? firmada.url : null
  if (!url) return null
  return (
    <MiniaturaProducto
      alt={alt}
      src={url}
      onFallo={() => {
        if (renovada.current) return
        renovada.current = true
        void pedir(token.current)
      }}
    />
  )
}

// Fila de miniaturas de las fotos de una opinión; sin fotos no dibuja nada.
export function FotosOpinion({ host, fotos, etiqueta }: { host: string; fotos: Array<{ fotoId: string; orden: number }>; etiqueta: string }) {
  if (fotos.length === 0) return null
  return (
    <Box component="ul" aria-label={etiqueta} sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexWrap: 'wrap', gap: 1 }}>
      {fotos.map((foto) => <li key={foto.fotoId}><FotoFirmadaOpinion host={host} fotoId={foto.fotoId} alt={`Foto ${foto.orden} de la opinión`} /></li>)}
    </Box>
  )
}
