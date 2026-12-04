/** NIF / NIE / CIF: normalización y dígito de control (módulo ligero, sin el parser OCR). */
const LETRAS_DNI = "TRWAGMYFPDXBNJZSQVHLCKE";
const LETRAS_CIF = "JABCDEFGHI";

export function normalizarNif(s: string | null | undefined): string {
  return (s ?? "").toUpperCase().replace(/[\s.\-_]/g, "");
}

export type TipoNif = "DNI" | "NIE" | "CIF";

/** Valida formato y dígito de control de DNI, NIE y CIF. */
export function validarNif(nifBruto: string): { valido: boolean; tipo: TipoNif | null } {
  const nif = normalizarNif(nifBruto);
  let m = /^(\d{8})([A-Z])$/.exec(nif);
  if (m) {
    return { valido: LETRAS_DNI[Number(m[1]) % 23] === m[2], tipo: "DNI" };
  }
  m = /^([XYZ])(\d{7})([A-Z])$/.exec(nif);
  if (m) {
    const n = Number(String("XYZ".indexOf(m[1]!)) + m[2]);
    return { valido: LETRAS_DNI[n % 23] === m[3], tipo: "NIE" };
  }
  m = /^([ABCDEFGHJKLMNPQRSUVW])(\d{7})([0-9A-J])$/.exec(nif);
  if (m) {
    const d = m[2]!.split("").map(Number);
    const pares = d[1]! + d[3]! + d[5]!;
    let impares = 0;
    for (const i of [0, 2, 4, 6]) {
      const x = d[i]! * 2;
      impares += x > 9 ? x - 9 : x;
    }
    const control = (10 - ((pares + impares) % 10)) % 10;
    const letra = LETRAS_CIF[control]!;
    const ctrl = m[3]!;
    const inicial = m[1]!;
    let ok: boolean;
    if ("PQRSNWKLM".includes(inicial)) ok = ctrl === letra; // control siempre letra
    else if ("ABEH".includes(inicial)) ok = ctrl === String(control); // control siempre dígito
    else ok = ctrl === letra || ctrl === String(control);
    return { valido: ok, tipo: "CIF" };
  }
  return { valido: false, tipo: null };
}
