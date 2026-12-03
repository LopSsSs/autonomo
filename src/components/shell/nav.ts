import { LayoutDashboard, FileText, Receipt, Wallet, Landmark, Users, FolderKanban, Settings, type LucideIcon } from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; principal?: boolean };

export const NAV: NavItem[] = [
  { href: "/panel", label: "Panel", icon: LayoutDashboard, principal: true },
  { href: "/facturacion", label: "Facturación", icon: FileText, principal: true },
  { href: "/gastos", label: "Gastos", icon: Receipt, principal: true },
  { href: "/cobros", label: "Cobros", icon: Wallet },
  { href: "/fiscal", label: "Fiscal", icon: Landmark, principal: true },
  { href: "/clientes", label: "Clientes", icon: Users },
  { href: "/proyectos", label: "Proyectos", icon: FolderKanban },
  { href: "/ajustes", label: "Ajustes", icon: Settings },
];
