# VERI*FACTU en «Autónomo»: instalación, configuración, uso y pruebas

Versión del sistema informático: **Autonomo 1.0.0** (IdSistemaInformatico `AU`). Fecha: 4-12-2026.

> Este documento describe lo implementado. **No** afirma que el programa esté certificado ni que cumpla todos los
> requisitos legales: ver «Requisitos pendientes de verificar» y `VERIFACTU_DECLARACION_RESPONSABLE.md`.

## 1. Fuentes oficiales usadas

- Portal VERI*FACTU de la AEAT: <https://sede.agenciatributaria.gob.es/Sede/iva/sistemas-informaticos-facturacion-verifactu.html>
- Esquemas XSD y WSDL oficiales (copiados sin cambios en `tests/verifactu/xsd/`): `SuministroLR.xsd`,
  `SuministroInformacion.xsd`, `RespuestaSuministro.xsd`, `ConsultaLR.xsd`, `RespuestaConsultaLR.xsd`,
  `SistemaFacturacion.wsdl`.
- «Especificaciones de la huella o hash de los registros» v0.1.2.
- «Descripción de los servicios web» v1.0.3 (control de flujo, duplicados, subsanación, anulación).
- RD 1007/2023, RD 254/2025, Orden HAC/1177/2024, RDL 15/2025 (fechas de obligación vigentes hasta entonces: 1-1-2027
  sociedades, 1-7-2027 resto). El RDL 43/2026 (BOE 25-11-2026, DF 1.ª) modifica la DF 4.ª del RD 1007/2023 para que la fecha
  límite coincida con el último plazo del RD 238/2026; la prensa especializada lo sitúa en el **6-10-2028**. El texto operativo
  de esa disposición NO se ha podido leer literalmente aquí y el RDL estaba pendiente de convalidación el 6-12-2026:
  **verificar en el BOE antes de fiarse de cualquier fecha**. Esta app ya emite en VERI*FACTU; el aplazamiento solo
  retrasa la obligación, no la prohíbe.

## 2. Arquitectura

```
Editor «Emitir» ──► rpc emitir_documento (Postgres, transacción + bloqueo asesor por empresa)
                     ├─ numeración definitiva, congelación del documento
                     └─ _vf_nuevo_registro: registro de ALTA (huella SHA-256 encadenada) en vf_registros
                         estado = pendiente (VERI*FACTU) | sin_envio (NO VERI*FACTU)
        └─► POST /api/verifactu/enviar (envío inmediato, 8 s)
Netlify scheduled function verifactu-cola (cada minuto) ──► procesarCola
   vf_lote_tomar (token) → XML (xml.ts) → validación previa → SOAP mTLS (soap.ts) → leerRespuesta → vf_lote_resultado
```

- **Cola persistente**: los pendientes viven en `vf_registros`; no hay memoria de proceso. Un reinicio o un
  despliegue no pierde nada: la función programada retoma en el minuto siguiente.
- **Sin duplicados**: un registro bloqueado (`enviando`, 3 min) no se vuelve a tomar; un solo envío en vuelo por
  empresa y entorno; el XML de cada registro se fija en el primer intento y se reenvía idéntico; si la AEAT responde
  «duplicado» (3000) se adopta el estado que ya consta allí.
- **Control de flujo**: se respeta `TiempoEsperaEnvio` devuelto por la AEAT (60 s inicial) o 1 000 registros.
- **Reintentos**: errores de red, timeouts y SOAP Fault devuelven el registro a `pendiente` con espera exponencial
  `min(3600, 60·2^(intentos−1))` s. Nunca se marca «aceptado» sin respuesta válida de la AEAT.
- **Producción blindada**: `procesarLote` lanza un error si el entorno es producción y el transporte no es el HTTPS
  real (las respuestas simuladas solo existen en `tests/`).
- **Entornos separados**: cada empresa tiene `sif_entorno` (`produccion`/`pruebas`); cada registro guarda su entorno,
  y las cadenas de huellas son independientes por entorno. El QR usa `www2.agenciatributaria.gob.es` o
  `prewww2.aeat.es` según el entorno.

## 3. Cambios en base de datos (migraciones aplicadas, sin borrar datos)

| Migración | Contenido |
|---|---|
| `0008_verifactu_registros` | `vf_registros`, `vf_registro_eventos`, `vf_envios`, `vf_estado_flujo`, `vf_certificados`, `vf_worker`; RLS; triggers de inmutabilidad (sin `DELETE`/`TRUNCATE`; el XML se fija una vez); historial automático de estados; funciones de cadena; `empresas.vf_numero_instalacion`; reflejo de las 14 facturas históricas como `sin_envio` (no se reescriben) |
| `0009_verifactu_emision` | `_emitir_core` crea el registro de alta; `anular_factura` (registro de anulación encadenado); `vf_verificar_cadena`; 303/347/regla 70 % y vistas excluyen anuladas |
| `0010_verifactu_cola` | `vf_subsanar`, `vf_reintentar_ya`, `vf_configurar`, certificados (`vf_certificado_guardar/info/borrar`), RPC del trabajador con token (`vf_lote_tomar`, `vf_lote_resultado`, `vf_certificado_cifrado`) |

## 4. Configuración del servidor (Netlify → Site configuration → Environment variables)

| Variable | Qué es | Estado |
|---|---|---|
| `VERIFACTU_WORKER_TOKEN` | secreto del trabajador de la cola (la BD solo guarda su SHA-256 en `vf_worker`) | generado en `.env.local`; **copiar a Netlify** |
| `VERIFACTU_CLAVE_CERT` | clave AES-256-GCM (32 bytes base64) con la que se cifran los certificados | generado en `.env.local`; **copiar a Netlify**. Si se pierde, hay que volver a subir el certificado |
| `VERIFACTU_PRODUCTOR_NIF` | NIF del productor del software (va en `SistemaInformatico`) | **falta** (lo aporta David) |
| `VERIFACTU_PRODUCTOR_NOMBRE` | nombre o razón social del productor | **falta** |

Sin las dos últimas, la validación previa del XML falla y **no se envía nada** (los registros quedan pendientes).
Marcar las variables como «secret» en Netlify y no compartirlas.

## 5. Uso

1. **Ajustes → VERI*FACTU → Certificado**: subir el `.p12/.pfx` del titular (o de un apoderado) con su contraseña.
   La contraseña no se guarda; el certificado se guarda cifrado.
2. **Modo y entorno**: empezar con *VERI*FACTU + Pruebas de la AEAT* y usar **Probar conexión** (consulta de solo
   lectura). Las facturas emitidas en pruebas no tienen validez fiscal: usarlo solo con datos de prueba.
3. Pasar a *Producción* cuando la prueba sea correcta. Una vez remitidas facturas en producción no se puede volver a
   NO VERI*FACTU hasta el ejercicio siguiente.
4. **Emitir**: igual que siempre, un clic. El visor de la factura muestra el estado (Pendiente de envío → Aceptada /
   Aceptada con errores / Rechazada), el CSV, el historial de comunicaciones y los botones *Reintentar ahora*,
   *Subsanar* y *Anular factura*.
5. **Errores en importes o datos** → factura **rectificativa** (R1 por diferencias). **Factura expedida por error** →
   *Anular factura* (registro de anulación; la factura no se borra).
6. **Integridad y conservación**: Ajustes → VERI*FACTU → *Verificar cadena*, *Exportar registros (JSON/CSV)*.

## 6. Pruebas (las 20 obligatorias)

Ejecutar: `npx vitest run` (330 tests, todos en verde el 4-12-2026) y `npx tsc --noEmit` (sin errores).
Las pruebas de BD se hicieron en la base real **dentro de una transacción que se revierte** (no dejan datos).

| # | Prueba | Dónde | Resultado |
|---|---|---|---|
| 1 | Crear y modificar borrador | ensayo BD (borrador editable, sin registro VF) | OK |
| 2 | Emitir factura normal | ensayo BD `emitir_documento` → alta pendiente | OK |
| 3 | Numeración correlativa | ensayo BD (series + bloqueo) | OK |
| 4 | HASH | `huella.test.ts` (vectores AEAT) + `vf_verificar_cadena` | OK |
| 5 | Encadenamiento | `vf_verificar_cadena`: 16 registros, cadena correcta | OK |
| 6 | PDF | generación de muestras PDF VF / NO VF | OK |
| 7 | QR | URL oficial `ValidarQR` / `ValidarQRNoVerifactu` por entorno | OK |
| 8 | Pérdida de conexión | `remision.test.ts` (ECONNRESET) + ensayo BD ETIMEDOUT | OK |
| 9 | Reintentos | ensayo BD: pendiente con espera 1 min, retoma correcta | OK |
| 10 | Aceptada (simulada) | `remision.test.ts` | OK |
| 11 | Aceptada con errores | `remision.test.ts` | OK |
| 12 | Rechazada | `remision.test.ts` + ensayo BD (código 1100) | OK |
| 13 | Sin duplicados | duplicado 3000 → estado AEAT; lote en vuelo no se retoma; XML reutilizado | OK |
| 14 | Rectificativa | `xsd.test.ts` (R1 + FacturasRectificadas válida contra XSD) | OK |
| 15 | Anulación | ensayo BD `anular_factura` + `xsd.test.ts` (RegistroAnulacion) | OK |
| 16 | Reinicio con pendientes | la cola está en BD; test «reintento tras reinicio» reutiliza el XML fijado | OK |
| 17 | Recuperación de pendientes | ensayo BD: `vf_lote_tomar` retoma tras caducar el bloqueo | OK |
| 18 | Emitida no modificable | triggers de guarda (UPDATE/DELETE rechazados) | OK |
| 19 | Exportación | botón JSON/CSV (`verifactu-ajustes.tsx`) | compilado; pendiente de prueba manual con sesión |
| 20 | Integridad de toda la cadena | `vf_verificar_cadena` en histórico (14/14) y tras emitir+anular | OK |

Las respuestas simuladas siguen `RespuestaSuministro.xsd` (validadas en `xsd.test.ts`) y solo existen en `tests/`.

**No probado aún**: envío real al entorno de pruebas de la AEAT. Requiere el certificado de David y los datos del
productor (ver §4). La conexión TLS con `prewww1.aeat.es` y `www1.agenciatributaria.gob.es` sí está comprobada.

## 7. Requisitos pendientes de verificar

- Fechas de obligación vigentes en el BOE (posibles aplazamientos).
- Declaración responsable firmada por el productor con sus datos reales (plantilla en
  `VERIFACTU_DECLARACION_RESPONSABLE.md`).
- Mapeo de tipos de operación a claves AEAT (S1/S2/N1/N2/E1, ClaveRegimen 01): revisar con un asesor para los casos
  reales de David (intracomunitarias, inversión del sujeto pasivo, exenciones).
- Leyenda «Factura verificable en la sede electrónica de la AEAT» y QR en el PDF: comprobar con el lector oficial.
- Modo NO VERI*FACTU: exige además firma electrónica XAdES de los registros y registro de eventos; **no
  implementado** (por eso se recomienda el modo VERI*FACTU).

## Ampliación 05-12 (sala autonomo-pro) — en LOCAL, sin desplegar
- **F2 (simplificada) y R5 (rectificativa de simplificada):**
  - Sin bloque `Destinatarios`, según `SuministroInformacion.xsd` (`ClaveTipoFacturaType`).
  - Validado contra el XSD oficial en `tests/verifactu/xsd.test.ts`.
  - Al emitir, el tipo lo decide `_emitir_core` (migración 0018): F2 si `es_simplificada`, y R5 si se rectifica una simplificada.
  - Límite: bloqueo por encima de 3.000 €; la interfaz avisa por encima de 400 € IVA incluido (art. 4 RD 1619/2012).
- **Rectificativa por sustitución (`TipoRectificativa` = S):**
  - Envía `ImporteRectificacion` (`BaseRectificada` / `CuotaRectificada` / `CuotaRecargoRectificado`, `DesgloseRectificacionType`) con los importes de la factura original.
  - Sin esos importes no se genera el XML.
  - Por defecto sigue siendo I (diferencias).
- **Productor del SIF:**
  - En producción, `VERIFACTU_PRODUCTOR_NIF` tiene que superar el dígito de control y `VERIFACTU_PRODUCTOR_NOMBRE` es obligatorio. Si no, el lote no se remite (`problemasProductor`).
  - El NIF nunca aparece en los mensajes.
- **NO VERI*FACTU en producción:**
  - Ajustes muestra un aviso: esa modalidad exige firmar cada registro con XAdES, y la app **aún no lo implementa**, así que no cumple todos los requisitos.
- **Respuestas de la AEAT:**
  - Una respuesta con `<!DOCTYPE`/`<!ENTITY` se rechaza.
  - Las referencias numéricas fuera de rango ya no rompen el lector.
- **Pendiente:**
  - Probar F2/R5 y la sustitución en el entorno de PRUEBAS de la AEAT con un certificado real, tras aplicar la 0018.
  - Firma XAdES para NO VERI*FACTU.
  - Nada de esto acredita que el sistema esté homologado o certificado.
