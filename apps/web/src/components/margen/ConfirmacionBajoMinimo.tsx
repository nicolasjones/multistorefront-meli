import { useState } from 'react'
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogContentText, Stack, Typography } from '@mui/material'
import type { ControlBajoMinimo } from '../../hooks/useConfirmarBajoMinimo'
import { type ContenidoAviso, TITULO_BAJO_MINIMO, formatearPorcentaje } from '../../lib/margenMinimo'
import { TituloDialogo } from '../base/TituloDialogo'

export const AVISO_EMPRESA_CAMBIADA = 'Cambiaste de empresa: el aviso se cerró y no se guardó nada. Volvé a guardar.'

type Props = { control: ControlBajoMinimo }

// Diálogo «Queda bajo el margen mínimo» (F-PRE-31, FR-013) y el aviso de cierre por cambio de empresa. No hay prototipo
// (D25): se construye con los componentes del template. Solo se abre para quien ve costos (la consulta exige
// `rentabilidad`) y nunca bloquea: «Guardar igual» guarda y «Volver» no guarda nada.
export function ConfirmacionBajoMinimo({ control }: Props) {
  const { contenido: abierto, responder, cerradoPorCambioDeEmpresa, descartarAviso } = control
  // Mientras el diálogo se desvanece sigue mostrando lo último que dijo (no se vacía a mitad de la animación).
  const [ultimo, setUltimo] = useState<ContenidoAviso | null>(abierto)
  if (abierto !== null && abierto !== ultimo) setUltimo(abierto)
  const contenido = abierto ?? ultimo
  return (
    <>
      {cerradoPorCambioDeEmpresa ? (
        <Alert severity="info" onClose={descartarAviso} closeText="Cerrar">{AVISO_EMPRESA_CAMBIADA}</Alert>
      ) : null}
      <Dialog open={abierto !== null} onClose={() => responder(false)} fullWidth maxWidth="sm" aria-labelledby="titulo-bajo-minimo">
        <TituloDialogo id="titulo-bajo-minimo" onCerrar={() => responder(false)}>{TITULO_BAJO_MINIMO}</TituloDialogo>
        <DialogContent>
          {contenido?.tipo === 'productos' ? (
            <Stack spacing={1.5}>
              <DialogContentText>
                Con este guardado el producto queda con menos ganancia sobre el costo que el mínimo configurado. Podés guardar igual: no se bloquea nada.
              </DialogContentText>
              <Stack component="ul" spacing={1} sx={{ m: 0, pl: 2 }}>
                {contenido.avisos.map((aviso) => (
                  <Typography component="li" variant="b" key={aviso.empresaId}>
                    <strong>{aviso.empresa}</strong>
                    {`: mínimo ${formatearPorcentaje(aviso.margenMinimo)}`}
                    {aviso.ganancia === null ? '' : `, ganancia que queda ${formatearPorcentaje(aviso.ganancia)}`}
                  </Typography>
                ))}
              </Stack>
            </Stack>
          ) : contenido?.tipo === 'cantidad' ? (
            <DialogContentText>
              {contenido.cantidad === 1
                ? `Con este guardado 1 producto queda bajo el margen mínimo en ${contenido.empresa}.`
                : `Con este guardado ${contenido.cantidad} productos quedan bajo el margen mínimo en ${contenido.empresa}.`}
              {' Podés guardar igual: no se bloquea nada.'}
            </DialogContentText>
          ) : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => responder(false)}>Volver</Button>
          <Button variant="contained" onClick={() => responder(true)}>Guardar igual</Button>
        </DialogActions>
      </Dialog>
    </>
  )
}
