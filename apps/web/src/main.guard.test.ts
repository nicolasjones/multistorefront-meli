import { describe, expect, it } from 'vitest'
import main from './main.tsx?raw'

// FR-047 / SC-009: el visitante de la tienda no puede pagar el bundle del panel
// administrativo. Antes `main.tsx` importaba `App.tsx` (Refine, X Charts, Nango y ~55 pantallas)
// de forma estática: el chunk de entrada del front público era de 853 kB y, con «4G lento» y
// CPU ×4, el LCP de la home rondaba los 17 s. Este test falla si esa importación vuelve a ser
// estática.
// Las aserciones toleran espacios, saltos de línea y comillas: un reformateo no las rompe, pero quitar el `lazy`
// o volver a la importación estática sí.
describe('el panel no viaja en el bundle de la tienda (FR-047)', () => {
  it('el panel se carga de forma diferida', () => {
    expect(main).toMatch(/const\s+App\s*=\s*lazy\(\s*\(\)\s*=>\s*import\(\s*['"]\.\/App(\.tsx)?['"]\s*\)\s*,?\s*\)/)
  })

  it('no hay importación estática del panel', () => {
    expect(main).not.toMatch(/^\s*import\s+App\b[^\n]*from\s+['"]\.\/App(\.tsx)?['"]/m)
  })

  it('el panel se monta dentro de un Suspense con un fallback que no depende del tema', () => {
    expect(main).toMatch(/<Suspense\s+fallback=\{<div\b[^>]*role="status"[^>]*\/>\}\s*>\s*<App\s*\/>\s*<\/Suspense>/)
    expect(main).not.toMatch(/fallback=\{<Estado/)
  })

  // El mismo criterio para supabase-js (213 KB): la tienda no lo baja si el visitante no tiene sesión.
  it('el arranque no importa de forma estática nada que traiga supabase-js', () => {
    expect(main).not.toMatch(/^\s*import\b[^\n]*from\s+['"]\.\/lib\/(supabase|destinoActividad)['"]/m)
    expect(main).not.toMatch(/^\s*import\b[^\n]*from\s+['"]\.\/providers\/authProvider['"]/m)
    expect(main).toMatch(/import\(\s*['"]\.\/lib\/destinoActividad['"]\s*\)/)
    // El import diferido no puede dejar un rechazo sin manejar ni perder los eventos emitidos antes de que llegue el chunk.
    expect(main).toMatch(/import\(\s*['"]\.\/lib\/destinoActividad['"]\s*\)[\s\S]*?\.catch\(/)
    expect(main).toMatch(/esperarDestinoActividad\(\)/)
  })
})
