import { createClient } from 'npm:@supabase/supabase-js@2'
import { manejar, SALTOS_PROXY_CONFIABLES, type Deps } from './handler.ts'

// Adaptador explícito. `verify_jwt = false` en `supabase/config.toml`: la función valida sola la sesión (subir/borrar), la
// admite opcional (firmar) o exige la service-role o un Administrador (barrer). La service-role vive solo acá (servidor).
const BUCKET = 'opiniones-fotos'
const saltosProxy = (() => {
  const bruto = (Deno.env.get('SEGUIMIENTO_SALTOS_PROXY') ?? '').trim()
  const valor = Number(bruto)
  return bruto && Number.isInteger(valor) && valor >= 0 ? valor : SALTOS_PROXY_CONFIABLES
})()

Deno.serve((req) => {
  const url = Deno.env.get('SUPABASE_URL')!
  const claveServicio = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const admin = createClient(url, claveServicio, { auth: { autoRefreshToken: false, persistSession: false } })
  const almacen = admin.storage.from(BUCKET)

  // Lista recursiva (Storage lista una carpeta por vez); las carpetas vienen con `id` nulo.
  const listar = async (prefijo: string): Promise<string[]> => {
    const salida: string[] = []
    const pendientes = [prefijo.replace(/\/$/, '')]
    while (pendientes.length) {
      const carpeta = pendientes.pop()!
      for (let offset = 0; ; offset += 100) {
        const { data, error } = await almacen.list(carpeta, { limit: 100, offset })
        if (error) throw error
        for (const e of data ?? []) {
          const ruta = carpeta ? `${carpeta}/${e.name}` : e.name
          if (e.id === null) pendientes.push(ruta)
          else salida.push(ruta)
        }
        if ((data?.length ?? 0) < 100) break
      }
    }
    return salida
  }

  const deps: Deps = {
    sal: Deno.env.get('SEGUIMIENTO_IP_SALT'),
    saltosProxy,
    claveServicio,
    usuarioDe: async (jwt) => {
      const { data, error } = await admin.auth.getUser(jwt)
      return error ? null : data.user?.id ?? null
    },
    rpcUsuario: async (jwt, nombre, args) => {
      const cliente = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
        auth: { autoRefreshToken: false, persistSession: false },
        global: { headers: { Authorization: `Bearer ${jwt}` } },
      })
      const { data, error } = await cliente.schema('publico').rpc(nombre, args)
      return { data, error }
    },
    rpcServicio: async (nombre, args) => {
      const { data, error } = await admin.rpc(nombre, args)
      return { data, error }
    },
    almacen: {
      subir: async (ruta, bytes, contentType) => {
        const { error } = await almacen.upload(ruta, bytes, { contentType, upsert: false, cacheControl: '60' })
        return error
      },
      borrar: async (rutas) => {
        const { error } = await almacen.remove(rutas)
        return error
      },
      listar,
      firmar: async (ruta, segundos) => {
        const { data, error } = await almacen.createSignedUrl(ruta, segundos)
        return error ? null : data.signedUrl
      },
    },
  }
  return manejar(req, deps)
})
