// Arranca la app en MODO DEMO (sin login, datos de ejemplo en memoria) en http://localhost:3001.
// Solo para desarrollo local: el modo demo nunca se activa en un build de producción.
import { spawn } from "node:child_process";
const hijo = spawn("npx", ["next", "dev", "-p", "3001"], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, NEXT_PUBLIC_DEMO: "1" },
});
hijo.on("exit", (c) => process.exit(c ?? 0));
