import { createClient, type Client, type InStatement, type InValue } from "@libsql/client";
import { randomUUID } from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import { hashPassword } from "./password";

const TURSO_URL = process.env.TURSO_DATABASE_URL?.trim() || "";
const TURSO_TOKEN = process.env.TURSO_AUTH_TOKEN?.trim() || "";
const USE_REMOTE = TURSO_URL.length > 0;

function createDbClient(): Client {
  if (USE_REMOTE) {
    return createClient({ url: TURSO_URL, authToken: TURSO_TOKEN || undefined });
  }
  const dataDir = path.join(process.cwd(), "data");
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  return createClient({ url: `file:${path.join(dataDir, "salon.db")}` });
}

let clientRef: Client | null = null;

function client(): Client {
  if (!clientRef) clientRef = createDbClient();
  return clientRef;
}

const SCHEMA: string[] = [
  `PRAGMA foreign_keys = ON`,
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    pin_hash TEXT,
    role TEXT NOT NULL DEFAULT 'employee' CHECK (role IN ('admin', 'manager', 'accountant', 'employee')),
    permissions TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS audit_log (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    user_name TEXT,
    action TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id TEXT,
    details TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at)`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS services (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    price REAL NOT NULL DEFAULT 0,
    duration_minutes INTEGER NOT NULL DEFAULT 30,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    price REAL NOT NULL DEFAULT 0,
    quantity INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS bookings (
    id TEXT PRIMARY KEY,
    booking_number TEXT UNIQUE NOT NULL,
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    customer_email TEXT,
    notes TEXT,
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    services TEXT NOT NULL DEFAULT '[]',
    total_amount REAL NOT NULL DEFAULT 0,
    discount_amount REAL NOT NULL DEFAULT 0,
    amount_received REAL NOT NULL DEFAULT 0,
    balance REAL NOT NULL DEFAULT 0,
    employee_id TEXT NOT NULL,
    employee_name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'confirmed', 'arrived', 'completed', 'cancelled')),
    arrived_at TEXT,
    completed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_bookings_date ON bookings(date)`,
  `CREATE INDEX IF NOT EXISTS idx_bookings_employee ON bookings(employee_id)`,
  `CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status)`,
  `CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    amount REAL NOT NULL,
    payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'card', 'transfer')),
    employee_id TEXT NOT NULL,
    employee_name TEXT NOT NULL,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_payments_booking ON payments(booking_id)`,
  `CREATE TABLE IF NOT EXISTS product_sales (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    name TEXT NOT NULL,
    qty INTEGER NOT NULL,
    unit_price REAL NOT NULL,
    total REAL NOT NULL,
    payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'card', 'transfer')),
    employee_id TEXT NOT NULL,
    employee_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_product_sales_created ON product_sales(created_at)`,
  `CREATE TABLE IF NOT EXISTS service_sales (
    id TEXT PRIMARY KEY,
    sale_ref TEXT NOT NULL,
    service_id TEXT NOT NULL,
    name TEXT NOT NULL,
    qty INTEGER NOT NULL,
    unit_price REAL NOT NULL,
    total REAL NOT NULL,
    payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'card', 'transfer')),
    employee_id TEXT NOT NULL,
    employee_name TEXT NOT NULL,
    customer_name TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_service_sales_created ON service_sales(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_service_sales_ref ON service_sales(sale_ref)`,
  `CREATE TABLE IF NOT EXISTS shifts (
    id TEXT PRIMARY KEY,
    shift_number INTEGER NOT NULL UNIQUE,
    start_time TEXT NOT NULL,
    end_time TEXT,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    report_json TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_shifts_status ON shifts(status)`,
  `CREATE INDEX IF NOT EXISTS idx_shifts_start ON shifts(start_time)`,
  `CREATE TABLE IF NOT EXISTS attendance (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_name TEXT NOT NULL,
    date TEXT NOT NULL,
    clock_in TEXT,
    clock_out TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(date)`,
  `CREATE INDEX IF NOT EXISTS idx_attendance_user ON attendance(user_id, date)`,
  `CREATE TABLE IF NOT EXISTS shift_expenses (
    id TEXT PRIMARY KEY,
    shift_id TEXT NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('withdrawal', 'expense')),
    category TEXT NOT NULL,
    amount REAL NOT NULL,
    recipient TEXT,
    note TEXT,
    employee_id TEXT NOT NULL,
    employee_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_shift_expenses_shift ON shift_expenses(shift_id)`,
  `CREATE INDEX IF NOT EXISTS idx_shift_expenses_type ON shift_expenses(type)`,
];

type Row = Record<string, unknown>;

function toRow(columns: string[], values: readonly unknown[]): Row {
  const row: Row = {};
  columns.forEach((name, index) => {
    row[name] = values[index];
  });
  return row;
}

async function exec(sql: string, args: InValue[] = []) {
  return client().execute({ sql, args });
}

async function rawAll(sql: string, args: InValue[] = []): Promise<Row[]> {
  const result = await exec(sql, args);
  return result.rows.map((row) => toRow(result.columns, row as unknown as unknown[]));
}

async function rawRun(sql: string, args: InValue[] = []): Promise<number> {
  const result = await exec(sql, args);
  return Number(result.rowsAffected ?? 0);
}

async function tableColumns(table: string): Promise<string[]> {
  const rows = await rawAll(`PRAGMA table_info(${table})`);
  return rows.map((r) => String(r.name));
}

async function migrateRoles() {
  const rows = await rawAll(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'"
  );
  const sql = String(rows[0]?.sql ?? "");
  if (sql.includes("accountant")) return;

  await exec("PRAGMA foreign_keys = OFF");
  await exec(`
    CREATE TABLE users_new (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      pin_hash TEXT,
      role TEXT NOT NULL DEFAULT 'employee' CHECK (role IN ('admin', 'manager', 'accountant', 'employee')),
      permissions TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
  await exec(`
    INSERT INTO users_new (id, email, name, password_hash, pin_hash, role, created_at)
      SELECT id, email, name, password_hash, pin_hash, role, created_at FROM users
  `);
  await exec("DROP TABLE users");
  await exec("ALTER TABLE users_new RENAME TO users");
  await exec("PRAGMA foreign_keys = ON");
}

async function migrateBookingStatuses() {
  const rows = await rawAll(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'bookings'"
  );
  const sql = String(rows[0]?.sql ?? "");
  if (sql.includes("'arrived'")) return;

  const statements: InStatement[] = [
    "PRAGMA foreign_keys = OFF",
    "DROP TABLE IF EXISTS payments_backup",
    "CREATE TABLE payments_backup AS SELECT * FROM payments",
    `CREATE TABLE bookings_new (
      id TEXT PRIMARY KEY,
      booking_number TEXT UNIQUE NOT NULL,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      customer_email TEXT,
      notes TEXT,
      date TEXT NOT NULL,
      time TEXT NOT NULL,
      services TEXT NOT NULL DEFAULT '[]',
      total_amount REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      amount_received REAL NOT NULL DEFAULT 0,
      balance REAL NOT NULL DEFAULT 0,
      employee_id TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'confirmed', 'arrived', 'completed', 'cancelled')),
      arrived_at TEXT,
      completed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `INSERT INTO bookings_new
      (id, booking_number, customer_name, customer_phone, customer_email, notes, date, time,
       services, total_amount, discount_amount, amount_received, balance, employee_id, employee_name, status,
       arrived_at, completed_at, created_at, updated_at)
      SELECT id, booking_number, customer_name, customer_phone, customer_email, notes, date, time,
       services, total_amount, discount_amount, amount_received, balance, employee_id, employee_name, status,
       NULL, NULL, created_at, updated_at FROM bookings`,
    "DROP TABLE bookings",
    "ALTER TABLE bookings_new RENAME TO bookings",
    "CREATE INDEX IF NOT EXISTS idx_bookings_date ON bookings(date)",
    "CREATE INDEX IF NOT EXISTS idx_bookings_employee ON bookings(employee_id)",
    "CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status)",
    "DELETE FROM payments",
    "INSERT INTO payments SELECT * FROM payments_backup",
    "DROP TABLE payments_backup",
    "PRAGMA foreign_keys = ON",
  ];
  await client().batch(statements, "write");
}

async function migrate() {
  const userColumns = await tableColumns("users");
  if (!userColumns.includes("pin_hash")) {
    await exec("ALTER TABLE users ADD COLUMN pin_hash TEXT");
  }
  if (!userColumns.includes("permissions")) {
    await exec("ALTER TABLE users ADD COLUMN permissions TEXT");
  }
  const bookingColumns = await tableColumns("bookings");
  if (!bookingColumns.includes("notes")) {
    await exec("ALTER TABLE bookings ADD COLUMN notes TEXT");
  }
  if (!bookingColumns.includes("discount_amount")) {
    await exec("ALTER TABLE bookings ADD COLUMN discount_amount REAL NOT NULL DEFAULT 0");
  }
  if (!bookingColumns.includes("arrived_at")) {
    await exec("ALTER TABLE bookings ADD COLUMN arrived_at TEXT");
  }
  if (!bookingColumns.includes("completed_at")) {
    await exec("ALTER TABLE bookings ADD COLUMN completed_at TEXT");
  }
  const productColumns = await tableColumns("products");
  if (!productColumns.includes("barcode")) {
    await exec("ALTER TABLE products ADD COLUMN barcode TEXT");
  }
  await migrateRoles();
  await migrateBookingStatuses();
}

async function seedServices() {
  const rows = await rawAll("SELECT COUNT(*) AS count FROM services");
  if (Number(rows[0]?.count ?? 0) > 0) return;
  for (const [name, price, minutes] of DEFAULT_SERVICES) {
    await rawRun(
      "INSERT INTO services (id, name, price, duration_minutes, active) VALUES (?, ?, ?, ?, 1)",
      [newId(), name, price, minutes]
    );
  }
}

async function seedProducts() {
  const rows = await rawAll("SELECT COUNT(*) AS count FROM products");
  if (Number(rows[0]?.count ?? 0) > 0) return;
  for (const [name, price, quantity] of DEFAULT_PRODUCTS) {
    await rawRun(
      "INSERT INTO products (id, name, price, quantity, active) VALUES (?, ?, ?, ?, 1)",
      [newId(), name, price, quantity]
    );
  }
}

async function seedAdmin() {
  const rows = await rawAll("SELECT COUNT(*) AS count FROM users");
  if (Number(rows[0]?.count ?? 0) > 0) return;
  await rawRun(
    `INSERT INTO users (id, email, name, password_hash, pin_hash, role)
     VALUES (?, ?, ?, ?, ?, 'admin')`,
    [newId(), "admin@naily.local", "الإدارة", hashPassword("admin1234"), hashPassword(DEFAULT_PIN)]
  );
}

let ready: Promise<void> | null = null;

async function initialize(): Promise<void> {
  if (!USE_REMOTE) {
    await exec("PRAGMA journal_mode = WAL");
    await exec("PRAGMA busy_timeout = 8000");
  }
  for (const statement of SCHEMA) {
    await exec(statement);
  }
  await migrate();
  await seedServices();
  await seedProducts();
  await seedAdmin();
}

export function ensureDb(): Promise<void> {
  if (!ready) {
    ready = initialize().catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}

export const DEFAULT_PIN = "0000";

export function newId(): string {
  return randomUUID();
}

export function now(): string {
  return new Date().toISOString();
}

export async function get<T>(sql: string, ...params: InValue[]): Promise<T | null> {
  await ensureDb();
  const rows = await rawAll(sql, params);
  return (rows[0] as unknown as T) ?? null;
}

export async function all<T>(sql: string, ...params: InValue[]): Promise<T[]> {
  await ensureDb();
  const rows = await rawAll(sql, params);
  return rows as unknown as T[];
}

export async function run(sql: string, ...params: InValue[]): Promise<{ changes: number }> {
  await ensureDb();
  const changes = await rawRun(sql, params);
  return { changes };
}

export async function batch(statements: InStatement[]): Promise<{ rowsAffected: number }[]> {
  await ensureDb();
  const results = await client().batch(statements, "write");
  return results.map((r) => ({ rowsAffected: r.rowsAffected }));
}

export const DEFAULT_SERVICES: [string, number, number][] = [
  ["مناكير كلاسيك", 8000, 30],
  ["مناكير جل", 15000, 45],
  ["بديكير", 15000, 45],
  ["تركيب أظافر", 25000, 90],
  ["تعبئة أظافر", 15000, 60],
  ["جل بولي", 30000, 120],
  ["نزع أظافر", 5000, 20],
  ["تصميم ورسم أظافر", 10000, 30],
  ["فرنش", 12000, 45],
  ["حف حواجب", 5000, 15],
  ["تاتو حواجب", 150000, 120],
];

export const DEFAULT_PRODUCTS: [string, number, number][] = [
  ["مزيل طلاء أظافر", 3000, 10],
  ["غراء أظافر", 4000, 15],
  ["زيت عناية بالأظافر", 6000, 12],
  ["مبرد أظافر", 2000, 20],
  ["كريم مرطب لليدين", 7000, 10],
];
