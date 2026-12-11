import animate from "tailwindcss-animate";
import type { Config } from "tailwindcss";

/** Autónomo — tokens de Tailwind (Liquid Glass + naranja). Variables HSL en src/app/globals.css */
const config: Config = {
  darkMode: ["class"],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    container: { center: true, padding: "1rem", screens: { "2xl": "1400px" } },
    extend: {
      colors: {
        border: "hsl(var(--border) / <alpha-value>)",
        input: "hsl(var(--input) / <alpha-value>)",
        ring: "hsl(var(--ring) / <alpha-value>)",
        background: "hsl(var(--background) / <alpha-value>)",
        foreground: "hsl(var(--foreground) / <alpha-value>)",
        primary: { DEFAULT: "hsl(var(--primary) / <alpha-value>)", foreground: "hsl(var(--primary-foreground) / <alpha-value>)" },
        secondary: { DEFAULT: "hsl(var(--secondary) / <alpha-value>)", foreground: "hsl(var(--secondary-foreground) / <alpha-value>)" },
        destructive: { DEFAULT: "hsl(var(--destructive) / <alpha-value>)", foreground: "hsl(var(--destructive-foreground) / <alpha-value>)" },
        muted: { DEFAULT: "hsl(var(--muted) / <alpha-value>)", foreground: "hsl(var(--muted-foreground) / <alpha-value>)" },
        accent: { DEFAULT: "hsl(var(--accent) / <alpha-value>)", foreground: "hsl(var(--accent-foreground) / <alpha-value>)" },
        popover: { DEFAULT: "hsl(var(--popover) / <alpha-value>)", foreground: "hsl(var(--popover-foreground) / <alpha-value>)" },
        card: { DEFAULT: "hsl(var(--card) / <alpha-value>)", foreground: "hsl(var(--card-foreground) / <alpha-value>)" },
        success: "hsl(var(--success) / <alpha-value>)",
        warning: "hsl(var(--warning) / <alpha-value>)",
        carbon: { 950: "#0C0C0F", 900: "#131316", 800: "#1B1B1F", 700: "#26262B" },
        naranja: { 300: "#FDBA74", 400: "#FB923C", 500: "#F97316", 600: "#EA580C" },
      },
      borderRadius: {
        lg: "var(--radius)", md: "calc(var(--radius) - 4px)", sm: "calc(var(--radius) - 8px)",
        chip: "var(--r-chip)", card: "var(--r-card)", panel: "var(--r-panel)", sheet: "var(--r-sheet)", pill: "var(--r-pill)",
      },
      boxShadow: {
        ventana: "var(--sombra-ventana)", tarjeta: "var(--sombra-tarjeta)", int: "var(--sombra-int)", "glow-naranja": "var(--glow-naranja)",
      },
      backgroundImage: { "grad-primario": "var(--grad-primario)" },
      fontFamily: {
        sans: ["var(--font-sans)", "-apple-system", "SF Pro Display", "Segoe UI", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "Georgia", "serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      keyframes: {
        "flotar": { "0%,100%": { transform: "translateY(0)" }, "50%": { transform: "translateY(-6px)" } },
        "aparecer": { from: { opacity: "0", transform: "translateY(8px) scale(.985)" }, to: { opacity: "1", transform: "none" } },
        // Despliegue: la pestaña baja desde su borde superior, como una persiana que se abre.
        "desplegar": {
          from: { opacity: "0", transform: "translateY(-14px) scaleY(.82)", clipPath: "inset(0 0 100% 0 round 1.5rem)" },
          to: { opacity: "1", transform: "none", clipPath: "inset(0 0 0 0 round 1.5rem)" },
        },
      },
      animation: {
        flotar: "flotar 6s ease-in-out infinite",
        aparecer: "aparecer .35s cubic-bezier(.2,.9,.3,1) backwards",
        desplegar: "desplegar .42s cubic-bezier(.2,.9,.3,1) backwards",
      },
    },
  },
  plugins: [animate],
};
export default config;
