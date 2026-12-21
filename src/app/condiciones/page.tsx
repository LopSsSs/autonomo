import Link from "next/link";

export const metadata = {
  title: "Condiciones del Servicio · Autónomo",
};

export default function CondicionesPage() {
  return (
    <div className="relative min-h-dvh px-4 py-12">
      <div className="app-backdrop" aria-hidden />
      <div className="relative z-10 mx-auto max-w-2xl space-y-6">
        <div className="glass-xl space-y-5">
          <div className="flex items-center justify-between gap-3">
            <h1 className="font-display text-3xl tracking-tight">Condiciones del Servicio</h1>
            <Link href="/login" className="glass-btn !px-3 !py-1.5 !text-xs">
              Volver al acceso
            </Link>
          </div>
          <p className="text-sm text-muted-foreground">
            El uso de la aplicación web <strong>Autónomo</strong> implica la aceptación de las siguientes condiciones básicas.
          </p>
          <section className="space-y-2 text-sm">
            <h2 className="text-base font-semibold">1. Objeto del servicio</h2>
            <p className="text-muted-foreground">
              Autónomo es una herramienta de apoyo para la gestión de presupuestos, facturas, gastos, cobros y borradores fiscales de autónomos y pymes en España.
            </p>
          </section>
          <section className="space-y-2 text-sm">
            <h2 className="text-base font-semibold">2. Responsabilidad fiscal</h2>
            <p className="text-muted-foreground">
              Cada usuario es responsable de la veracidad de los datos introducidos y de revisar sus autoliquidaciones ante la Agencia Tributaria antes de presentarlas.
            </p>
          </section>
          <section className="space-y-2 text-sm">
            <h2 className="text-base font-semibold">3. Cuentas independientes</h2>
            <p className="text-muted-foreground">
              Cada correo electrónico crea un espacio de trabajo separado. El usuario es responsable de mantener la confidencialidad de sus credenciales y del acceso a su dispositivo.
            </p>
          </section>
          <section className="space-y-2 text-sm">
            <h2 className="text-base font-semibold">4. Contacto</h2>
            <p className="text-muted-foreground">
              Para cualquier consulta sobre el servicio, escribe a{" "}
              <a href="mailto:david.iglesiaslopes62@gmail.com" className="texto-acento underline">
                david.iglesiaslopes62@gmail.com
              </a>
              .
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
