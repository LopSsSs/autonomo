"use client";
import * as React from "react";
import { CheckCircle2, Clock, FileX2, XCircle } from "lucide-react";
import { Badge, Button, Card, ErrorBox, Field, Input, Spinner } from "@/components/glass";
import { createClient } from "@/lib/supabase/client";
import { eur, fechaES } from "@/lib/utils";
import { FirmaCanvas } from "./firma-canvas";

type Publico = {
  error?: string;
  estado?: "pendiente" | "aceptado" | "rechazado";
  expirado?: boolean;
  respondido_at?: string | null;
  documento?: {
    numero: string | null; fecha: string | null; emisor: string | null; emisor_nif: string | null; cliente: string | null;
    base: number; iva: number; recargo: number; retencion: number; total: number; notas: string | null;
  };
  lineas?: { concepto: string; cantidad: number; precio: number; descuento: number; iva: number; total: number }[];
};

function Marco({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative min-h-dvh px-4 py-8">
      <div className="app-backdrop" aria-hidden />
      <div className="logo-marca logo-marca--fondo" aria-hidden />
      <main className="relative z-10 mx-auto grid w-full max-w-2xl gap-4">{children}</main>
    </div>
  );
}

function Aviso({ icono, titulo, texto }: { icono: React.ReactNode; titulo: string; texto: string }) {
  return (
    <Marco>
      <div className="glass-xl grid place-items-center gap-2 py-10 text-center">
        {icono}
        <h1 className="text-xl font-semibold">{titulo}</h1>
        <p className="max-w-sm text-sm text-muted-foreground">{texto}</p>
      </div>
    </Marco>
  );
}

/** Página pública (sin sesión) donde el cliente revisa un presupuesto y lo acepta o rechaza con su firma. */
export function FirmaPublica({ token }: { token: string }) {
  const [datos, setDatos] = React.useState<Publico | null>(null);
  const [errorCarga, setErrorCarga] = React.useState<string | null>(null);
  const [nombre, setNombre] = React.useState("");
  const [nif, setNif] = React.useState("");
  const [firma, setFirma] = React.useState<string | null>(null);
  const [enviando, setEnviando] = React.useState<"aceptar" | "rechazar" | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [resultado, setResultado] = React.useState<"aceptado" | "rechazado" | null>(null);

  React.useEffect(() => {
    let vivo = true;
    (async () => {
      const { data, error: e } = await createClient().rpc("presupuesto_publico", { p_token: token });
      if (!vivo) return;
      if (e) setErrorCarga("No se pudo cargar el presupuesto. Inténtalo de nuevo en unos minutos.");
      else setDatos((data ?? { error: "no_encontrado" }) as Publico);
    })();
    return () => {
      vivo = false;
    };
  }, [token]);

  const responder = async (aceptar: boolean) => {
    setError(null);
    if (!nombre.trim()) return setError("Indica tu nombre completo.");
    if (aceptar && !firma) return setError("Dibuja tu firma en el recuadro para aceptar el presupuesto.");
    setEnviando(aceptar ? "aceptar" : "rechazar");
    try {
      const res = await fetch("/api/public/firmar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, aceptar, nombre: nombre.trim(), nif: nif.trim(), firma: aceptar ? firma : null }),
      });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; estado?: "aceptado" | "rechazado" } | null;
      if (!res.ok || !j?.ok) setError(j?.error ?? "No se pudo registrar tu respuesta.");
      else setResultado(j.estado ?? (aceptar ? "aceptado" : "rechazado"));
    } catch {
      setError("No hay conexión. Comprueba tu red e inténtalo de nuevo.");
    } finally {
      setEnviando(null);
    }
  };

  if (errorCarga) return <Aviso icono={<XCircle className="h-10 w-10 text-red-300" />} titulo="Error de carga" texto={errorCarga} />;
  if (!datos) return <Marco><div className="grid place-items-center py-24"><Spinner className="h-8 w-8" /></div></Marco>;
  if (datos.error || !datos.documento) {
    return <Aviso icono={<FileX2 className="h-10 w-10 text-muted-foreground" />} titulo="Enlace no válido" texto="No encontramos este presupuesto. Revisa el enlace o pide uno nuevo a quien te lo envió." />;
  }

  const d = datos.documento;
  const respondido = resultado ?? (datos.estado !== "pendiente" ? datos.estado : null);
  const caducado = datos.estado === "pendiente" && datos.expirado;

  return (
    <Marco>
      <div className="glass-xl grid gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs uppercase tracking-wide text-muted-foreground">Presupuesto</span>
          {respondido === "aceptado" && <Badge tone="ok">Aceptado</Badge>}
          {respondido === "rechazado" && <Badge tone="bad">Rechazado</Badge>}
          {caducado && <Badge tone="neutral">Enlace caducado</Badge>}
        </div>
        <h1 className="text-2xl font-semibold">{d.numero ?? "Presupuesto"}</h1>
        <p className="text-sm text-muted-foreground">
          De <strong className="text-foreground">{d.emisor ?? "—"}</strong>{d.emisor_nif ? ` (${d.emisor_nif})` : ""} para <strong className="text-foreground">{d.cliente ?? "—"}</strong> · {fechaES(d.fecha)}
        </p>
      </div>

      <Card className="!p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="glass-table">
            <thead>
              <tr>
                <th>Concepto</th>
                <th className="text-right">Cant.</th>
                <th className="text-right">Precio</th>
                <th className="text-right">IVA</th>
                <th className="text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {(datos.lineas ?? []).map((l, i) => (
                <tr key={i}>
                  <td>{l.concepto}{Number(l.descuento) ? <span className="text-xs text-muted-foreground"> · dto. {Number(l.descuento).toLocaleString("es-ES")} %</span> : null}</td>
                  <td className="num text-right">{Number(l.cantidad).toLocaleString("es-ES")}</td>
                  <td className="num text-right">{eur(l.precio)}</td>
                  <td className="num text-right">{Number(l.iva)} %</td>
                  <td className="num text-right">{eur(l.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="grid gap-1 text-sm">
        <Fila k="Base imponible" v={eur(d.base)} />
        <Fila k="IVA" v={eur(d.iva)} />
        {Number(d.recargo) !== 0 && <Fila k="Recargo de equivalencia" v={eur(d.recargo)} />}
        {Number(d.retencion) !== 0 && <Fila k="Retención IRPF" v={`-${eur(d.retencion)}`} />}
        <hr className="glass-divider my-2" />
        <div className="flex items-baseline justify-between">
          <span className="font-semibold">Total</span>
          <span className="num texto-acento text-2xl font-semibold">{eur(d.total)}</span>
        </div>
      </Card>

      {d.notas && <Card className="whitespace-pre-line text-sm">{d.notas}</Card>}

      {respondido ? (
        <Card className="grid place-items-center gap-2 py-8 text-center">
          {respondido === "aceptado" ? <CheckCircle2 className="h-10 w-10 text-green-300" /> : <XCircle className="h-10 w-10 text-red-300" />}
          <h2 className="text-lg font-semibold">{respondido === "aceptado" ? "Presupuesto aceptado" : "Presupuesto rechazado"}</h2>
          <p className="max-w-sm text-sm text-muted-foreground">
            {resultado
              ? "Hemos registrado tu respuesta con fecha, hora y dirección IP, y se la hemos comunicado a quien te envió el presupuesto. Ya puedes cerrar esta página."
              : `Este presupuesto ya fue respondido${datos.respondido_at ? ` el ${fechaES(datos.respondido_at)}` : ""}.`}
          </p>
        </Card>
      ) : caducado ? (
        <Card className="grid place-items-center gap-2 py-8 text-center">
          <Clock className="h-10 w-10 text-muted-foreground" />
          <h2 className="text-lg font-semibold">El enlace ha caducado</h2>
          <p className="max-w-sm text-sm text-muted-foreground">Pide un enlace nuevo a quien te envió el presupuesto.</p>
        </Card>
      ) : (
        <Card className="grid gap-4">
          <h2 className="text-base font-semibold">Tu respuesta</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nombre y apellidos *">
              <Input value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="name" maxLength={120} />
            </Field>
            <Field label="NIF / CIF">
              <Input value={nif} onChange={(e) => setNif(e.target.value)} autoCapitalize="characters" maxLength={20} />
            </Field>
          </div>
          <div>
            <span className="glass-label">Firma (necesaria para aceptar)</span>
            <FirmaCanvas onCambio={setFirma} />
          </div>
          <ErrorBox message={error} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="danger" loading={enviando === "rechazar"} disabled={enviando !== null} onClick={() => responder(false)}>Rechazar</Button>
            <Button variant="primary" loading={enviando === "aceptar"} disabled={enviando !== null} onClick={() => responder(true)}>Aceptar y firmar</Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Al responder se guardan tu nombre, NIF, firma, fecha y hora, dirección IP y navegador como prueba de tu decisión.
          </p>
        </Card>
      )}
    </Marco>
  );
}

function Fila({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground">{k}</span>
      <span className="num">{v}</span>
    </div>
  );
}
