import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../components/stock/IngresoMercaderiaForm', () => ({
  IngresoMercaderiaForm: ({ revisionExterna }: { revisionExterna?: number }) => <p>Stock leído: {revisionExterna}</p>,
}))
vi.mock('../../components/stock/HistorialIngresos', () => ({
  HistorialIngresos: ({ onAnulado }: { onAnulado?: () => void }) => <button type="button" onClick={onAnulado}>Anular</button>,
}))
vi.mock('../../components/stock/ArchivoIngresos', () => ({ ArchivoIngresos: () => null }))
vi.mock('../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => null }))
vi.mock('./PestanasStock', () => ({ PestanasStock: () => null }))
vi.mock('../../hooks/useNivelSeccion', () => ({ useNivelSeccion: () => ({ nivel: 'edicion', isLoading: false }) }))

import { IngresosMercaderia } from './ingresos'

describe('IngresosMercaderia', () => {
  it('al anular un ingreso avisa al formulario que vuelva a leer el stock', () => {
    render(<MemoryRouter><IngresosMercaderia /></MemoryRouter>)
    expect(screen.getByText('Stock leído: 0')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Anular' }))
    expect(screen.getByText('Stock leído: 1')).toBeInTheDocument()
  })
})
