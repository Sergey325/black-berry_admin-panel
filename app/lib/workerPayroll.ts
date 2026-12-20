import prisma from "@/app/lib/prisma";
import {getDateKeyStart} from "@/app/lib/orderPagination";
import {getOrderDateKey} from "@/app/utils/formatDate";

const PAYROLL_PERIOD_DAYS = 7;

export async function createWeeklyWorkerPayroll(now = new Date()) {
    const runDateKey = getOrderDateKey(now);
    const periodEnd = getDateKeyStart(runDateKey);
    const periodStart = getDateKeyStart(runDateKey, -PAYROLL_PERIOD_DAYS);
    const [year, month, day] = runDateKey.split("-").map(Number);
    const expenseDate = new Date(Date.UTC(year, month - 1, day));

    const items = await prisma.orderItem.findMany({
        where: {order: {workerId: {not: null}, shippedAt: {gte: periodStart, lt: periodEnd}}},
        select: {
            productId: true,
            quantity: true,
            manufacturingPrice: true,
            order: {select: {workerId: true}},
        },
    });

    const fallbackProductIds = [...new Set(items.flatMap(({productId, manufacturingPrice}) => (
        manufacturingPrice === null && productId !== null ? [productId] : []
    )))];
    const fallbackProducts = fallbackProductIds.length
        ? await prisma.product.findMany({where: {id: {in: fallbackProductIds}}, select: {id: true, manufacturingPrice: true}})
        : [];
    const fallbackPrices = new Map(fallbackProducts.map(({id, manufacturingPrice}) => [id, manufacturingPrice]));

    const totals = new Map<number, number>();
    for (const {productId, quantity, manufacturingPrice, order} of items) {
        if (order.workerId === null) continue;
        const price = manufacturingPrice ?? (productId === null ? 0 : fallbackPrices.get(productId) ?? 0);
        totals.set(order.workerId, (totals.get(order.workerId) ?? 0) + price * quantity);
    }

    const workers = totals.size
        ? await prisma.worker.findMany({where: {id: {in: [...totals.keys()]}}, select: {id: true, name: true}})
        : [];
    let created = 0;
    let skipped = 0;
    const lines: {name: string; amount: number}[] = [];

    for (const worker of workers) {
        const amount = Math.round((totals.get(worker.id) ?? 0) * 100) / 100;
        const description = `Робота ${worker.name}`;
        if (amount <= 0) continue;

        const existing = await prisma.monthlyExpense.findFirst({where: {description, expenseDate}, select: {id: true}});
        if (existing) {
            skipped += 1;
            continue;
        }

        await prisma.monthlyExpense.create({
            data: {year, month, amount, description, expenseDate, updatedAt: new Date()},
        });
        created += 1;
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

    return [
        `<b>Зарплата за ${formatDateKey(periodFrom)} – ${formatDateKey(periodTo)}</b>`,
        "",
        ...lines.map(({name, amount}) => `${escapeHtml(name)} — ${formatAmount(amount)}`),
        "",
        `<b>Разом: ${formatAmount(total)}</b>`,
    ].join("\n");
}
