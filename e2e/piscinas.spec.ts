import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test("Piscinas en el móvil: crear obra, marcar un paso, parte y calculadora", async ({ page }) => {
  const errores: string[] = [];
  page.on("pageerror", (e) => errores.push(e.message));
  await page.goto("/piscinas");
  await expect(page.getByText("Villa Ejemplo")).toBeVisible();
  await page.screenshot({ path: "test-results/piscinas-1-lista.png" });

  await page.getByRole("button", { name: "Nueva obra" }).click();
  await page.getByLabel("Cliente o nombre de la obra *").fill("Obra E2E");
  await page.getByLabel("Largo (m)").fill("7");
  await page.getByLabel("Ancho (m)").fill("3");
  await page.getByLabel("Prof. media (m)").fill("1,4");
  await page.getByRole("button", { name: "Guardar obra" }).click();
  await expect(page.getByRole("heading", { name: "Obra E2E" })).toBeVisible();
  await expect(page.getByText("29,4 m³")).toBeVisible();
  await page.screenshot({ path: "test-results/piscinas-2-ficha.png", fullPage: true });

  await page.getByRole("button", { name: "Montaje" }).click();
  await page.getByRole("checkbox", { name: /Embellecedores/ }).click();
  await expect(page.getByText(/Hecho el/)).toBeVisible();
  await page.screenshot({ path: "test-results/piscinas-3-montaje.png" });

  await page.getByRole("button", { name: "Partes" }).click();
  await page.getByRole("button", { name: "Nuevo parte" }).click();
  await page.getByLabel("Trabajo realizado *").fill("Prueba de tubería");
  await page.getByRole("button", { name: "Guardar parte" }).click();
  await expect(page.getByRole("link", { name: "WhatsApp" })).toBeVisible();

  await page.getByRole("button", { name: "Datos" }).click();
  await page.getByRole("button", { name: "Calcular volumen desde foto" }).click();
  await expect(page.getByText("Sin referencia el cálculo es solo orientativo.")).toBeVisible();
  await page.screenshot({ path: "test-results/piscinas-4-foto.png" });
  await page.getByRole("dialog").getByRole("button", { name: "Cerrar" }).click();

  const descarga = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar ficha en PDF" }).click();
  expect((await descarga).suggestedFilename()).toBe("Obra_Obra_E2E.pdf");

  await page.getByRole("button", { name: "Preguntas" }).click();
  await page.getByRole("button", { name: "Cuadros eléctricos" }).click();
  await expect(page.getByText(/verifica con un comprobador/)).toBeVisible();
  await page.screenshot({ path: "test-results/piscinas-5-cuadros.png" });
  expect(errores).toEqual([]);
});
