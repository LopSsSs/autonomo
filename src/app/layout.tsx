import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/providers/toast-provider";
import { PwaRegister } from "@/components/pwa-register";
import { ActualizarVersion } from "@/components/actualizar-version";

export const metadata: Metadata = {
  title: "Autónomo · Facturación y gestión para autónomos",
  description: "Facturación legal con Veri*factu, gastos con escáner, modelos fiscales y gestión de clientes para autónomos y pymes de España.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/icon-192.png", apple: "/icons/icon-192.png" },
  appleWebApp: { capable: true, title: "Autónomo", statusBarStyle: "black-translucent" },
};
export const viewport: Viewport = { themeColor: "#09090c", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className="dark">
      <body>
        <ToastProvider>{children}</ToastProvider>
        <PwaRegister />
        <ActualizarVersion />
      </body>
    </html>
  );
}
