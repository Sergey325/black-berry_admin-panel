import prisma from "@/app/lib/prisma";
import {getDateKeyStart} from "@/app/lib/orderPagination";
import {getOrderDateKey} from "@/app/utils/formatDate";

const PAYROLL_PERIOD_DAYS = 7;

export async function createWeeklyWorkerPayroll(now = new Date()) {
    const runDateKey = getOrderDateKey(now);
    const periodEnd = getDateKeyStart(runDateKey, 1);
    const periodStart = getDateKeyStart(runDateKey, 1 - PAYROLL_PERIOD_DAYS);
    const [year, month, day] = runDateKey.split("-").map(Number);
    const expenseDate = new Date(Date.UTC(year, month - 1, day));

    console.log("[Worker payroll] Start", {
        runDateKey,
        periodStart: periodStart.toISOString(),
        periodEnd: periodEnd.toISOString(),
        expenseDate: expenseDate.toISOString(),
    });

    const items = await prisma.orderItem.findMany({
        where: {order: {workerId: {not: null}, shippedAt: {gte: periodStart, lt: periodEnd}}},
        orderBy: [{orderId: "asc"}, {id: "asc"}],
        select: {
            id: true,
            orderId: true,
            name: true,
            productId: true,
            quantity: true,
            manufacturingPrice: true,
            order: {select: {workerId: true, shippedAt: true}},
        },
    });
    console.log("[Worker payroll] Items found", {items: items.length, orders: new Set(items.map(({orderId}) => orderId)).size});

    const fallbackProductIds = [...new Set(items.flatMap(({productId, manufacturingPrice}) => (
        manufacturingPrice === null && productId !== null ? [productId] : []
    )))];
    const fallbackProducts = fallbackProductIds.length
        ? await prisma.product.findMany({where: {id: {in: fallbackProductIds}}, select: {id: true, manufacturingPrice: true}})
        : [];
    const fallbackPrices = new Map(fallbackProducts.map(({id, manufacturingPrice}) => [id, manufacturingPrice]));

    const totals = new Map<number, number>();
    for (const {id, orderId, name, productId, quantity, manufacturingPrice, order} of items) {
        if (order.workerId === null) continue;
        const source = manufacturingPrice !== null ? "snapshot" : productId !== null && fallbackPrices.has(productId) ? "product" : "none";
        const price = manufacturingPrice ?? (productId === null ? 0 : fallbackPrices.get(productId) ?? 0);
        const logItem = {
            workerId: order.workerId,
            orderId,
            orderItemId: id,
            name,
            quantity,
            price,
            source,
            sum: price * quantity,
            shippedAt: order.shippedAt?.toISOString(),
        };
        if (price > 0) {
            console.log("[Worker payroll] Item", logItem);
        } else {
            console.warn("[Worker payroll] Item without manufacturing price", logItem);
        }
        totals.set(order.workerId, (totals.get(order.workerId) ?? 0) + price * quantity);
    }

    const workers = totals.size
        ? await prisma.worker.findMany({where: {id: {in: [...totals.keys()]}}, select: {id: true, name: true}})
        : [];
    const foundWorkerIds = new Set(workers.map(({id}) => id));
    for (const [workerId, total] of totals) {
        if (!foundWorkerIds.has(workerId)) console.warn("[Worker payroll] Worker not found", {workerId, total});
    }
    let created = 0;
    let skipped = 0;
    const lines: {name: string; amount: number}[] = [];

    for (const worker of workers) {
        const amount = Math.round((totals.get(worker.id) ?? 0) * 100) / 100;
        const description = `Робота ${worker.name}`;
        if (amount <= 0) {
            console.warn("[Worker payroll] Skipped worker with zero amount", {workerId: worker.id, name: worker.name});
            continue;
        }

        const existing = await prisma.monthlyExpense.findFirst({where: {description, expenseDate}, select: {id: true}});
        if (existing) {
            skipped += 1;
            console.log("[Worker payroll] Expense already exists", {workerId: worker.id, description, amount, expenseId: existing.id});
            continue;
        }

        const expense = await prisma.monthlyExpense.create({
            data: {year, month, amount, description, expenseDate, updatedAt: new Date()},
        });
        created += 1;
        console.log("[Worker payroll] Expense created", {workerId: worker.id, description, amount, expenseId: expense.id});
        lines.push({name: worker.name, amount});
    }

    return {
        periodFrom: getOrderDateKey(periodStart),
        periodTo: getOrderDateKey(new Date(periodEnd.getTime() - 1)),
        created,
        skipped,
        lines,
    };
}

const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const formatDateKey = (dateKey: string) => dateKey.split("-").reverse().join(".");
const formatAmount = (amount: number) => `${amount.toLocaleString("uk-UA")} ₴`;

export function formatWorkerPayrollMessage({periodFrom, periodTo, lines}: Awaited<ReturnType<typeof createWeeklyWorkerPayroll>>) {
    const total = lines.reduce((sum, {amount}) => sum + amount, 0);
    const sortedLines = [...lines].sort((a, b) => b.amount - a.amount);

    return [
        `<b>Зарплата за ${formatDateKey(periodFrom)} – ${formatDateKey(periodTo)}</b>`,
        "",
        ...sortedLines.map(({name, amount}) => `${escapeHtml(name)} — ${formatAmount(amount)}`),
        "",
        `<b>Разом: ${formatAmount(total)}</b>`,
    ].join("\n");
}
