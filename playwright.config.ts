import { defineConfig } from "@playwright/test";

/**
 * E2E contra el MODO DEMO local (npm run dev:demo → http://localhost:3001): sin login, datos de ejemplo en memoria,
 * nunca toca Supabase ni la AEAT. Usa el Chrome instalado (channel «chrome»): no descarga navegadores.
 * Si el servidor demo no está arrancado, Playwright lo arranca y lo para al terminar.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  expect: { timeout: 20_000 },
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:3001", channel: "chrome", headless: true, locale: "es-ES", timezoneId: "Europe/Madrid" },
  webServer: { command: "npm run dev:demo", url: "http://localhost:3001/panel", reuseExistingServer: true, timeout: 180_000 },
});
