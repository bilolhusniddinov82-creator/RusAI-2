import { PrismaClient } from "@prisma/client";

// One Prisma client per server instance (and per dev hot-reload).
// Accounts, the admin panel and the Telegram bot need DATABASE_URL; without
// it the app keeps running in its original local-only (guest) mode.

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export function dbEnabled() {
  return !!process.env.DATABASE_URL;
}

export function db(): PrismaClient {
  if (!globalForPrisma.prisma) globalForPrisma.prisma = new PrismaClient();
  return globalForPrisma.prisma;
}
