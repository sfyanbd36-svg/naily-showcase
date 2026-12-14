export type UserRole = "admin" | "manager" | "accountant" | "employee";

export const ROLES: UserRole[] = ["admin", "manager", "accountant", "employee"];

export const LOGIN_ROLES: UserRole[] = ["admin", "accountant", "employee"];

export const ASSIGNABLE_ROLES: UserRole[] = ["admin", "accountant", "employee"];

const ROLE_LABELS: Record<UserRole, string> = {
  admin: "أدمن",
  manager: "مدير",
  accountant: "محاسبة",
  employee: "موظفة",
};

export function roleLabel(role: string): string {
  return ROLE_LABELS[role as UserRole] ?? role;
}

export function isAdmin(role: string): boolean {
  return role === "admin";
}

export function isManagerial(role: string): boolean {
  return role === "admin" || role === "manager";
}

export function canAccessAdminArea(role: string): boolean {
  return role === "admin" || role === "manager" || role === "accountant";
}

export const PERMISSIONS = [
  "bookings_manage",
  "bookings_delete",
  "payments_manage",
  "services_manage",
  "products_manage",
  "reports_view",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_LABELS: Record<Permission, string> = {
  bookings_manage: "الحجوزات — إضافة وتعديل",
  bookings_delete: "الحجوزات — حذف",
  payments_manage: "الكاشير — تسجيل الدفعات",
  services_manage: "الخدمات والأسعار",
  products_manage: "المنتجات والمخزون",
  reports_view: "التقارير",
};

export interface AuthzUser {
  role: string;
  permissions?: string[] | null;
}

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}

export function permissionsFor(user: AuthzUser): Permission[] {
  if (user.role === "admin") return [...PERMISSIONS];
  if (Array.isArray(user.permissions)) return user.permissions.filter(isPermission);
  return [];
}

export function hasPermission(user: AuthzUser, permission: Permission): boolean {
  if (user.role === "admin") return true;
  return permissionsFor(user).includes(permission);
}

export function dashboardPath(role: string, permissions?: string[] | null): string {
  if (canAccessAdminArea(role)) {
    return hasPermission({ role, permissions }, "payments_manage")
      ? "/dashboard/admin/cashier"
      : "/dashboard/admin";
  }
  return "/dashboard/employee";
}

export interface User {
  id: string;
  email: string;
  role: UserRole;
  name: string;
  permissions?: string[] | null;
}

export interface Service {
  id: string;
  name: string;
  price: number;
  duration_minutes: number;
  active: number;
  created_at: string;
}

export interface Product {
  id: string;
  name: string;
  price: number;
  quantity: number;
  active: number;
  barcode?: string | null;
  created_at: string;
}

export interface LineItem {
  type: "service" | "product";
  id?: string;
  name: string;
  price: number;
  qty: number;
}

export function lineItemsTotal(items: LineItem[]): number {
  return items.reduce((sum, i) => sum + i.price * i.qty, 0);
}

export function lineItemNames(items: LineItem[] | string[] | null | undefined): string {
  if (!items || items.length === 0) return "-";
  return items
    .map((i) => (typeof i === "string" ? i : i.qty > 1 ? `${i.name} ×${i.qty}` : i.name))
    .join("، ");
}

export const BOOKING_STATUSES = ["new", "confirmed", "arrived", "completed", "cancelled"] as const;

export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const BOOKING_STATUS_META: Record<BookingStatus, { label: string; className: string }> = {
  new: { label: "محجوز", className: "bg-blue-100 text-primary-800" },
  confirmed: { label: "مثبت", className: "bg-violet-100 text-violet-800" },
  arrived: { label: "حاضر", className: "bg-warning-100 text-warning-800" },
  completed: { label: "مكتمل", className: "bg-success-100 text-success-800" },
  cancelled: { label: "ملغي", className: "bg-danger-100 text-danger-800" },
};

export function isBookingStatus(value: string): value is BookingStatus {
  return (BOOKING_STATUSES as readonly string[]).includes(value);
}

export function bookingStatusMeta(status: string): { label: string; className: string } {
  return BOOKING_STATUS_META[status as BookingStatus] ?? { label: status, className: "bg-neutral-100 text-neutral-600" };
}

export interface Booking {
  id: string;
  booking_number: string;
  customer_name: string;
  customer_phone: string;
  customer_email?: string;
  notes?: string | null;
  date: string;
  time: string;
  services: LineItem[];
  total_amount: number;
  discount_amount: number;
  amount_received: number;
  balance: number;
  employee_id: string;
  employee_name: string;
  status: BookingStatus;
  arrived_at?: string | null;
  completed_at?: string | null;
  created_at: string;
  updated_at: string;
}