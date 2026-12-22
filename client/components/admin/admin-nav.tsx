"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Mic, Send, Settings2, Users } from "lucide-react";
import { cn } from "@/shared/utils";

const ITEMS = [
  { href: "/admin", label: "Umumiy", icon: BarChart3 },
  { href: "/admin/users", label: "Foydalanuvchilar", icon: Users },
  { href: "/admin/sessions", label: "Speaking darslar", icon: Mic },
  { href: "/admin/telegram", label: "Telegram bot", icon: Send },
  { href: "/admin/system", label: "Tizim", icon: Settings2 },
];

export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav className="flex md:flex-col gap-1 overflow-x-auto -mx-1 px-1 md:mx-0 md:px-0">
      {ITEMS.map(({ href, label, icon: Icon }) => {
        const active = href === "/admin" ? pathname === "/admin" : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            className={cn(
              "flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition-colors",
              active ? "bg-indigo-500/15 text-indigo-300" : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            )}
          >
            <Icon className="w-4 h-4 shrink-0" /> {label}
          </Link>
        );
      })}
    </nav>
  );
}
