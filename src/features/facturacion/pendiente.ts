/** Saldo pendiente de cobro de un documento con sus pagos embebidos. */
export type DocConPagos = {
  tipo: string;
  estado: string;
  emitido_at: string | null;
  total: number | string;
  pagos: { importe: number | string }[] | null;
};

/** Mismo criterio que la vista v_cobros_pendientes: facturas/rectificativas emitidas, no anuladas, con saldo > 0. */
export function pendienteDe(d: DocConPagos): number {
  if ((d.tipo !== "factura" && d.tipo !== "rectificativa") || !d.emitido_at || d.estado === "anulada") return 0;
  const cobrado = (d.pagos ?? []).reduce((s, p) => s + Number(p.importe), 0);
  const pendiente = Math.round((Number(d.total) - cobrado) * 100) / 100;
  return pendiente > 0 ? pendiente : 0;
}
