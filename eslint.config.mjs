// ESLint (flat config) con las reglas de Next.js + TypeScript estricto: `any` explícito prohibido.
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

export default [
  { ignores: [".next/**", ".next-demo/**", ".next-build/**", "node_modules/**", "public/**", "graphify-out/**", "playwright-report/**", "test-results/**", "next-env.d.ts", "worker/**"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
    },
  },
  // Netlify exige 'export default' de la función; los ficheros de configuración también.
  { files: ["netlify/functions/**", "*.config.*"], rules: { "import/no-anonymous-default-export": "off" } },
  // Vista previa del logo: es un blob local (URL.createObjectURL), next/image no aporta nada.
  { files: ["src/features/ajustes/ajustes-view.tsx"], rules: { "@next/next/no-img-element": "off" } },
];
