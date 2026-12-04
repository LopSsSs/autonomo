/**
 * Prueba local del OCR con IA: lee una o varias facturas/tickets (PDF, JPG, PNG o WebP) y muestra en consola
 * el JSON que extrae Claude. Ejecuta exactamente el mismo código que /api/ocr (lib/scanner/claude-ocr.ts).
 *
 *   npm run test:ocr -- "C:\ruta\factura1.pdf" "C:\ruta\ticket.jpg" --nif B12345674
 *
 * Necesita ANTHROPIC_API_KEY en .env.local (o en el entorno). Opciones:
 *   --nif <NIF>     NIF de tu empresa: decide si el documento cuenta como factura completa o ticket simplificado.
 *   --modelo <id>   Modelo a usar (por defecto ANTHROPIC_OCR_MODEL o claude-sonnet-5-5).
 *   --solo-json     Imprime únicamente el JSON (útil para redirigir a un fichero).
 */
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { MODELO_OCR_POR_DEFECTO, tipoPorExtension } from "../src/lib/scanner/claude-ocr";
import { elegirProveedorOcr } from "../src/lib/scanner/proveedor-ocr";
import { fusionarEstructurado, parseoVacio } from "../src/lib/scanner/estructurado";

const MAX_BYTES = 10 * 1024 * 1024;

function leerArgs(argv: string[]) {
  const rutas: string[] = [];
  let nif = "";
  let modelo = "";
  let soloJson = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--nif") nif = argv[++i] ?? "";
    else if (a === "--modelo") modelo = argv[++i] ?? "";
    else if (a === "--solo-json") soloJson = true;
    else rutas.push(a);
  }
  return { rutas, nif, modelo, soloJson };
}

async function main() {
  const { rutas, nif, modelo, soloJson } = leerArgs(process.argv.slice(2));
  if (rutas.length === 0) {
    console.error('Uso: npm run test:ocr -- "<ruta de factura o ticket>" [más rutas] [--nif B12345674] [--modelo id] [--solo-json]');
    process.exit(2);
  }
  const proveedor = elegirProveedorOcr();
  if (!proveedor) {
    console.error("Falta la clave de IA. Añade a .env.local GEMINI_API_KEY=... (gratuita) o ANTHROPIC_API_KEY=sk-ant-... (de pago).");
    process.exit(2);
  }
  const modeloFinal = modelo || proveedor.modelo || (proveedor.nombre === "claude" ? MODELO_OCR_POR_DEFECTO : "gemini-2.5-flash");

  let fallos = 0;
  for (const ruta of rutas) {
    const tipo = tipoPorExtension(ruta);
    if (!tipo) {
      console.error(`✗ ${ruta}: formato no admitido (usa PDF, JPG, PNG o WebP)`);
      fallos++;
      continue;
    }
    let datos: Uint8Array;
    try {
      datos = new Uint8Array(await readFile(ruta));
    } catch (e) {
      console.error(`✗ ${ruta}: no se pudo leer (${e instanceof Error ? e.message : e})`);
      fallos++;
      continue;
    }
    if (datos.byteLength === 0 || datos.byteLength > MAX_BYTES) {
      console.error(`✗ ${ruta}: el archivo debe pesar entre 1 byte y 10 MB (pesa ${(datos.byteLength / 1048576).toFixed(1)} MB)`);
      fallos++;
      continue;
    }

    if (!soloJson) console.error(`\n── ${basename(ruta)} · ${tipo} · ${(datos.byteLength / 1024).toFixed(0)} KB · ${modeloFinal}`);
    const t0 = Date.now();
    const r = await proveedor.extraer({ clave: proveedor.clave, datos, tipo, modelo: modelo || proveedor.modelo });
    const seg = ((Date.now() - t0) / 1000).toFixed(1);

    if (!r.ok) {
      console.error(`✗ Error ${r.status}: ${r.error}${r.detalle ? ` — ${r.detalle}` : ""}`);
      fallos++;
      continue;
    }
    const final = fusionarEstructurado(parseoVacio(nif), r.estructurado, nif);
    if (!soloJson) console.error(`✓ Leído en ${seg} s · confianza ${(r.confianza * 100).toFixed(0)} %`);
    console.log(
      JSON.stringify(
        {
          archivo: basename(ruta),
          modelo: r.modelo,
          confianza: r.confianza,
          extraido_por_claude: r.estructurado,
          tras_reglas_fiscales: {
            tipo_documento: final.tipo_documento,
            nif_proveedor_valido: final.nif_proveedor_valido,
            tipo_retencion: final.tipo_retencion,
            avisos: final.avisos,
          },
        },
        null,
        2,
      ),
    );
  }
  process.exit(fallos > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error("Error inesperado:", e instanceof Error ? e.message : e);
  process.exit(1);
});
