import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

type Fila = { producto_id: string; nombre: string; cantidad: number }

const productos = (n: number, desde = 0): Fila[] =>
  Array.from({ length: n }, (_, i) => ({ producto_id: `p-${desde + i}`, nombre: `Producto ${desde + i}`, cantidad: 1 }))

const columnas = () => [
  { clave: 'producto', encabezado: 'Producto', render: (f: Fila) => f.nombre },
  { clave: 'stock', encabezado: 'Stock', render: (f: Fila) => f.cantidad, total: (n: NodoCategoriaStock) => `T${n.stock}` },
]

vi.mock('../../hooks/useImagenesProductos', () => ({ useImagenesProductos: () => new Map() }))

type Extra = Partial<Parameters<typeof ArbolCategoriasStock<Fila>>[0]>

const arbol = (extra: Extra) => (
  <ArbolCategoriasStock<Fila>
    etiqueta="Árbol" nodos={NODOS} cargando={false} hayError={false} onReintentar={vi.fn()} claveRecarga="a"
    columnas={columnas} cargarProductos={vi.fn().mockResolvedValue({ filas: productos(2), total: 2 })} {...extra}
  />
)

const fila = (nombre: RegExp) => screen.getByRole('button', { name: nombre })

describe('ArbolCategoriasStock', () => {
  it('es una sola tabla con los totales por columna y abre de arranque el primer camino', async () => {
    const cargar = vi.fn().mockResolvedValue({ filas: productos(1), total: 1 })
    render(arbol({ cargarProductos: cargar }))
    expect(screen.getAllByRole('table')).toHaveLength(1)
    expect(fila(/Consolas/)).toHaveAttribute('aria-expanded', 'true')
    expect(fila(/Sony/)).toHaveAttribute('aria-expanded', 'true')
    expect(fila(/Sin categoría/)).toHaveAttribute('aria-expanded', 'false')
    expect(fila(/Consolas/)).toHaveTextContent('· 3')
    expect(within(fila(/Consolas/).closest('tr') as HTMLElement).getByText('T14')).toBeInTheDocument()
    expect((await screen.findAllByText('Producto 0')).length).toBe(2)
    // Cada categoría pide solo sus productos directos: el padre (3, con 2 en la subcategoría) y la hoja.
    expect(cargar).toHaveBeenCalledWith('c-1', 0, 25)
    expect(cargar).toHaveBeenCalledWith('c-2', 0, 25)
    expect(cargar).toHaveBeenCalledTimes(2)
  })

  it('una categoría se cierra y vuelve a abrirse', async () => {
    render(arbol({}))
    await screen.findAllByText('Producto 0')
    fireEvent.click(fila(/Consolas/))
    expect(fila(/Consolas/)).toHaveAttribute('aria-expanded', 'false')
    await waitFor(() => expect(screen.queryByText('Producto 0')).not.toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /Sony/ })).not.toBeInTheDocument()
  })

  it('«Sin categoría» pide sus productos con categoría nula y «Cargar más» suma la tanda', async () => {
    const cargar = vi.fn()
      .mockResolvedValueOnce({ filas: productos(2), total: 3 })
      .mockResolvedValueOnce({ filas: productos(1, 2), total: 3 })
    render(arbol({ nodos: [NODOS[2]], cargarProductos: cargar }))
    await screen.findByText('Producto 1')
    expect(cargar).toHaveBeenCalledWith(null, 0, 25)
    fireEvent.click(await screen.findByRole('button', { name: /Cargar más/ }))
    await screen.findByText('Producto 2')
    expect(screen.getByText('Producto 0')).toBeInTheDocument()
    expect(cargar).toHaveBeenLastCalledWith(null, 2, 25)
  })

  it('agrega la columna de acciones y avisa las filas traídas', async () => {
    const onFilas = vi.fn()
    render(arbol({ nodos: [NODOS[2]], acciones: (f) => <button type="button">Mover {f.nombre}</button>, onFilas }))
    expect(await screen.findByRole('button', { name: 'Mover Producto 0' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Acciones' })).toBeInTheDocument()
    expect(onFilas).toHaveBeenCalledWith(productos(2))
  })

  it('un error en la primera tanda ofrece reintentar', async () => {
    const cargar = vi.fn().mockRejectedValueOnce(new Error('falla')).mockResolvedValueOnce({ filas: productos(1), total: 1 })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    render(arbol({ nodos: [NODOS[2]], cargarProductos: cargar }))
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('Producto 0')).toBeInTheDocument()
  })

  it('con error de las categorías ofrece reintentar; las ramas sin productos no se dibujan', () => {
    const reintentar = vi.fn()
    const { rerender } = render(arbol({ nodos: null, hayError: true, onReintentar: reintentar }))
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(reintentar).toHaveBeenCalled()
    rerender(arbol({ nodos: [nodo({ categoria_id: null, productos: 0 })] }))
    expect(screen.getByText('Sin resultados')).toBeInTheDocument()
  })
})
