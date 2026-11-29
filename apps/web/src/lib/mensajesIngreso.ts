// Mensajes de ingreso compartidos entre el panel (`authProvider`) y la tienda (`tiendaCuenta`). Viven aparte para que la
// tienda no importe `authProvider` (que trae supabase-js) solo por un texto (MSF-1002).
export const mensajeIngresoBloqueado =
  'Demasiados intentos. Esperá unos minutos antes de volver a intentar.'
