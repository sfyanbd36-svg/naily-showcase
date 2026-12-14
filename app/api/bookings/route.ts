import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import {
  createBooking,
  logAudit,
  listBookings,
  parseServices,
  normalizeLineItems,
  resolveLineItemPrices,
  findBookingConflict,
  lineItemsTotal,
  type BookingData,
} from "@/lib/data";
import { localDateStr, localTimeStr } from "@/lib/date";
import { hasPermission } from "@/lib/types";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const employeeId = searchParams.get("employee_id");

  const list = user.role === "employee"
    ? await listBookings(user.id)
    : employeeId
      ? await listBookings(employeeId)
      : await listBookings();

  const rows = list.map((b) => ({ ...b, services: parseServices(b.services) }));
  return NextResponse.json(rows);
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (user.role !== "employee" && !hasPermission(user, "bookings_manage")) {
    return NextResponse.json({ error: "ليس لديك صلاحية" }, { status: 403 });
  }

  let body: Partial<BookingData> & { force?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "بيانات غير صحيحة" }, { status: 400 });
  }

  const customer_name = body.customer_name?.trim();
  const items = await resolveLineItemPrices(normalizeLineItems(body.services));

  if (!customer_name) {
    return NextResponse.json({ error: "اكتب اسم الزبونة" }, { status: 400 });
  }

  const customer_phone = body.customer_phone?.trim() || "";
  const date = body.date || localDateStr();
  const time = body.time || localTimeStr();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "التاريخ غير صحيح" }, { status: 400 });
  }
  if (!/^\d{2}:\d{2}$/.test(time)) {
    return NextResponse.json({ error: "الوقت غير صحيح" }, { status: 400 });
  }

  const notes = body.notes?.trim() || null;
  const total_amount = lineItemsTotal(items);
  const discount_amount = Math.min(Math.max(0, Number(body.discount_amount) || 0), total_amount);
  const employee_id = user.role === "employee" ? user.id : body.employee_id || user.id;
  const employee_name = user.role === "employee" ? user.name : body.employee_name || user.name;

  const conflict = body.force === true ? null : await findBookingConflict(employee_id, date, time);
  if (conflict) {
    return NextResponse.json(
      {
        error: `يوجد حجز آخر لنفس الموظفة بنفس الوقت (${conflict.booking_number} — ${conflict.customer_name})`,
      },
      { status: 409 }
    );
  }

  const initial_payment =
    body.initial_payment && Number(body.initial_payment.amount) > 0
      ? { amount: Number(body.initial_payment.amount), payment_method: body.initial_payment.payment_method || "cash" }
      : undefined;

  const booking_number = `NL-${Date.now().toString().slice(-6)}`;
  const created = await createBooking({
    booking_number,
    customer_name,
    customer_phone,
    customer_email: body.customer_email || null,
    notes,
    date,
    time,
    services: items,
    total_amount,
    discount_amount,
    initial_payment,
    employee_id,
    employee_name,
    status: "new",
  });

  await logAudit({
    user_id: user.id,
    user_name: user.name,
    action: "booking_create",
    entity: "booking",
    entity_id: created.id,
    details: `${created.booking_number} — ${created.customer_name}`,
  });
  return NextResponse.json({ ...created, services: parseServices(created.services) }, { status: 201 });
}
