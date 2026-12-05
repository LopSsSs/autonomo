"use client";
import * as React from "react";
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  Wifi,
} from "lucide-react";
import { Badge, Button, Card, ErrorBox, Field, Input, Modal, Select } from "@/components/glass";
import { useEmpresa, useSupabase } from "@/components/providers/empresa-provider";
import { hoyISO, nombreArchivoSeguro } from "@/lib/utils";

type EmpresaVf = {
  sif_modo?: string;
  sif_entorno?: string;
};

type CertInfo = {
  titular_nif: string | null;
  titular_nombre: string | null;
  emisor: string | null;
  numero_serie: string | null;
  valido_desde: string | null;
  valido_hasta: string | null;
  subido_at: string | null;
};

type ResultadoCadena = {
  entorno: string;
  registros: number;
  correcta: boolean;
  ultima_huella: string | null;
  errores: Array<{ seq: number; registro?: string; error: string }>;
  comprobado_at: string;
};

type EnvioResumen = {
  id: string;
  iniciado_at: string;
  entorno: string;
  registros: string[] | null;
  http_status: number | null;
  estado_envio: string | null;
  error: string | null;
};

type RegistroCsv = {
  seq: number;
  tipo: string;
  num_serie: string;
  fecha_expedicion: string;
  tipo_factura: string | null;
  cuota_total: string | null;
  importe_total: string | null;
  fecha_hora_huso: string;
  huella_anterior: string | null;
  huella: string;
  estado: string;
  csv: string | null;
  codigo_error: string | null;
  descripcion_error: string | null;
};

const PAGINA = 1000;
const TREINTA_DIAS_MS = 30 * 24 * 60 * 60 * 1000;

function fechaESLocal(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function fechaHoraES(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("es-ES", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function escaparCsv(valor: unknown): string {
  if (valor == null) return "";
  const s = String(valor);
  if (/[;"\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function descargarBlob(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function truncar(s: string | null | undefined, max = 80): string {
  if (!s) return "—";
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function tonoEstadoEnvio(estado: string | null): "ok" | "warn" | "bad" | "neutral" {
  if (estado === "Correcto") return "ok";
  if (estado === "ParcialmenteCorrecto") return "warn";
  if (estado === "Incorrecto") return "bad";
  return "neutral";
}

export function AjustesVerifactu() {
  const { empresa, recargar } = useEmpresa();
  const sb = useSupabase();
  const vfActual = empresa as unknown as EmpresaVf;
  const modoActual = vfActual.sif_modo === "verifactu" ? "verifactu" : "no_verifactu";
  const entornoActual = vfActual.sif_entorno === "pruebas" ? "pruebas" : "produccion";

  // a) Certificado
  const [cert, setCert] = React.useState<CertInfo | null>(null);
  const [cargandoCert, setCargandoCert] = React.useState(true);
  const [archivo, setArchivo] = React.useState<File | null>(null);
  const [password, setPassword] = React.useState("");
  const [subiendoCert, setSubiendoCert] = React.useState(false);
  const [quitandoCert, setQuitandoCert] = React.useState(false);
  const [errorCert, setErrorCert] = React.useState<string | null>(null);
  const [avisoCert, setAvisoCert] = React.useState<string | null>(null);
  const [okCert, setOkCert] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  // b) Modo y entorno
  const [modo, setModo] = React.useState<string>(modoActual);
  const [entorno, setEntorno] = React.useState<string>(entornoActual);
  const [guardandoCfg, setGuardandoCfg] = React.useState(false);
  const [errorCfg, setErrorCfg] = React.useState<string | null>(null);
  const [okCfg, setOkCfg] = React.useState<string | null>(null);
  const [confirmProduccion, setConfirmProduccion] = React.useState(false);

  // c) Probar conexión
  const [probando, setProbando] = React.useState(false);
  const [resPrueba, setResPrueba] = React.useState<{ ok: boolean; mensaje: string } | null>(null);

  // d) Integridad
  const [verificando, setVerificando] = React.useState(false);
  const [resCadena, setResCadena] = React.useState<ResultadoCadena | null>(null);
  const [errorCadena, setErrorCadena] = React.useState<string | null>(null);

  // e) Exportar
  const [exportando, setExportando] = React.useState<"json" | "csv" | null>(null);
  const [errorExport, setErrorExport] = React.useState<string | null>(null);

  // f) Últimas comunicaciones
  const [envios, setEnvios] = React.useState<EnvioResumen[]>([]);
  const [cargandoEnvios, setCargandoEnvios] = React.useState(false);

  React.useEffect(() => {
    setModo(modoActual);
    setEntorno(entornoActual);
  }, [modoActual, entornoActual]);

  const cargarCert = React.useCallback(async () => {
    setCargandoCert(true);
    const { data, error } = await sb.rpc("vf_certificado_info", { p_empresa: empresa.id });
    if (error) {
      setErrorCert(error.message);
    } else {
      setCert((data as CertInfo | null) ?? null);
    }
    setCargandoCert(false);
  }, [sb, empresa.id]);

  const cargarEnvios = React.useCallback(async () => {
    setCargandoEnvios(true);
    const { data } = await sb
      .from("vf_envios")
      .select("id,iniciado_at,entorno,registros,http_status,estado_envio,error")
      .eq("empresa_id", empresa.id)
      .order("iniciado_at", { ascending: false })
      .limit(10);
    setEnvios((data ?? []) as EnvioResumen[]);
    setCargandoEnvios(false);
  }, [sb, empresa.id]);

  React.useEffect(() => {
    void cargarCert();
    void cargarEnvios();
  }, [cargarCert, cargarEnvios]);

  const caducidadEstado = React.useMemo(() => {
    if (!cert?.valido_hasta) return { pronto: false, caducado: false };
    const ms = new Date(cert.valido_hasta).getTime() - Date.now();
    return { pronto: ms < TREINTA_DIAS_MS, caducado: ms < 0 };
  }, [cert?.valido_hasta]);

  async function subirCertificado(e: React.FormEvent) {
    e.preventDefault();
    setErrorCert(null);
    setAvisoCert(null);
    setOkCert(null);
    if (!archivo) {
      setErrorCert("Selecciona un archivo de certificado (.p12 o .pfx).");
      setPassword("");
      return;
    }
    setSubiendoCert(true);
    // Se lee el archivo a memoria antes de enviarlo: si el navegador lo sube directamente desde el disco y el archivo
    // cambia o no está descargado (p. ej. OneDrive «solo en la nube»), Chrome corta el envío y fetch falla sin respuesta.
    let datos: Blob;
    try {
      datos = new Blob([await archivo.arrayBuffer()], { type: "application/x-pkcs12" });
    } catch {
      setErrorCert(
        "No se pudo leer el archivo del certificado. Si está en OneDrive u otra carpeta sincronizada, cópialo primero al Escritorio y vuelve a seleccionarlo.",
      );
      setPassword("");
      setSubiendoCert(false);
      return;
    }
    const fd = new FormData();
    fd.append("empresa_id", empresa.id);
    fd.append("archivo", datos, archivo.name);
    fd.append("password", password);
    setPassword("");
    try {
      const r = await fetch("/api/verifactu/certificado", { method: "POST", body: fd });
      const json = (await r.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        aviso?: string | null;
      };
      if (r.redirected && new URL(r.url).pathname === "/login") {
        setErrorCert("Tu sesión ha caducado. Vuelve a iniciar sesión y sube el certificado de nuevo.");
      } else if (!r.ok || json.error) {
        setErrorCert(json.error ?? "No se pudo guardar el certificado.");
      } else {
        setOkCert("Certificado guardado correctamente.");
        if (json.aviso) setAvisoCert(json.aviso);
        setArchivo(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
        await cargarCert();
      }
    } catch {
      setErrorCert(
        "Error de conexión al subir el certificado. Comprueba tu conexión; si el archivo está en OneDrive, cópialo al Escritorio y selecciónalo desde ahí.",
      );
    } finally {
      setPassword("");
      setSubiendoCert(false);
    }
  }

  async function quitarCertificado() {
    setQuitandoCert(true);
    setErrorCert(null);
    setAvisoCert(null);
    setOkCert(null);
    const { error } = await sb.rpc("vf_certificado_borrar", { p_empresa: empresa.id });
    setQuitandoCert(false);
    if (error) {
      setErrorCert(error.message);
      return;
    }
    setCert(null);
    setOkCert("Certificado eliminado.");
  }

  async function aplicarConfiguracion() {
    setGuardandoCfg(true);
    setErrorCfg(null);
    setOkCfg(null);
    const { error } = await sb.rpc("vf_configurar", {
      p_empresa: empresa.id,
      p_modo: modo,
      p_entorno: entorno,
    });
    setGuardandoCfg(false);
    if (error) {
      setErrorCfg(error.message);
      return;
    }
    setConfirmProduccion(false);
    setOkCfg("Configuración VERI*FACTU guardada.");
    await recargar();
  }

  function onGuardarConfig(e: React.FormEvent) {
    e.preventDefault();
    setErrorCfg(null);
    setOkCfg(null);
    const pasaAVerifactuProd =
      modo === "verifactu" &&
      entorno === "produccion" &&
      !(modoActual === "verifactu" && entornoActual === "produccion");
    if (pasaAVerifactuProd) {
      setConfirmProduccion(true);
      return;
    }
    void aplicarConfiguracion();
  }

  async function probarConexion() {
    setProbando(true);
    setResPrueba(null);
    try {
      const r = await fetch("/api/verifactu/probar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ empresa_id: empresa.id }),
      });
      const json = (await r.json().catch(() => ({}))) as { ok?: boolean; mensaje?: string; error?: string };
      setResPrueba({
        ok: Boolean(json.ok),
        mensaje: json.mensaje ?? json.error ?? "No se recibió respuesta del servidor.",
      });
    } catch {
      setResPrueba({ ok: false, mensaje: "No se pudo contactar con el servidor para probar la conexión." });
    } finally {
      setProbando(false);
    }
  }

  async function verificarCadena() {
    setVerificando(true);
    setErrorCadena(null);
    setResCadena(null);
    const { data, error } = await sb.rpc("vf_verificar_cadena", {
      p_empresa: empresa.id,
      p_entorno: entorno,
    });
    setVerificando(false);
    if (error) {
      setErrorCadena(error.message);
      return;
    }
    setResCadena(data as ResultadoCadena);
  }

  async function paginarTabla<T>(
    consulta: (desde: number, hasta: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  ): Promise<T[]> {
    const todo: T[] = [];
    for (let desde = 0; ; desde += PAGINA) {
      const { data, error } = await consulta(desde, desde + PAGINA - 1);
      if (error) throw new Error(error.message);
      const bloque = data ?? [];
      todo.push(...bloque);
      if (bloque.length < PAGINA) break;
    }
    return todo;
  }

  async function exportarJson() {
    setExportando("json");
    setErrorExport(null);
    try {
      const [registros, eventos, enviosCompletos, verif] = await Promise.all([
        paginarTabla<Record<string, unknown>>((a, b) =>
          sb
            .from("vf_registros")
            .select("*")
            .eq("empresa_id", empresa.id)
            .order("seq", { ascending: true })
            .order("entorno", { ascending: true })
            .range(a, b),
        ),
        paginarTabla<Record<string, unknown>>((a, b) =>
          sb
            .from("vf_registro_eventos")
            .select("*")
            .eq("empresa_id", empresa.id)
            .order("id", { ascending: true })
            .range(a, b),
        ),
        paginarTabla<Record<string, unknown>>((a, b) =>
          sb
            .from("vf_envios")
            .select(
              "id,entorno,endpoint,registros,iniciado_at,duracion_ms,http_status,estado_envio,csv,tiempo_espera,error,peticion_xml,respuesta_xml",
            )
            .eq("empresa_id", empresa.id)
            .order("iniciado_at", { ascending: true })
            .order("id", { ascending: true })
            .range(a, b),
        ),
        sb.rpc("vf_verificar_cadena", { p_empresa: empresa.id, p_entorno: entorno }),
      ]);

      if (verif.error) throw new Error(verif.error.message);

      const paquete = {
        exportado_at: new Date().toISOString(),
        empresa: { id: empresa.id, nif: empresa.nif, razon_social: empresa.razon_social },
        verificacion_cadena: verif.data,
        vf_registros: registros,
        vf_registro_eventos: eventos,
        vf_envios: enviosCompletos,
      };
      const nif = nombreArchivoSeguro(empresa.nif || "empresa");
      const blob = new Blob([JSON.stringify(paquete, null, 2)], { type: "application/json;charset=utf-8" });
      descargarBlob(blob, `verifactu-${nif}-${hoyISO()}.json`);
    } catch (e) {
      setErrorExport(e instanceof Error ? e.message : "No se pudieron exportar los registros en JSON.");
    } finally {
      setExportando(null);
    }
  }

  async function exportarCsv() {
    setExportando("csv");
    setErrorExport(null);
    try {
      const registros = await paginarTabla<RegistroCsv>((a, b) =>
        sb
          .from("vf_registros")
          .select(
            "seq,tipo,num_serie,fecha_expedicion,tipo_factura,cuota_total,importe_total,fecha_hora_huso,huella_anterior,huella,estado,csv,codigo_error,descripcion_error",
          )
          .eq("empresa_id", empresa.id)
          .order("seq", { ascending: true })
          .order("entorno", { ascending: true })
          .range(a, b),
      );

      const columnas: (keyof RegistroCsv)[] = [
        "seq",
        "tipo",
        "num_serie",
        "fecha_expedicion",
        "tipo_factura",
        "cuota_total",
        "importe_total",
        "fecha_hora_huso",
        "huella_anterior",
        "huella",
        "estado",
        "csv",
        "codigo_error",
        "descripcion_error",
      ];

      const lineas = [
        columnas.join(";"),
        ...registros.map((r) => columnas.map((c) => escaparCsv(r[c])).join(";")),
      ];
      const contenido = "\uFEFF" + lineas.join("\r\n");
      const nif = nombreArchivoSeguro(empresa.nif || "empresa");
      const blob = new Blob([contenido], { type: "text/csv;charset=utf-8" });
      descargarBlob(blob, `verifactu-${nif}-${hoyISO()}.csv`);
    } catch (e) {
      setErrorExport(e instanceof Error ? e.message : "No se pudieron exportar los registros en CSV.");
    } finally {
      setExportando(null);
    }
  }

  return (
    <Card className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">VERI*FACTU (remisión a la AEAT)</h2>
          <p className="text-sm text-muted-foreground">
            Certificado electrónico, modo de remisión, verificación de la cadena y exportación de registros.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={modoActual === "verifactu" ? "ok" : "neutral"}>
            {modoActual === "verifactu" ? "VERI*FACTU activo" : "NO VERI*FACTU"}
          </Badge>
          {entornoActual === "pruebas" && <Badge tone="warn">Pruebas AEAT</Badge>}
        </div>
      </div>

      {/* a) Certificado electrónico */}
      <section className="space-y-3 border-t border-white/10 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Certificado electrónico</h3>
          {cert && (
            <Button
              variant="danger"
              className="!px-3 !py-1.5 text-xs"
              icon={<Trash2 className="h-3.5 w-3.5" />}
              loading={quitandoCert}
              onClick={quitarCertificado}
            >
              Quitar certificado
            </Button>
          )}
        </div>

        {cargandoCert ? (
          <p className="text-sm text-muted-foreground">Comprobando certificado…</p>
        ) : cert ? (
          <div className="grid gap-2 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5 text-sm sm:grid-cols-2">
            <div>
              <div className="text-xs text-muted-foreground">Titular</div>
              <div className="font-medium">{cert.titular_nombre || "—"}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">NIF del titular</div>
              <div className="num font-medium">{cert.titular_nif || "—"}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Emisor</div>
              <div>{cert.emisor || "—"}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Válido hasta</div>
              <div className={caducidadEstado.pronto ? "num font-semibold text-red-300" : "num font-medium"}>
                {fechaESLocal(cert.valido_hasta)}
                {caducidadEstado.caducado
                  ? " (caducado)"
                  : caducidadEstado.pronto
                    ? " (caduca en menos de 30 días)"
                    : ""}
              </div>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No hay ningún certificado cargado para esta empresa.</p>
        )}

        <form onSubmit={subirCertificado} className="grid gap-3 sm:grid-cols-2">
          <Field label="Archivo de certificado (.p12 / .pfx)">
            <input
              ref={fileInputRef}
              type="file"
              accept=".p12,.pfx"
              className="glass-input text-xs file:mr-3 file:rounded-full file:border-0 file:bg-white/15 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-foreground hover:file:bg-white/25"
              onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
            />
          </Field>
          <Field label="Contraseña del certificado">
            <Input
              type="password"
              autoComplete="off"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Contraseña del archivo .p12/.pfx"
            />
          </Field>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            La contraseña solo se usa para abrir el certificado; no se guarda. El certificado se guarda cifrado.
          </p>
          <div className="flex justify-end sm:col-span-2">
            <Button
              type="submit"
              variant="primary"
              icon={<Upload className="h-4 w-4" />}
              loading={subiendoCert}
              disabled={!archivo}
            >
              Subir certificado
            </Button>
          </div>
        </form>

        <ErrorBox message={errorCert} />
        {avisoCert && (
          <div className="rounded-2xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
            {avisoCert}
          </div>
        )}
        {okCert && (
          <div className="flex items-center gap-2 rounded-2xl border border-green-400/30 bg-green-500/10 px-4 py-3 text-sm text-green-200">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{okCert}</span>
          </div>
        )}
      </section>

      {/* b) Modo y entorno */}
      <section className="space-y-3 border-t border-white/10 pt-5">
        <h3 className="text-sm font-semibold">Modo y entorno</h3>
        <form onSubmit={onGuardarConfig} className="grid gap-3 sm:grid-cols-2">
          <Field label="Modo de funcionamiento">
            <Select value={modo} onChange={(e) => setModo(e.target.value)}>
              <option value="no_verifactu">NO VERI*FACTU (no remite; conserva los registros)</option>
              <option value="verifactu">VERI*FACTU (remite cada factura a la AEAT)</option>
            </Select>
          </Field>
          <Field label="Entorno de la AEAT">
            <Select value={entorno} onChange={(e) => setEntorno(e.target.value)}>
              <option value="produccion">Producción</option>
              <option value="pruebas">Pruebas de la AEAT (sin validez fiscal)</option>
            </Select>
          </Field>

          {modo === "no_verifactu" && entorno === "produccion" && (
            <div className="rounded-2xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 sm:col-span-2" role="alert">
              <strong>Atención:</strong> en la modalidad NO VERI*FACTU el Reglamento (RD 1007/2023) exige que cada registro de facturación se firme electrónicamente (XAdES) y se conserve íntegro. Esta app todavía no firma los registros con XAdES, así que en producción esta modalidad <strong>no cumple aún todos los requisitos</strong>. Mientras tanto, usa la modalidad VERI*FACTU o consulta con tu asesor.
            </div>
          )}
          {modo === "verifactu" && (
            <div className="rounded-2xl border border-orange-400/30 bg-orange-500/10 px-4 py-3 text-xs text-orange-200 sm:col-span-2">
              Una vez remitas facturas en producción, no podrás volver a NO VERI*FACTU hasta el año siguiente.
            </div>
          )}

          {entorno === "pruebas" && (
            <div className="rounded-2xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 sm:col-span-2">
              Las facturas que emitas mientras esté activo el entorno de pruebas se envían a la AEAT de pruebas y NO
              cuentan como remitidas. Úsalo solo con datos de prueba.
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-2">
            <Button type="submit" variant="primary" loading={guardandoCfg}>
              Guardar
            </Button>
          </div>
        </form>
        <ErrorBox message={errorCfg} />
        {okCfg && (
          <div className="flex items-center gap-2 rounded-2xl border border-green-400/30 bg-green-500/10 px-4 py-3 text-sm text-green-200">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{okCfg}</span>
          </div>
        )}
      </section>

      {/* c) Probar conexión */}
      <section className="space-y-3 border-t border-white/10 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Conexión con la AEAT</h3>
            <p className="text-xs text-muted-foreground">
              Comprueba el certificado y la conectividad con el entorno configurado (consulta de solo lectura).
            </p>
          </div>
          <Button icon={<Wifi className="h-4 w-4" />} loading={probando} onClick={probarConexion}>
            Probar conexión
          </Button>
        </div>
        {resPrueba && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm">
            <Badge tone={resPrueba.ok ? "ok" : "bad"}>{resPrueba.ok ? "Correcto" : "Error"}</Badge>
            <span className={resPrueba.ok ? "text-green-200" : "text-red-200"}>{resPrueba.mensaje}</span>
          </div>
        )}
      </section>

      {/* d) Integridad */}
      <section className="space-y-3 border-t border-white/10 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Integridad de la cadena</h3>
            <p className="text-xs text-muted-foreground">
              Recalcula y comprueba el encadenamiento SHA-256 de los registros del entorno seleccionado ({entorno === "pruebas" ? "pruebas" : "producción"}).
            </p>
          </div>
          <Button icon={<ShieldCheck className="h-4 w-4" />} loading={verificando} onClick={verificarCadena}>
            Verificar cadena
          </Button>
        </div>
        <ErrorBox message={errorCadena} />
        {resCadena && (
          <div className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={resCadena.correcta ? "ok" : "bad"}>
                {resCadena.correcta
                  ? `Cadena correcta: ${resCadena.registros} registros`
                  : `${resCadena.errores.length} errores detectados`}
              </Badge>
              {!resCadena.correcta && (
                <span className="text-xs text-muted-foreground">{resCadena.registros} registros revisados</span>
              )}
            </div>
            {!resCadena.correcta && resCadena.errores.length > 0 && (
              <ul className="grid gap-1 text-xs text-red-300">
                {resCadena.errores.map((err, i) => (
                  <li key={`${err.seq}-${i}`}>
                    <span className="num font-semibold">#{err.seq}</span>
                    {err.registro ? ` (${err.registro})` : ""}: {err.error}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* e) Exportar */}
      <section className="space-y-3 border-t border-white/10 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Exportar registros</h3>
            <p className="text-xs text-muted-foreground">
              Descarga el paquete completo de trazabilidad (JSON) o el listado de registros (CSV).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              icon={<Download className="h-4 w-4" />}
              loading={exportando === "json"}
              disabled={exportando !== null}
              onClick={exportarJson}
            >
              Exportar registros (JSON)
            </Button>
            <Button
              icon={<FileSpreadsheet className="h-4 w-4" />}
              loading={exportando === "csv"}
              disabled={exportando !== null}
              onClick={exportarCsv}
            >
              Exportar registros (CSV)
            </Button>
          </div>
        </div>
        <ErrorBox message={errorExport} />
      </section>

      {/* f) Últimas comunicaciones */}
      <section className="space-y-3 border-t border-white/10 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Últimas comunicaciones</h3>
          <Button
            variant="ghost"
            className="!px-3 !py-1.5 text-xs"
            icon={<RefreshCw className="h-3.5 w-3.5" />}
            loading={cargandoEnvios}
            onClick={cargarEnvios}
          >
            Actualizar
          </Button>
        </div>

        {envios.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no se ha realizado ninguna comunicación con la AEAT.</p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-white/10">
            <table className="glass-table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Entorno</th>
                  <th className="text-right">Registros</th>
                  <th className="text-right">HTTP</th>
                  <th>Estado</th>
                  <th>Error</th>
                </tr>
              </thead>
              <tbody>
                {envios.map((ev) => (
                  <tr key={ev.id}>
                    <td className="num whitespace-nowrap text-xs">{fechaHoraES(ev.iniciado_at)}</td>
                    <td className="text-xs">{ev.entorno === "pruebas" ? "Pruebas" : "Producción"}</td>
                    <td className="num text-right text-xs">{ev.registros?.length ?? 0}</td>
                    <td className="num text-right text-xs">{ev.http_status ?? "—"}</td>
                    <td>
                      {ev.estado_envio ? (
                        <Badge tone={tonoEstadoEnvio(ev.estado_envio)}>{ev.estado_envio}</Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="max-w-xs text-xs text-muted-foreground" title={ev.error ?? undefined}>
                      {truncar(ev.error)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal de confirmación para activar VERI*FACTU en producción */}
      <Modal
        open={confirmProduccion}
        onClose={() => !guardandoCfg && setConfirmProduccion(false)}
        title="Activar VERI*FACTU en producción"
        footer={
          <>
            <Button variant="ghost" disabled={guardandoCfg} onClick={() => setConfirmProduccion(false)}>
              Cancelar
            </Button>
            <Button variant="primary" loading={guardandoCfg} onClick={aplicarConfiguracion}>
              Confirmar y activar
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">
          A partir de este momento, cada factura y rectificativa que emitas se remitirá automáticamente a la Agencia
          Tributaria en el entorno de producción.
        </p>
        <p className="mt-3 text-sm text-orange-200">
          Una vez remitas facturas en producción, no podrás volver a NO VERI*FACTU hasta el año siguiente.
        </p>
      </Modal>
    </Card>
  );
}
