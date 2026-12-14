import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { get, run } from "./db";
import { type AppUser } from "./auth";
import { isPermission, type Permission } from "./types";
import type { UserRole } from "./types";
import { SESSION_COOKIE as _SESSION_COOKIE } from "./constants";

export const SESSION_COOKIE = _SESSION_COOKIE;
const SESSION_DAYS = 30;

function parsePermissions(value: unknown): Permission[] | null {
  if (typeof value !== "string" || !value) return null;
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return null;
    return parsed.map(String).filter(isPermission);
  } catch {
    return null;
  }
}

export async function createSession(userId: string): Promise<string> {
  const token = randomBytes(32).toString("hex");
  await run("INSERT INTO sessions (token, user_id) VALUES (?, ?)", token, userId);
  return token;
}

export async function destroySession(token: string): Promise<void> {
  await run("DELETE FROM sessions WHERE token = ?", token);
}

export function cookieHeader(token: string): string {
  const expires = new Date(Date.now() + SESSION_DAYS * 86400 * 1000).toUTCString();
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax${secure}; Expires=${expires}`;
}

export function clearCookieHeader(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export async function getSessionUserFromToken(token: string | undefined): Promise<AppUser | null> {
  if (!token) return null;
  const row = await get<Record<string, unknown>>(
    `SELECT s.token, u.id, u.email, u.name, u.role, u.permissions
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = ?`,
    token
  );
  if (!row) return null;
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    role: String(row.role) as UserRole,
    permissions: parsePermissions(row.permissions),
  };
}

export async function getSessionUser(): Promise<AppUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  const user = await getSessionUserFromToken(token);
  if (!user && token) {
    await destroySession(token);
  }
  return user;
}

export async function currentUserId(): Promise<string | null> {
  const user = await getSessionUser();
  return user?.id ?? null;
}
