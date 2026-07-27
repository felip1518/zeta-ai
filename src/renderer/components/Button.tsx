import type { ButtonHTMLAttributes, ReactNode } from "react";

export function Button({
  children,
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode; variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  const variants = {
    primary: "bg-accent text-zinc-950 hover:bg-orange-300 border-orange-300/30",
    secondary: "bg-white/8 text-zinc-100 hover:bg-white/12 border-white/10",
    ghost: "bg-transparent text-zinc-300 hover:bg-white/8 border-transparent",
    danger: "bg-red-500/12 text-red-200 hover:bg-red-500/18 border-red-400/20"
  };

  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
