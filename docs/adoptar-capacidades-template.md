---
owner: plataforma
sources:
  - template-capabilities.json
  - scripts/verificar-versiones-capacidades.mjs
---

# Adoptar capacidades del template

El archivo `template-capabilities.json` es el catálogo de contratos genéricos
que publica el template. Cada producto derivado conserva su propio
`template-adoption.json`, con la versión validada de cada capacidad.

## Reglas del catálogo

- Cada capacidad tiene un identificador estable, una versión SemVer, un título
  y las rutas de implementación que cubre.
- No se borran capacidades ya publicadas. Para retirar una, marcarla como
  obsoleta en el catálogo y mantener su historial.
- Si cambia una ruta cubierta, incrementar la versión de esa capacidad. El CI
  ejecuta `pnpm template:capabilities:check` para exigirlo.
- Las rutas deben ser las que un derivado necesita para que la capacidad funcione: todo import relativo de las Edge Functions
  listadas y toda migración que ellas llamen. La prueba `pnpm test:template:adoption` falla si una ruta del catálogo no existe
  o si un import relativo queda sin cubrir; una ruta omitida no exige subir la versión y el derivado no la recibe.
- Las rutas del catálogo no pueden salir de la raíz del repo: `pnpm test:template:adoption` rechaza `..` (con `/` o `\`), barra inicial, esquema
  (`file:`, `http:`) y codificación porcentual (`%2e%2e/x`).
- **`public.tiene_feature_publica(text)` no pertenece a ninguna capacidad** (decisión tomada, delegada): la crea la migración base del panel de
  funcionalidades (`20260910130000_panel_de_funcionalidades.sql`), que toda instancia ya tiene. Las capacidades que la llaman (`chat-companion-mechanism`,
  `mcp-server-mechanism` y `document-rag-mechanism`, vía sus funciones) la dan por existente, igual que `private.organizacion_id()`.
  Alternativa descartada: sumar esa migración a una capacidad, que la copiaría dos veces en un derivado que ya trae el panel.
- Un producto nuevo recibe el manifiesto vigente y ajusta `product` al nombre
  propio antes de empezar su dominio.
- Tras validar una adopción en el producto, actualizar su versión en el
  manifiesto. Si no corresponde al producto, marcar `not-applicable` con un
  motivo. Si se pospone, marcar `deferred` con un motivo; seguirá apareciendo
  como pendiente.

## Verificación

En este repositorio (el template) corre `pnpm template:capabilities:check` (`scripts/verificar-versiones-capacidades.mjs`) y su prueba
`pnpm test:template:adoption`. `template-adoption.json`, `pnpm template:adoption:check` y el workflow `Verificar adopción del template`
que describe el resto de la página son del producto derivado: no existen en este repositorio y no se pudieron verificar aquí.

`pnpm template:adoption:check` compara identificadores y SemVer. No compara
commits: una capacidad integrada por reconciliación cuenta como adoptada aunque
su código tenga otro historial Git.

El workflow `Verificar adopción del template` del producto descarga sólo el
catálogo, usando un token Fine-grained de lectura, y abre o actualiza una issue
cuando detecta capacidades nuevas, desactualizadas o postergadas. Cuando el
manifiesto queda al día, cierra esa issue. No modifica archivos ni integra
cambios automáticamente.

Configurar `TEMPLATE_READ_TOKEN` como secreto Actions del producto. El token
debe limitarse a `Contents: Read-only` del repositorio del template. Si falta,
el workflow abre o actualiza una issue con instrucciones antes de marcar la
ejecución como fallida. El seguimiento se identifica por título y no requiere
etiquetas preconfiguradas en el producto. El nombre
del repositorio puede configurarse con la variable Actions `TEMPLATE_REPOSITORY`;
por defecto es `nicolasjones/automation-platform-template`.

Las issues abiertas sólo informan trabajo pendiente. Cada adopción se entrega
en un PR del producto con sus validaciones funcionales, migraciones aditivas y
reconciliaciones documentadas.
