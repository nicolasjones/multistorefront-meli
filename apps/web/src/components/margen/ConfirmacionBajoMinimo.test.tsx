import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { avisarCambioEmpresaActiva } from '../../lib/cambioEmpresaActiva'
import type { ContenidoAviso } from '../../lib/margenMinimo'
import { type ResultadoAviso, useConfirmarBajoMinimo } from '../../hooks/useConfirmarBajoMinimo'
import { AVISO_EMPRESA_CAMBIADA, ConfirmacionBajoMinimo } from './ConfirmacionBajoMinimo'

const FILAS: ContenidoAviso = {
  tipo: 'productos',
  avisos: [
    { empresaId: 'e-1', empresa: 'San Javucho', margenMinimo: 30, ganancia: 12.5 },
    { empresaId: 'e-2', empresa: 'Mundo JC', margenMinimo: 20, ganancia: null },
  ],
}

// Pantalla mínima: «Guardar» consulta el aviso y solo si se puede continuar llama a `guardar`.
function Pantalla({ consultar, guardar, contexto = 'p-1' }: { consultar: () => Promise<ContenidoAviso | null>; guardar: (resultado: ResultadoAviso) => void; contexto?: string }) {
  const control = useConfirmarBajoMinimo(contexto)
  const [estado, setEstado] = useState('')
  return (
    <>
      <ConfirmacionBajoMinimo control={control} />
      <button type="button" onClick={() => void control.confirmar(consultar).then((r) => { setEstado(r.continuar ? 'sigue' : 'corta'); if (r.continuar) guardar(r) })}>Guardar</button>
      <p>{estado}</p>
    </>
  )
}

describe('diálogo «Queda bajo el margen mínimo»', () => {
  it('lista empresa, mínimo y ganancia que queda, con «Guardar igual» y «Volver»', async () => {
    render(<Pantalla consultar={async () => FILAS} guardar={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByRole('dialog', { name: 'Queda bajo el margen mínimo' })).toBeInTheDocument()
    expect(screen.getByText(/San Javucho/)).toBeInTheDocument()
    expect(screen.getByText(/mínimo 30 %, ganancia que queda 12,5 %/)).toBeInTheDocument()
    expect(screen.getByText(/Mundo JC/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar igual' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Volver' })).toBeInTheDocument()
  })

  it('«Guardar igual» deja guardar y lo marca como confirmado', async () => {
    const guardar = vi.fn()
    render(<Pantalla consultar={async () => FILAS} guardar={guardar} />)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar igual' }))
    await waitFor(() => expect(guardar).toHaveBeenCalledWith({ continuar: true, confirmo: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('«Volver» no guarda nada', async () => {
    const guardar = vi.fn()
    render(<Pantalla consultar={async () => FILAS} guardar={guardar} />)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Volver' }))
    expect(await screen.findByText('corta')).toBeInTheDocument()
    expect(guardar).not.toHaveBeenCalled()
  })

  it('sin productos bajo el mínimo guarda directo, sin pantalla extra', async () => {
    const guardar = vi.fn()
    render(<Pantalla consultar={async () => null} guardar={guardar} />)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(guardar).toHaveBeenCalledWith({ continuar: true, confirmo: false }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('nunca bloquea: si la consulta falla (sin permiso o sin red) guarda igual', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    for (const error of [{ code: '42501' }, new Error('red')]) {
      const guardar = vi.fn()
      const { unmount } = render(<Pantalla consultar={() => Promise.reject(error)} guardar={guardar} />)
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
      await waitFor(() => expect(guardar).toHaveBeenCalledWith({ continuar: true, confirmo: false }))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      unmount()
    }
  })

  it('con cantidad (regla de la empresa) dice cuántos productos quedarían bajo el mínimo', async () => {
    const { unmount } = render(<Pantalla consultar={async () => ({ tipo: 'cantidad', cantidad: 12, empresa: 'San Javucho' })} guardar={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText(/12 productos quedan bajo el margen mínimo en San Javucho/)).toBeInTheDocument()
    unmount()
    render(<Pantalla consultar={async () => ({ tipo: 'cantidad', cantidad: 1, empresa: 'San Javucho' })} guardar={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText(/1 producto queda bajo el margen mínimo en San Javucho/)).toBeInTheDocument()
  })
})

describe('cambio de empresa activa con el aviso abierto (Principio VIII)', () => {
  it('lo cierra con aviso y no guarda con datos de la empresa anterior', async () => {
    const guardar = vi.fn()
    render(<Pantalla consultar={async () => FILAS} guardar={guardar} />)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    act(() => avisarCambioEmpresaActiva())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByText(AVISO_EMPRESA_CAMBIADA)).toBeInTheDocument()
    expect(await screen.findByText('corta')).toBeInTheDocument()
    expect(guardar).not.toHaveBeenCalled()
  })

  it('si cambia la empresa mientras se consulta, no guarda ni abre el aviso', async () => {
    const guardar = vi.fn()
    let responder: (contenido: ContenidoAviso | null) => void = () => undefined
    render(<Pantalla consultar={() => new Promise((resolver) => { responder = resolver })} guardar={guardar} />)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    act(() => avisarCambioEmpresaActiva())
    await act(async () => responder(null))
    expect(await screen.findByText('corta')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText(AVISO_EMPRESA_CAMBIADA)).toBeInTheDocument()
    expect(guardar).not.toHaveBeenCalled()
  })

  it('cambiar el contexto (otra empresa en la ruta) también lo cierra', async () => {
    const guardar = vi.fn()
    const { rerender } = render(<Pantalla contexto="emp-1" consultar={async () => FILAS} guardar={guardar} />)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    rerender(<Pantalla contexto="emp-2" consultar={async () => FILAS} guardar={guardar} />)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(guardar).not.toHaveBeenCalled()
  })

  it('el aviso de cierre se puede descartar', async () => {
    render(<Pantalla consultar={async () => FILAS} guardar={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await screen.findByRole('dialog')
    act(() => avisarCambioEmpresaActiva())
    fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Cerrar' }))
    expect(screen.queryByText(AVISO_EMPRESA_CAMBIADA)).not.toBeInTheDocument()
  })
})
