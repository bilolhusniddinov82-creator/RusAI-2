// Vercel build: generate the Prisma client, apply database migrations when a
// database is configured, then build Next.js. Without DATABASE_URL the site
// still builds and runs in its local-only (guest) mode.
import { execSync } from "node:child_process";

const run = (cmd) => execSync(cmd, { stdio: "inherit" });

run("npx prisma generate");
if (process.env.DATABASE_URL) {
  run("npx prisma migrate deploy");
} else {
  console.warn("[vercel-build] DATABASE_URL is not set — skipping migrations (accounts/admin/bot disabled).");
}
run("npx next build");
