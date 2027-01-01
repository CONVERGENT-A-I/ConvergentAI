// Shared helpers for the LiveAgent admin scripts.
import { prisma } from '../services/database.js';

export function arg(name: string, required = true): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  const v = i >= 0 ? process.argv[i + 1] : undefined;
  if (required && (!v || v.startsWith('--'))) throw new Error(`Missing --${name}`);
  return v && !v.startsWith('--') ? v : undefined;
}

export const hasFlag = (name: string): boolean => process.argv.includes(`--${name}`);

export function db(): any {
  if (!prisma) throw new Error('Database not available: check DATABASE_URL and run `npm run prisma:generate`.');
  return prisma;
}

export function checkPassword(password: string): void {
  if (password.length < 12) throw new Error('Password must be at least 12 characters');
}

export async function run(main: () => Promise<void>): Promise<void> {
  try {
    await main();
  } catch (e) {
    console.error(`✖ ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  } finally {
    await prisma?.$disconnect();
  }
}
