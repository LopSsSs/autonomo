# Auditoría de la huella Veri*factu (sin envío a la AEAT)

Alcance: solo la huella SHA-256 y el encadenamiento de `emitir_documento` (`supabase/migrations/0001_init.sql`, líneas 445-465)
y el QR. **No** hay firma XAdES, XML ni envío SOAP (decisión expresa). Fecha de la auditoría: 3-12-2026.

Fuentes consultadas (búsqueda web; no se pudo abrir el PDF completo desde esta sesión):
- AEAT, «Veri-Factu: especificaciones de la huella o hash de los registros» (v0.1.2) —
  <https://www.agenciatributaria.es/static_files/AEAT_Desarrolladores/EEDD/IVA/VERI-FACTU/Veri-Factu_especificaciones_huella_hash_registros.pdf>
- AEAT, FAQ «Huella o hash» — <https://sede.agenciatributaria.gob.es/Sede/iva/sistemas-informaticos-facturacion-verifactu/preguntas-frecuentes/huella-hash.html>
- Fiskaly, sobre retenciones e `ImporteTotal` — <https://workspace.fiskaly.com/countries/spain/faq/sign-es-verifactu-are-disbursements-and-withholdings-included-on-the-invoice-tot-21952002823708/>

## Lo que coincide

| Aspecto | Especificación | Implementación |
|---|---|---|
| Algoritmo | SHA-256, hexadecimal en mayúsculas (64 car.) | `upper(encode(digest(..., 'sha256'), 'hex'))` ✔ |
| Campos y orden (alta) | IDEmisorFactura, NumSerieFactura, FechaExpedicionFactura, TipoFactura, CuotaTotal, ImporteTotal, Huella, FechaHoraHusoGenRegistro | mismos 8, mismo orden ✔ |
| Formato de la cadena | pares `Campo=valor` unidos por `&`; campo ausente = `Campo=` | ✔ |
| Primer registro | `Huella=` vacío | `coalesce(v_prev,'')` ✔ |
| Fecha de expedición | `DD-MM-AAAA` | `to_char(v_fecha,'DD-MM-YYYY')` ✔ |
| Importes | los decimales/ceros finales no alteran el cálculo según la AEAT | `numeric(14,2)` redondeado a 2 ✔ |
| CuotaTotal | cuota repercutida + recargo de equivalencia | `cuota_iva + recargo_eq` ✔ |
| Encadenamiento | cada registro incluye la huella del anterior | cadena por empresa con bloqueo asesor (sin carreras) ✔ |
| Inmutabilidad | no se modifican registros emitidos | triggers de guarda + `audit_log` encadenado ✔ |
| Codificación | UTF-8 | BD en UTF-8 ✔ |
| URL del QR (parámetros) | `nif`, `numserie`, `fecha` (DD-MM-AAAA), `importe` | mismos 4 ✔ |

## Lo que hay que ajustar antes de producción

1. **[CORREGIDO el 4-12-2026 en la migración 0005]** **ImporteTotal resta el IRPF (error real).** `documentos.total = base + IVA + recargo − retención IRPF`
   (`recalcular_totales`, línea 310) y la huella usa `round(d.total, 2)`. En Veri*factu las retenciones de IRPF no se
   informan y el importe total es el de la factura **antes** de retención. Con una factura con retención, la huella
   (y el `importe` del QR) no coincidirá con la que recalcula la AEAT.
   *Arreglo*: usar `round(d.total + d.retencion_irpf, 2)` (= base + IVA + recargo) en huella y QR, mediante una
   migración nueva `0005`. Afecta solo a facturas emitidas **desde** entonces (las ya emitidas no se reescriben).
2. **Registros de anulación no existen.** El estado `anulada` no genera `RegistroAnulacion` (su huella usa otros campos:
   IDEmisorFacturaAnulada, NumSerieFacturaAnulada, FechaExpedicionFacturaAnulada, Huella, FechaHoraHusoGenRegistro) y
   debe entrar en la **misma cadena** que las altas. Hoy solo se encadenan altas.
3. **Zona horaria.** Se emite `…+00:00` (UTC). Es ISO 8601 válido, pero conviene usar el huso de Europa/Madrid
   (`+01:00`/`+02:00`) y guardar exactamente el mismo texto en el XML (ya se guarda en `fecha_hora_registro`).
   Confirmar con la especificación vigente y con el entorno de pruebas de la AEAT.
4. **QR.** Falta codificar los parámetros (`numserie` con caracteres especiales) y comprobar la presentación exigida
   (nivel de corrección M, 30-40 mm, texto «QR tributario» y leyenda «VERI*FACTU»). La URL de pruebas es distinta de
   la de producción (`prewww2.aeat.es`).
5. **Tipos de factura.** Solo se emiten `F1` (completa) y `R1` (rectificativa). Faltan `F2` (simplificada) y, en las
   rectificativas, `TipoRectificativa` (sustitución/diferencias) y la referencia a la factura rectificada en el XML.
6. **NIF del emisor.** Se normaliza con `upper(trim())` al crear la empresa, pero conviene validar formato y quitar
   guiones/espacios antes de usarlo en la huella.
7. **Fuera de la huella pero obligatorio para el envío**: cabecera del XML (obligado, representante), datos del sistema
   informático (productor, versión, nº de instalación), declaración responsable del software, XAdES, envío SOAP
   con certificado, control de reintentos y respuesta de la AEAT, y registro de eventos.
8. **Validación final.** Calcular el caso de prueba oficial del PDF de la AEAT (incluye cadena de entrada y hash
   esperado) contra `emitir_documento`. No se ha podido hacer en esta sesión; es el criterio de aceptación.

## Veredicto

Estructura, orden, separadores, formato de fecha, algoritmo y encadenamiento: correctos. Un defecto concreto
(ImporteTotal con retención) y las piezas que faltan para el envío real. No usar para emitir facturas reales con
Veri*factu hasta resolver los puntos 1, 2 y 8 y completar la capa XML/firma/envío.

## Fase 1 (4-12-2026) — migración 0007, aplicada en Supabase

- **Huella validada** con los 3 ejemplos oficiales del PDF AEAT v0.1.2 (alta, alta encadenada y anulación): coinciden en
  PostgreSQL y en `src/lib/verifactu/huella.ts` (`tests/verifactu/huella.test.ts`). Punto 8 resuelto.
- **Zona horaria** (punto 3): `FechaHoraHusoGenRegistro` en Europe/Madrid (`+01:00`/`+02:00`), probado en ambos cambios de hora.
- **QR** (punto 4), según «Detalle especificaciones técnicas código QR» v0.5.0 (10/12/2025):
  parámetros con «URL encoding» UTF-8; 34 mm (rango 30–40), nivel M, zona blanca ≥ 6 mm; arriba en la primera página;
  texto «QR tributario:» encima; frase «Factura verificable en la sede electrónica de la AEAT» solo en sistemas VERI*FACTU.
- **Modo del sistema**: `empresas.sif_modo` = `no_verifactu` por defecto (la app aún no remite registros) → URL
  `ValidarQRNoVerifactu` y sin la frase VERI*FACTU. `sif_entorno` elige producción o pruebas (`prewww2.aeat.es`).
- **NIF** (punto 6): normalizado y exigido de 9 caracteres; `NumSerieFactura` ASCII 32-126 y ≤ 60 caracteres.

Pendiente (fase 2): tabla append-only de registros (alta/anulación en la misma cadena), F2 y `TipoRectificativa`,
XML `SuministroLR.xsd`, y —con el certificado del titular— firma XAdES (no VERI*FACTU) o envío SOAP (VERI*FACTU).
