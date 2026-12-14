import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { hasPermission } from "@/lib/types";
import { localDateStr, localDayRange } from "@/lib/date";
import {
  getAllShifts,
  getShiftReport,
  getRangeReport,
} from "@/lib/data";
import { all } from "@/lib/db";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!hasPermission(user, "reports_view")) {
    return NextResponse.json({ error: "ليس لديك صلاحية" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const type = searchParams.get("type") || "shifts";
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const shiftId = searchParams.get("shift_id");
  const format = searchParams.get("format"); // json, csv

  if (type === "shifts") {
    const shifts = (await getAllShifts()).map((s) => ({
      id: s.id,
      shift_number: s.shift_number,
      start_time: s.start_time,
      end_time: s.end_time,
      status: s.status,
      created_at: s.created_at,
    }));
    return NextResponse.json({ shifts });
  }

  if (type === "shift_report" && shiftId) {
    const report = await getShiftReport(parseInt(shiftId));
    if (!report) return NextResponse.json({ error: "الفترة غير موجودة" }, { status: 404 });
    return NextResponse.json({ report });
  }

  if (type === "expenses") {
    const rangeFrom = from || "2000-01-01";
    const rangeTo = to || localDateStr();
    const report = await getRangeReport(rangeFrom, rangeTo);
    const result = {
      period: { from: from || "البداية", to: to || "الآن" },
      withdrawals_total: report.withdrawals_total,
      expenses_total: report.expenses_total,
      expenses_all: report.expenses_all,
      expenses: report.expenses,
    };

    if (format === "csv") {
      const lines = ["تقرير المصاريف والسحوبات"];
      lines.push(`من,${result.period.from}`);
      lines.push(`إلى,${result.period.to}`);
      lines.push(`السحوبات,${result.withdrawals_total}`);
      lines.push(`المصاريف,${result.expenses_total}`);
      lines.push(`المجموع المخصوم,${result.expenses_all}`);
      lines.push("");
      lines.push("النوع,التصنيف,المبلغ,المستلم/الجهة,ملاحظة,المسجّل,الوقت");
      for (const e of result.expenses) {
        const typeLabel = e.type === "withdrawal" ? "سحب" : "مصروف";
        lines.push([typeLabel, e.category, e.amount, e.recipient ?? "", e.note ?? "", e.employee_name, e.created_at].join(","));
      }
      return new NextResponse(`\uFEFF${lines.join("\n")}`, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="expenses-${rangeFrom}_${rangeTo}.csv"`,
        },
      });
    }

    return NextResponse.json({ report: result });
  }

  if (type === "year_breakdown") {
    const yearParam = searchParams.get("year");
    const year = /^\d{4}$/.test(yearParam ?? "") ? Number(yearParam) : Number(localDateStr().slice(0, 4));
    const { startISO, endISO } = localDayRange(`${year}-01-01`, `${year}-12-31`);

    const bookings = await all<Record<string, unknown>>(
      "SELECT total_amount, discount_amount, balance, created_at FROM bookings WHERE created_at >= ? AND created_at <= ?",
      startISO,
      endISO
    );
    const payments = await all<Record<string, unknown>>(
      "SELECT amount, payment_method, created_at FROM payments WHERE created_at >= ? AND created_at <= ?",
      startISO,
      endISO
    );
    const sales = await all<Record<string, unknown>>(
      "SELECT total, payment_method, created_at FROM product_sales WHERE created_at >= ? AND created_at <= ?",
      startISO,
      endISO
    );
    const serviceSales = await all<Record<string, unknown>>(
      "SELECT total, payment_method, created_at FROM service_sales WHERE created_at >= ? AND created_at <= ?",
      startISO,
      endISO
    );
    const num = (v: unknown) => Number(v ?? 0) || 0;
    const monthOf = (iso: unknown) => localDateStr(new Date(String(iso))).slice(0, 7);

    const map = new Map<string, {
      month: string; bookings: number; booked: number; received: number;
      cash: number; card: number; transfer: number;
    }>();
    const bucket = (month: string) => {
      let row = map.get(month);
      if (!row) {
        row = { month, bookings: 0, booked: 0, received: 0, cash: 0, card: 0, transfer: 0 };
        map.set(month, row);
      }
      return row;
    };

    for (const b of bookings) {
      const row = bucket(monthOf(b.created_at));
      row.bookings += 1;
      row.booked += num(b.total_amount) - num(b.discount_amount);
    }
    for (const p of payments) {
      const row = bucket(monthOf(p.created_at));
      const amount = num(p.amount);
      row.received += amount;
      const method = String(p.payment_method);
      if (method === "cash") row.cash += amount;
      else if (method === "card") row.card += amount;
      else if (method === "transfer") row.transfer += amount;
    }
    for (const sale of sales) {
      const row = bucket(monthOf(sale.created_at));
      const amount = num(sale.total);
      row.received += amount;
      const method = String(sale.payment_method);
      if (method === "cash") row.cash += amount;
      else if (method === "card") row.card += amount;
      else if (method === "transfer") row.transfer += amount;
    }
    for (const sale of serviceSales) {
      const row = bucket(monthOf(sale.created_at));
      const amount = num(sale.total);
      row.received += amount;
      const method = String(sale.payment_method);
      if (method === "cash") row.cash += amount;
      else if (method === "card") row.card += amount;
      else if (method === "transfer") row.transfer += amount;
    }
    const months = [...map.values()]
      .sort((a, b) => a.month.localeCompare(b.month));

    if (format === "csv") {
      const lines = ["الشهر,الحجوزات,المحجوز,المستلم,كاش,بطاقة,تحويل"];
      for (const m of months) {
        lines.push([m.month, m.bookings, m.booked, m.received, m.cash, m.card, m.transfer].join(","));
      }
      return new NextResponse(`\uFEFF${lines.join("\n")}`, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="year-${year}.csv"`,
        },
      });
    }

    return NextResponse.json({ year, months });
  }

  if (type === "durations") {
    const month = searchParams.get("month");
    let rangeFrom = from || "2000-01-01";
    let rangeTo = to || localDateStr();
    if (month && /^\d{4}-\d{2}$/.test(month)) {
      const [y, m] = month.split("-").map(Number);
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      rangeFrom = `${month}-01`;
      rangeTo = `${month}-${String(last).padStart(2, "0")}`;
    }

    const raw = (await all(
      `SELECT booking_number, customer_name, employee_name, date, time, arrived_at, completed_at, services, total_amount
       FROM bookings
       WHERE arrived_at IS NOT NULL AND completed_at IS NOT NULL
         AND date >= ? AND date <= ?
       ORDER BY arrived_at DESC`,
      rangeFrom,
      rangeTo
    )) as Record<string, unknown>[];

    const parseTime = (v: unknown) => {
      const raw = String(v ?? "");
      const normalized = /[zZ]|[+-]\d{2}:?\d{2}$/.test(raw)
        ? raw
        : raw.replace(" ", "T") + "Z";
      return new Date(normalized).getTime();
    };

    const rows = raw
      .map((r) => {
        const start = parseTime(r.arrived_at);
        const end = parseTime(r.completed_at);
        const minutes = Math.round((end - start) / 60000);
        let services: { name: string }[] = [];
        try {
          services = JSON.parse(String(r.services ?? "[]"));
        } catch {}
        return {
          booking_number: String(r.booking_number),
          customer_name: String(r.customer_name),
          employee_name: String(r.employee_name),
          date: String(r.date),
          time: String(r.time),
          arrived_at: String(r.arrived_at),
          completed_at: String(r.completed_at),
          minutes,
          services: services.map((x) => x.name).filter(Boolean),
          total_amount: Number(r.total_amount),
        };
      })
      .filter((r) => r.minutes > 0 && r.minutes < 720);

    const avg = (arr: number[]) =>
      arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 0;

    const empMap = new Map<string, number[]>();
    const svcMap = new Map<string, number[]>();
    for (const r of rows) {
      if (!empMap.has(r.employee_name)) empMap.set(r.employee_name, []);
      empMap.get(r.employee_name)!.push(r.minutes);
      for (const name of r.services) {
        if (!svcMap.has(name)) svcMap.set(name, []);
        svcMap.get(name)!.push(r.minutes);
      }
    }

    const by_employee = [...empMap.entries()]
      .map(([name, mins]) => ({ name, count: mins.length, avg_minutes: avg(mins) }))
      .sort((a, b) => b.count - a.count);
    const by_service = [...svcMap.entries()]
      .map(([name, mins]) => ({ name, count: mins.length, avg_minutes: avg(mins) }))
      .sort((a, b) => b.count - a.count);

    const result = {
      period: { from: rangeFrom, to: rangeTo },
      summary: {
        count: rows.length,
        avg_minutes: avg(rows.map((r) => r.minutes)),
        total_minutes: rows.reduce((a, r) => a + r.minutes, 0),
      },
      by_employee,
      by_service,
      rows,
    };

    if (format === "csv") {
      let csv = "\uFEFFتقرير مدد الخدمة\n";
      csv += `من,${rangeFrom}\nإلى,${rangeTo}\n`;
      csv += `عدد الحجوزات المكتملة,${result.summary.count}\n`;
      csv += `متوسط المدة (دقيقة),${result.summary.avg_minutes}\n\n`;
      csv += "التاريخ,الوقت,رقم الحجز,الزبونة,الموظفة,الخدمات,المدة (دقيقة),المبلغ\n";
      for (const r of rows) {
        csv += `${r.date},${r.time},${r.booking_number},${r.customer_name},${r.employee_name},"${r.services.join(" + ")}",${r.minutes},${r.total_amount}\n`;
      }
      csv += "\nحسب الموظفة\nالموظفة,عدد,متوسط المدة (دقيقة)\n";
      for (const e of by_employee) {
        csv += `${e.name},${e.count},${e.avg_minutes}\n`;
      }
      csv += "\nحسب الخدمة\nالخدمة,عدد,متوسط المدة (دقيقة)\n";
      for (const s of by_service) {
        csv += `${s.name},${s.count},${s.avg_minutes}\n`;
      }
      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="durations-${rangeFrom}_${rangeTo}.csv"`,
        },
      });
    }

    return NextResponse.json(result);
  }

  if (type === "aggregated") {
    const today = localDateStr();
    const rangeFrom = from || "2000-01-01";
    const rangeTo = to || today;

    const shifts = (await getAllShifts()).filter((s) => s.status === "closed");
    const filtered = shifts.filter((s) => {
      const startDate = s.start_time.slice(0, 10);
      const endDate = (s.end_time ?? s.start_time).slice(0, 10);
      return startDate <= rangeTo && endDate >= rangeFrom;
    });

    const report = await getRangeReport(rangeFrom, rangeTo);
    const result = {
      ...report,
      total_shifts: filtered.length,
      period: { from: from || "البداية", to: to || "الآن" },
    };

    if (format === "csv") {
      let csv = "التقرير المجمع\n";
      csv += `إجمالي الفترات,${result.total_shifts}\n`;
      csv += `إجمالي الحجوزات,${result.total_bookings}\n`;
      csv += `إجمالي المبيعات,${result.total_booked}\n`;
      csv += `إجمالي المستلم,${result.total_received}\n`;
      csv += `مبيعات الخدمات المباشرة,${result.direct_services_total}\n`;
      csv += `المتبقي,${result.total_balance}\n`;
      csv += `كاش,${result.cash_received}\n`;
      csv += `بطاقة,${result.card_received}\n`;
      csv += `تحويل,${result.transfer_received}\n`;
      csv += "\n";

      csv += "حسب الموظفة\nالموظفة,عدد,إيراد,كاش,بطاقة,تحويل\n";
      for (const e of result.by_employee) {
        csv += `${e.name},${e.count},${e.revenue},${e.cash},${e.card},${e.transfer}\n`;
      }
      csv += "\nحسب الخدمة\nالخدمة,عدد,إيراد\n";
      for (const s of result.by_service) {
        csv += `${s.name},${s.count},${s.revenue}\n`;
      }
      csv += "\nحسب المنتج\nالمنتج,عدد,إيراد\n";
      for (const p of result.by_product) {
        csv += `${p.name},${p.count},${p.revenue}\n`;
      }
      csv += "\nطرق الدفع\nالطريقة,عدد,مجموع\n";
      for (const pm of result.payment_methods) {
        csv += `${pm.method},${pm.count},${pm.total}\n`;
      }

      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="report-${from || 'all'}-${to || 'now'}.csv"`,
        },
      });
    }

    return NextResponse.json({ report: result });
  }

  return NextResponse.json({ error: "نوع غير معروف" }, { status: 400 });
}
