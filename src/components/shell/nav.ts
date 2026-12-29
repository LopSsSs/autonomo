import { LayoutDashboard, FileText, Receipt, Wallet, Landmark, Users, FolderKanban, Megaphone, Calculator, Settings, Waves, type LucideIcon } from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; principal?: boolean };

export const NAV: NavItem[] = [
  { href: "/panel", label: "Panel", icon: LayoutDashboard, principal: true },
  { href: "/facturacion", label: "Facturación", icon: FileText, principal: true },
  { href: "/presupuestos", label: "Cotizador", icon: Calculator },
  { href: "/gastos", label: "Gastos", icon: Receipt, principal: true },
  { href: "/cobros", label: "Cobros", icon: Wallet },
  { href: "/fiscal", label: "Fiscal", icon: Landmark, principal: true },
  { href: "/clientes", label: "Clientes", icon: Users },
  { href: "/proyectos", label: "Proyectos", icon: FolderKanban },
  { href: "/piscinas", label: "Piscinas", icon: Waves },
  { href: "/campanas", label: "Campañas", icon: Megaphone },
  { href: "/ajustes", label: "Ajustes", icon: Settings },
];
