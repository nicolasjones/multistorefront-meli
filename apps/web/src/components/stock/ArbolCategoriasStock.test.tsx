import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ArbolCategoriasStock } from './ArbolCategoriasStock'
import type { NodoCategoriaStock } from '../../lib/stockCategorias'

const nodo = (extra: Partial<NodoCategoriaStock>): NodoCategoriaStock => ({
  categoria_id: 'c-1', padre_id: null, nombre: 'Consolas', posicion: 1, nivel: 1, productos: 3, stock: 14, reservado: 2, disponible: 12,
  a_reponer: 2, vendidas: null, fuera_de_tienda: 0, ...extra,
})

const NODOS: NodoCategoriaStock[] = [
  nodo({}),
  nodo({ categoria_id: 'c-2', padre_id: 'c-1', nombre: 'Sony', nivel: 2, productos: 2, stock: 4, reservado: 0, disponible: 4, a_reponer: 0 }),
  nodo({ categoria_id: null, nombre: 'Sin categoría', posicion: 99, productos: 1, stock: 20, reservado: 0, disponible: 20, a_reponer: 0 }),
]

const productos = (n: number, desde = 0) => Array.from({ length: n }, (_, i) => ({ id: `p-${desde + i}`, nombre: `Producto ${desde + i}` }))

function montar(cargarProductos = vi.fn().mockResolvedValue({ filas: productos(2), total: 2 }), extra: Partial<Parameters<typeof ArbolCategoriasStock<{ id: string; nombre: string }>>[0]> = {}) {
  render(
    <ArbolCategoriasStock<{ id: string; nombre: string }>
      nodos={NODOS}
      cargando={false}
      hayError={false}
      onReintentar={vi.fn()}
      claveRecarga="a"
      cargarProductos={cargarProductos}
      renderProductos={(filas) => <ul>{filas.map((f) => <li key={f.id}>{f.nombre}</li>)}</ul>}
      {...extra}
    />,
  )
  return cargarProductos
}

describe('ArbolCategoriasStock', () => {
  it('muestra las sumas de la rama, lo que hay para reponer y «Sin categoría» como una rama más', () => {
    montar()
    const raiz = screen.getByRole('button', { name: /Consolas/ })
    expect(raiz).toHaveTextContent('3 productos')
    expect(raiz).toHaveTextContent('Stock 14')
    expect(raiz).toHaveTextContent('Reservado 2')
    expect(raiz).toHaveTextContent('Disponible 12')
    expect(raiz).toHaveTextContent('2 a reponer')
    expect(screen.getByRole('button', { name: /Sin categoría/ })).toHaveTextContent('Stock 20')
  })

  it('abre y cierra una categoría con subcategorías y pide los productos de una hoja', async () => {
    const cargar = montar()
    const raiz = screen.getByRole('button', { name: /Consolas/ })
    expect(raiz).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(raiz)
    expect(raiz).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(screen.getByRole('button', { name: /Sony/ }))
    expect(await screen.findByText('Producto 0')).toBeInTheDocument()
    expect(cargar).toHaveBeenCalledWith('c-2', 0, 25)
    fireEvent.click(raiz)
    await waitFor(() => expect(screen.queryByText('Producto 0')).not.toBeInTheDocument())
  })

  it('«Sin categoría» pide sus productos con categoría nula', async () => {
    const cargar = montar()
    fireEvent.click(screen.getByRole('button', { name: /Sin categoría/ }))
    await screen.findByText('Producto 0')
    expect(cargar).toHaveBeenCalledWith(null, 0, 25)
  })

  it('suma tandas con «Cargar más» sin perder lo ya mostrado', async () => {
    const cargar = vi.fn()
      .mockResolvedValueOnce({ filas: productos(2), total: 3 })
      .mockResolvedValueOnce({ filas: productos(1, 2), total: 3 })
    montar(cargar)
    fireEvent.click(screen.getByRole('button', { name: /Sin categoría/ }))
    await screen.findByText('Producto 1')
    fireEvent.click(await screen.findByRole('button', { name: /Cargar más/ }))
    await screen.findByText('Producto 2')
    expect(screen.getByText('Producto 0')).toBeInTheDocument()
    expect(cargar).toHaveBeenLastCalledWith(null, 2, 25)
  })

  it('un error en la primera tanda ofrece reintentar', async () => {
    const cargar = vi.fn().mockRejectedValueOnce(new Error('falla')).mockResolvedValueOnce({ filas: productos(1), total: 1 })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    montar(cargar)
    fireEvent.click(screen.getByRole('button', { name: /Sin categoría/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('Producto 0')).toBeInTheDocument()
  })

  it('una categoría sin productos con los filtros lo dice', async () => {
    montar(vi.fn().mockResolvedValue({ filas: [], total: 0 }))
    fireEvent.click(screen.getByRole('button', { name: /Sin categoría/ }))
    expect(await screen.findByText(/no tiene productos con los filtros elegidos/)).toBeInTheDocument()
  })

  it('avisa cuántos productos quedan fuera de la tienda y muestra las vendidas del período', () => {
    render(
      <ArbolCategoriasStock<{ id: string }>
        nodos={NODOS.map((n) => ({ ...n, fuera_de_tienda: 2, vendidas: 7 }))}
        cargando={false} hayError={false} onReintentar={vi.fn()} claveRecarga="a" etiquetaVendidas="Vendidas"
        cargarProductos={vi.fn()} renderProductos={() => null}
      />,
    )
    expect(screen.getByText(/2 productos de esta tienda quedan fuera/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Consolas/ })).toHaveTextContent('Vendidas 7')
  })

  it('con error de las categorías ofrece reintentar y sin productos muestra el estado vacío', () => {
    const reintentar = vi.fn()
    const { rerender } = render(
      <ArbolCategoriasStock<{ id: string }> nodos={null} cargando={false} hayError onReintentar={reintentar} claveRecarga="a"
        cargarProductos={vi.fn()} renderProductos={() => null} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(reintentar).toHaveBeenCalled()
    rerender(
      <ArbolCategoriasStock<{ id: string }> nodos={[nodo({ categoria_id: null, productos: 0 })]} cargando={false} hayError={false}
        onReintentar={reintentar} claveRecarga="a" cargarProductos={vi.fn()} renderProductos={() => null} />,
    )
    expect(screen.getByText('No hay productos para mostrar por categoría.')).toBeInTheDocument()
  })
})
