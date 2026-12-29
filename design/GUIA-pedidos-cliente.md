# Pedidos del cliente listos para especificar (29-dic-2026)

Guía de arranque para quien escriba las specs. Los requisitos y criterios de aceptación están en los
tickets; las pantallas, en `design/pantallas/`.

## Qué se especifica (solo esto)

| Orden | Épica | Historias | Pantallas | Estado del diseño |
|---|---|---|---|---|
| 1 | MSF-1070 Cotización por proveedor | MSF-1071 a 1073 | `CotizacionProveedor`, `Cotizacion`, `ProveedorFicha` | aprobado |
| 1 | MSF-1106 Stock y listado de productos | MSF-1107 a 1110 | `ProductosPorCategoria`, `Productos`, `Stock`, `IngresoMercaderia` | vista por categoría aprobada; filtro de stock y «Compra a nombre de» sin maqueta |
| 1 | MSF-1127 Control de publicaciones | MSF-1128 a 1131 | `MLControlPublicaciones` | dibujado, sin aprobación expresa |
| 2 | MSF-1074 Precio calculado | MSF-1075 a 1077 | `ProductoEditar` (tarjeta «Precio y costo»), `PreciosCalculados` | ficha aprobada; `PreciosCalculados` sin revisar |

MSF-1074 depende de MSF-1070 (tipos de dólar por proveedor). Las demás arrancan en paralelo, máximo 3.

Las otras épicas con «[Cliente]» en el título **no se especifican todavía**: falta trabajarlas.

## Decisiones ya tomadas

- Las vistas nuevas son adicionales: no se reemplaza ni se cambia ninguna vista actual, salvo sumar el selector.
- El dólar asignado a un proveedor se usa en todos los lugares donde corresponda (costo y venta).
- Los tipos de dólar se crean desde la pantalla; las cargas se guardan en el historial existente.
- El precio calculado va en la ficha del producto, sin pantalla aparte; margen sobre el costo.
- La integración con Mercado Libre se hace después: el control de publicaciones funciona con carga manual.

## Preguntas abiertas

No inventar la respuesta: usar el supuesto, y dejarlo escrito en el spec para confirmarlo.

| Pregunta | Supuesto |
|---|---|
| ¿Tipos de dólar compartidos entre empresas? | compartidos |
| ¿Un producto puede tener varios proveedores? | uno, como hoy |
| ¿Margen sobre costo o sobre venta? | sobre costo |
| ¿Cómo se relacionan las escalas x5, x10 y x50 con el precio calculado? La maqueta deja los números actuales de ejemplo | siguen cargándose a mano |
| ¿Qué es el «código web»? | sin definir: no crear el campo sin respuesta |
| ¿Los pedidos de la tienda toman stock? | no, como hoy |
| ¿«Suma stock» modifica el stock? | no, es una marca |
| ¿Hace falta un estado «Publicada»? | sin definir; sin él no se mide lo publicado |
| ¿Cuántas cuentas de Mercado Libre? | las ya conectadas en el sistema |

## Cómo trabajar

- Reglas del repo: `CLAUDE.md`, `docs/prototipos.md` (matriz pantalla↔criterios y fila «Empresa activa») y `docs/flujo-sdlc.md`.
- Rama base `dokploy`. Una épica = una spec = una rama `epic/MSF-N-<slug>`.
- **No mover los tickets a `Ready For Spec` ni a `Spec Approved`** si se trabaja a mano con otra herramienta: el SDLC automático los toma y habría dos trabajando sobre lo mismo.
