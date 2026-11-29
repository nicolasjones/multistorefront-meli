---
owner: tecnico
sources:
  - supabase/migrations/20270516000000_indices_redundantes_y_uso_acumulado.sql
  - supabase/migrations/20270516000100_exportacion_total_lista_blanca_y_keyset.sql
  - supabase/migrations/20270516000300_pipeline_avisos_equidad_por_organizacion.sql
  - supabase/migrations/20270516000400_resumen_semanal_a_dominio.sql
---

# Lote 101: qué quedó hecho y qué no, por ticket

El PR #1234 (lote 101, «analítica, rendimiento y hardening») prometía en su descripción una tabla TOTAL/PARCIAL por ticket que no
llegó a incluir. Esta página la deja en el repo, con la lectura de la revisión QA contra la evidencia. **Ningún ticket PARCIAL debe cerrarse
como TOTAL**; lo pendiente de cada uno está en la última columna.

| Ticket | Alcance | Estado | Qué falta (no hecho) |
|---|---|---|---|
| MSF-817 (exportación total) | Lista blanca por columna, keyset, CSV con número con signo, flow con tope de lease, vencimiento de ZIP a 7 días | **PARCIAL** | Aislamiento con un worker real de otra organización (el CI no puede iniciar sesión como `worker_<org>`): hay que probarlo en DEV con un `worker_<org>` real |
| MSF-849 (panel claro/oscuro) | Precarga y tema del panel | **PARCIAL** | Captura o prueba visual en ambos modos; el resto del panel sin migrar |
| MSF-919 (insert lento de 3,8 s) | Método de medición | **PARCIAL** | El insert de 3,8 s no se reproduce: solo queda el método para medirlo |
| MSF-1002 (LCP) | Precarga de chunks y prioridad de carga | **PARCIAL** | Sin LCP medido antes y después |
| MSF-949 / MSF-761 (Superset) | Importador, verificador de CSV y runbook | **PARCIAL** | Verificación en un Superset real; hoy solo runbook y pruebas estructurales |
| MSF-920 (índices redundantes) | 32 índices retirados, detector y telemetría de uso | **PARCIAL** | La decisión sobre índices «sin uso» necesita un ciclo real de uso en DEV. La telemetría diaria (flow `registrar-uso-indices`, lote 111) existe en el repo pero **no está desplegada** hasta que se publique el flow |
| MSF-840 (equidad del pipeline de avisos) | Reclamo por rondas entre organizaciones, medido | **PARCIAL** | Prioridad por tipo de evento y equidad por destino dentro de una organización (fuera de alcance, ver `docs/api-publica.md`) |
| MSF-921 (tablas a `dominio`) | `resumen_semanal_config` y `resumen_semanal_envios` movidas | **PARCIAL** | Las otras 3 tablas de negocio quedan documentadas en `docs/higiene-base-datos.md`, no migradas |

Los menores de las revisiones del #1234 se corrigieron en el lote 111 (ver `docs/exportacion-total.md`, `docs/api-publica.md` y
`docs/higiene-base-datos.md`).
