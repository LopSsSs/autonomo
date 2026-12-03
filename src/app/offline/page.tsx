export default function Offline() {
  return (
    <div className="grid min-h-dvh place-items-center p-6">
      <div className="app-backdrop" aria-hidden />
      <div className="glass-xl max-w-sm text-center">
        <span className="logo-chico mx-auto !h-14 !w-11" />
        <h1 className="mt-3 text-xl font-semibold">Sin conexión</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Puedes seguir escaneando tickets y registrando gastos: se guardan en el dispositivo y se sincronizan cuando vuelva la red.
        </p>
      </div>
    </div>
  );
}
