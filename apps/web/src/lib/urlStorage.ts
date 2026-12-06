// URL pública de un archivo de un bucket público de Storage: lo mismo que `getPublicUrl`, pero síncrono y sin cliente de
// supabase-js (MSF-1002). Módulo aparte y puro: no depende del cliente ni de sus simulaciones en las pruebas.
const URL_SUPABASE: string = import.meta.env.VITE_SUPABASE_URL || 'http://localhost:54321'

export function urlPublicaDeStorage(bucket: string, ruta: string): string {
  return `${URL_SUPABASE}/storage/v1/object/public/${bucket}/${ruta.split('/').map(encodeURIComponent).join('/')}`
}
