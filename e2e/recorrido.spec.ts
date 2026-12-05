import { expect, test } from "@playwright/test";

// Recorrido principal en modo demo (datos inventados de «Laura Demo Martín»).
test.describe("Recorrido principal (modo demo)", () => {
  test("el panel carga con el distintivo de demo y los indicadores", async ({ page }) => {
    await page.goto("/panel");
    await expect(page.getByText("MODO DEMO · datos de ejemplo, no se guarda nada")).toBeVisible();
    await expect(page.getByText(/IVA|Ingresos/).first()).toBeVisible();
  });

  test("/login redirige al panel en modo demo", async ({ page }) => {
    await page.goto("/login");
    await expect(page).toHaveURL(/\/panel$/);
  });

  test("facturación lista documentos y abre una factura", async ({ page }) => {
    await page.goto("/facturacion");
    const enlace = page.locator('a[href^="/facturacion/"]').filter({ hasText: /\d/ }).first();
    await expect(enlace).toBeVisible();
    await enlace.click();
    await expect(page.getByRole("button", { name: "Descargar PDF" })).toBeVisible();
  });

  test("el editor de factura ofrece la factura simplificada (F2)", async ({ page }) => {
    await page.goto("/facturacion/nuevo?tipo=factura");
    await expect(page.getByText("Factura simplificada (ticket, sin datos obligatorios del cliente)")).toBeVisible();
  });

  test("fiscal muestra el modelo 303", async ({ page }) => {
    await page.goto("/fiscal");
    await expect(page.getByText(/303/).first()).toBeVisible();
  });

  test("clientes y cobros cargan datos de ejemplo", async ({ page }) => {
    await page.goto("/clientes");
    await expect(page.getByText(/Nuevo contacto/)).toBeVisible();
    await page.goto("/cobros");
    await expect(page.getByText(/€/).first()).toBeVisible();
  });

  test("cabeceras de seguridad presentes", async ({ request }) => {
    const r = await request.get("/panel");
    const h = r.headers();
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["content-security-policy-report-only"]).toContain("object-src 'none'");
  });
});
