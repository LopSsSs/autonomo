import Link from "next/link";

export const metadata = {
  title: "Política de Privacidad · Autónomo",
};

export default function PrivacidadPage() {
  return (
    <div className="relative min-h-dvh px-4 py-12">
      <div className="app-backdrop" aria-hidden />
      <div className="relative z-10 mx-auto max-w-2xl space-y-6">
        <div className="glass-xl space-y-5">
          <div className="flex items-center justify-between gap-3">
            <h1 className="font-display text-3xl tracking-tight">Política de Privacidad</h1>
            <Link href="/login" className="glass-btn !px-3 !py-1.5 !text-xs">
              Volver al acceso
            </Link>
          </div>
          <p className="text-sm text-muted-foreground">
            En <strong>Autónomo</strong> respetamos tu privacidad y protegemos tus datos fiscales y de facturación conforme al Reglamento General de Protección de Datos (RGPD).
          </p>
          <section className="space-y-2 text-sm">
            <h2 className="text-base font-semibold">1. Datos que recopilamos</h2>
            <p className="text-muted-foreground">
              Únicamente tratamos tu dirección de correo electrónico para identificarte (mediante registro directo o inicio de sesión con Google) y los datos de empresa, clientes, facturas, gastos y fiscalidad que tú introduces en la aplicación.
            </p>
          </section>
          <section className="space-y-2 text-sm">
            <h2 className="text-base font-semibold">2. Aislamiento total entre cuentas</h2>
            <p className="text-muted-foreground">
              Cada cuenta registrada dispone de su propio espacio independiente y vacío. El acceso a la base de datos está restringido mediante seguridad a nivel de fila (Row Level Security), garantizando que los datos de un usuario nunca son visibles ni accesibles por otros usuarios.
            </p>
          </section>
          <section className="space-y-2 text-sm">
            <h2 className="text-base font-semibold">3. Acceso biométrico en el dispositivo</h2>
            <p className="text-muted-foreground">
              Si activas el desbloqueo con huella o Face ID en tu móvil, la verificación biométrica se realiza íntegramente en el hardware de tu dispositivo (WebAuthn). La aplicación nunca almacena ni transmite datos biométricos ni contraseñas en claro.
            </p>
          </section>
          <section className="space-y-2 text-sm">
            <h2 className="text-base font-semibold">4. Contacto y derechos</h2>
            <p className="text-muted-foreground">
              Puedes solicitar el acceso, rectificación o eliminación de tus datos escribiendo a{" "}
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
