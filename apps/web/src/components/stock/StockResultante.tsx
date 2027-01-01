import { useEffect, useState } from 'react'
import { Alert, Box, Button, Card, CardContent, Stack, Typography } from '@mui/material'
import { listarStockEnTodosLosDepositos, type DepositoOpcion } from '../../lib/depositos'

export type LineaResultante = { productoId: string; nombre: string; cantidad: number }

type Props = {
  lineas: LineaResultante[]
  depositos: DepositoOpcion[]
  destinoId: string | null
  // Cambia cuando hay que volver a leer el stock (un ingreso registrado o un cambio de tienda).
  revision: number
}

type Stock = { clave: string; filas: { producto_id: string; deposito_id: string; cantidad: number }[] }

// Panel «Stock resultante» del prototipo: cómo queda el stock de cada producto cargado, por depósito y en total. Es solo
// una vista previa: la que mueve el stock es la RPC.
export function StockResultante({ lineas, depositos, destinoId, revision }: Props) {
  const ids = [...new Set(lineas.map((linea) => linea.productoId))].sort().join(',')
  const clave = `${ids}#${revision}`
  const [stock, setStock] = useState<Stock | null>(null)
  const [errorEn, setErrorEn] = useState<string | null>(null)
  const [reintento, setReintento] = useState(0)

  useEffect(() => {
    let vigente = true
    if (ids === '') return
    setErrorEn(null)
    listarStockEnTodosLosDepositos(ids.split(','))
      .then((filas) => { if (vigente) setStock({ clave, filas }) })
      .catch((error) => {
        console.error('No pudimos cargar el stock actual.', error)
        if (vigente) setErrorEn(clave)
      })
    return () => { vigente = false }
  }, [ids, clave, reintento])

  const vigente = stock?.clave === clave ? stock : null
  // Un producto cargado en dos líneas se muestra una sola vez, con las cantidades sumadas.
  const porProducto = new Map<string, LineaResultante>()
  for (const linea of lineas) {
    const previa = porProducto.get(linea.productoId)
    porProducto.set(linea.productoId, previa ? { ...previa, cantidad: previa.cantidad + linea.cantidad } : linea)
  }

  return (
    <Card variant="outlined" component="section" aria-label="Stock resultante">
      <CardContent>
        <Typography variant="t3" component="h2" sx={{ mb: 1 }}>Stock resultante</Typography>
        {ids === '' ? (
          <Typography variant="s" color="text.secondary">Elegí un producto para ver cómo queda su stock.</Typography>
        ) : errorEn === clave ? (
          <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => setReintento((valor) => valor + 1)}>Reintentar</Button>}>
            No pudimos cargar el stock actual.
          </Alert>
        ) : vigente === null ? (
          <Typography variant="s" color="text.secondary">Cargando stock…</Typography>
        ) : (
          <Stack>
            {[...porProducto.values()].map((linea) => {
              const filas = vigente.filas.filter((fila) => fila.producto_id === linea.productoId)
              const total = filas.reduce((suma, fila) => suma + fila.cantidad, 0)
              const conCambio = (actual: number) => `${actual} → ${actual + linea.cantidad}`
              return (
                <Box key={linea.productoId} sx={{ py: 1.25, borderBottom: 1, borderColor: 'divider' }}>
                  <Typography variant="b" component="p" sx={{ fontWeight: 600 }}>{linea.nombre}</Typography>
                  <Typography variant="s" component="p">
                    {depositos.map((deposito) => {
                      const actual = filas.find((fila) => fila.deposito_id === deposito.id)?.cantidad ?? 0
                      return `${deposito.nombre} ${deposito.id === destinoId ? conCambio(actual) : actual}`
                    }).join(' · ')}
                  </Typography>
                  <Typography variant="xs" component="p">{`Total ${conCambio(total)}`}</Typography>
                </Box>
              )
            })}
          </Stack>
        )}
      </CardContent>
    </Card>
  )
}
