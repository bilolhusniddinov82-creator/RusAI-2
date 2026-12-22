import Link from "next/link";
import { ArrowLeft, Database } from "lucide-react";
import { dbEnabled } from "@/server/db";
import { requireAdmin } from "@/server/admin/access";
import { Logo } from "@/client/components/ui/logo";
import { AdminNav } from "@/client/components/admin/admin-nav";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  if (!dbEnabled()) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="card p-6 max-w-lg text-center space-y-3">
          <Database className="w-8 h-8 mx-auto text-amber-400" />
          <h1 className="text-xl font-bold">Admin panel uchun baza kerak</h1>
          <p className="text-sm text-slate-400">
            Serverda <code className="text-amber-300">DATABASE_URL</code> sozlanmagan. Vercel&apos;da Postgres bazasini
            ulang (masalan, Neon) va <code className="text-amber-300">ADMIN_EMAILS</code> ga o&apos;z emailingizni yozing.
          </p>
          <Link href="/" className="inline-block text-sm text-indigo-400 underline">
            Bosh sahifaga
          </Link>
        </div>
      </div>
    );
  }

  const admin = await requireAdmin();

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      <aside className="md:w-60 shrink-0 border-b-2 md:border-b-0 md:border-r-2 border-slate-800 bg-slate-950 md:h-screen md:sticky md:top-0 p-4 flex md:flex-col gap-3">
        <Link href="/admin" className="flex items-center gap-2 px-1 shrink-0">
          <Logo size={26} />
          <span className="font-extrabold">
            RusAI <span className="text-amber-400 text-xs align-top">admin</span>
          </span>
        </Link>
        <AdminNav />
        <div className="hidden md:block mt-auto space-y-2 text-xs">
          <p className="text-slate-500 truncate px-1">{admin.email}</p>
          <Link href="/dashboard" className="flex items-center gap-1.5 px-1 text-slate-400 hover:text-slate-200">
            <ArrowLeft className="w-3.5 h-3.5" /> Saytga qaytish
          </Link>
        </div>
      </aside>
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8">{children}</main>
    </div>
  );
}
