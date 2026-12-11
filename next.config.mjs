/** @type {import('next').NextConfig} */
const cabecerasSeguridad = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // CSP completa en modo SOLO INFORME: no bloquea nada (no puede romper la app); muestra en la consola qué
  // bloquearía. Cuando no aparezcan avisos en producción se cambiará a «Content-Security-Policy».
  {
    key: "Content-Security-Policy-Report-Only",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://*.supabase.co",
      "font-src 'self' data:",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://generativelanguage.googleapis.com",
      "worker-src 'self' blob:",
      "frame-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  },
];

const nextConfig = {
  reactStrictMode: true,
  // Identificador de la versión publicada (Netlify lo da en cada despliegue). En local vale siempre «dev»: no avisa de nada.
  env: { NEXT_PUBLIC_BUILD_ID: process.env.DEPLOY_ID || process.env.COMMIT_REF || "dev" },
  // El modo demo local (npm run dev:demo) compila en su propia carpeta para poder convivir con `npm run dev`.
  ...(process.env.NEXT_PUBLIC_DEMO === "1" ? { distDir: ".next-demo" } : {}),
  // Compilación de verificación en paralelo a `npm run dev` (p. ej. NEXT_DIST_DIR=.next-build npm run build).
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  async headers() {
    return [{ source: "/:path*", headers: cabecerasSeguridad }];
  },
  eslint: { ignoreDuringBuilds: true },
  serverExternalPackages: ["@react-pdf/renderer", "pdfkit"],
  // pdfkit carga sus fuentes estándar (Helvetica…) con require dinámico: el trazado de ficheros no las ve
  // y en Netlify faltaban, tumbando la función del servidor. Se incluyen a mano.
  outputFileTracingIncludes: {
    "/**": ["./node_modules/pdfkit/js/standard-fonts/**", "./node_modules/pdfkit/js/data/**"],
  },
};
export default nextConfig;
