import { useEffect, useState } from 'react'
import { Box, ButtonBase, Dialog, DialogActions, DialogContent, DialogTitle, Button, Stack } from '@mui/material'
import { MiniaturaProducto } from '../../components/base/MiniaturaProducto'
import { firmarFotosOpinion, type OpinionPanel } from '../../lib/opiniones'

// Fotos de una opinión para el Administrador (también las pendientes). El servidor no devuelve rutas: las URLs firmadas de 60 s
// salen de la carpeta de la opinión en el bucket privado, que solo el Administrador de la organización puede leer. La miniatura es
// la de siempre (con zoom al pasar el mouse); el clic abre la vista grande.
export function FotosOpinion({ opinion, organizacionId }: { opinion: OpinionPanel; organizacionId: string | null }) {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [grande, setGrande] = useState<{ url: string; numero: number } | null>(null)
  const clave = opinion.fotos.map((f) => f.foto_id).join(',')

  useEffect(() => {
    if (!organizacionId || opinion.fotos.length === 0) {
      setUrls({})
      return
    }
    let vigente = true
    void firmarFotosOpinion({
      organizacionId,
      empresaId: opinion.empresa_id,
      opinionId: opinion.id,
      fotoIds: opinion.fotos.map((f) => f.foto_id),
    }).then((firmadas) => { if (vigente) setUrls(firmadas) })
    return () => { vigente = false }
    // `clave` resume las fotos: la opinión se vuelve a firmar solo si cambian.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizacionId, opinion.id, opinion.empresa_id, clave])

  if (opinion.fotos.length === 0) return null

  return (
    <>
      <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" aria-label="Fotos de la opinión" role="group" sx={{ mt: 1.25 }}>
        {opinion.fotos.map((foto) => {
          const url = urls[foto.foto_id]
          const texto = `Foto ${foto.orden} de la opinión de ${opinion.cliente_nombre}`
          return url ? (
            <ButtonBase key={foto.foto_id} aria-label={`Ver en grande: ${texto}`} onClick={() => setGrande({ url, numero: foto.orden })} sx={{ borderRadius: (tema) => `${tema.shape.borderRadius}px` }}>
              <MiniaturaProducto alt={texto} src={url} />
            </ButtonBase>
          ) : (
            <MiniaturaProducto key={foto.foto_id} alt={texto} src={null} />
          )
        })}
      </Stack>
      <Dialog open={grande !== null} onClose={() => setGrande(null)} maxWidth="md" fullWidth aria-labelledby={`titulo-foto-${opinion.id}`}>
        <DialogTitle id={`titulo-foto-${opinion.id}`}>{grande ? `Foto ${grande.numero} de la opinión de ${opinion.cliente_nombre}` : ''}</DialogTitle>
        <DialogContent>
          {grande ? <Box component="img" src={grande.url} alt={`Foto ${grande.numero} de la opinión de ${opinion.cliente_nombre}`} sx={{ display: 'block', maxWidth: '100%', mx: 'auto' }} /> : null}
        </DialogContent>
        <DialogActions><Button onClick={() => setGrande(null)}>Cerrar</Button></DialogActions>
      </Dialog>
    </>
  )
}
