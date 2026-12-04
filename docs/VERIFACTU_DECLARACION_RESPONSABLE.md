# Borrador de declaración responsable del sistema informático de facturación

> **BORRADOR — NO FIRMADO.** Plantilla con los datos técnicos reales de la versión implementada. Los campos marcados
> con `[PENDIENTE]` los debe completar el productor. Antes de firmarla hay que comprobar que se cumplen todos los
> requisitos del RD 1007/2023 y de la Orden HAC/1177/2024. Este documento **no** acredita certificación ni
> homologación: en VERI*FACTU no existe homologación previa; la responsabilidad es del productor.

## 1. Identificación del sistema informático

| Campo | Valor |
|---|---|
| Nombre (NombreSistemaInformatico) | Autonomo |
| Código identificador (IdSistemaInformatico) | AU |
| Versión | 1.0.0 |
| Tipo de uso | Multi-obligado tributario (`TipoUsoPosibleMultiOT = S`); no exclusivo VERI*FACTU (`TipoUsoPosibleSoloVerifactu = N`) |
| Número de instalación | uno por empresa (`empresas.vf_numero_instalacion`) |
| Componentes | Aplicación web Next.js 15 (Netlify), base de datos PostgreSQL (Supabase), función programada de remisión |

## 2. Identificación del productor

| Campo | Valor |
|---|---|
| Nombre o razón social | `[PENDIENTE]` (variable `VERIFACTU_PRODUCTOR_NOMBRE`) |
| NIF | `[PENDIENTE]` (variable `VERIFACTU_PRODUCTOR_NIF`) |
| Dirección | `[PENDIENTE]` |

## 3. Funcionalidades implementadas (versión 1.0.0)

- Registros de facturación de **alta** y de **anulación** con huella SHA-256 según «Especificaciones de la huella» v0.1.2,
  encadenados por obligado tributario y entorno; fecha/hora con huso de Europa/Madrid.
- Inalterabilidad: los registros no pueden borrarse ni modificarse (salvo campos de estado de remisión); el XML se fija
  en el primer envío; historial de estados sin borrado.
- Trazabilidad: historial de cada comunicación con la AEAT (petición y respuesta completas, CSV, códigos de error).
- Remisión VERI*FACTU por servicio web SOAP con certificado electrónico (mTLS), XML validado contra los XSD
  oficiales, control de flujo, reintentos persistentes, tratamiento de duplicados y subsanación.
- QR tributario con la URL oficial de cotejo (`ValidarQR` / `ValidarQRNoVerifactu`).
- Verificación de integridad de la cadena y exportación de registros (JSON/CSV).

## 4. Limitaciones conocidas

- **Modo NO VERI*FACTU incompleto**: no implementa la firma electrónica XAdES de los registros ni el registro de
  eventos exigidos para ese modo. Hasta que se implemente, el sistema solo debería usarse en modalidad VERI*FACTU.
- No probado aún contra el entorno de pruebas de la AEAT con un certificado real (pendiente del certificado).
- Mapeo de tipos de operación a calificaciones AEAT documentado como supuesto (ver `VERIFACTU.md` §7).
- Facturas simplificadas (F2) y rectificativas por sustitución no están contempladas.

## 5. Declaración

`[PENDIENTE — texto del modelo oficial de la Orden HAC/1177/2024, a completar y firmar por el productor una vez
verificado el cumplimiento]`

Fecha: `[PENDIENTE]` · Firma: `[PENDIENTE]`
