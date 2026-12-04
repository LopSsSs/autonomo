/** @type {import('next').NextConfig} */
const cabecerasSeguridad = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
];

const nextConfig = {
  reactStrictMode: true,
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
