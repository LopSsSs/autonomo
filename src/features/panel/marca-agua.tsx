/**
 * Marca de agua con la cabeza del logo para tarjetas hero y estados vacíos.
 * Se envuelve en un contenedor absoluto porque `.glass-xl > *` fuerza `position: relative` en los hijos directos
 * y rompería el posicionamiento de `.logo-marca`.
 * El contenedor padre (Panel/Card) debe usar `overflow-hidden`.
 */
export function MarcaAgua() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-[inherit]">
      <div className="logo-marca logo-marca--tarjeta" />
    </div>
  );
}
