import {OrderStatus, Prisma} from "@prisma/client";
import type {IOrdersCursor, IOrdersParams} from "@/app/actions/getOrders";
import {getOrderSearchId, getOrderSearchPhones} from "@/app/lib/orderSearch";

export const ORDERS_PAGE_SIZE = 10;

const hiddenByDefaultStatuses = [OrderStatus.PENDING, OrderStatus.FAILED];

const ORDER_TIME_ZONE = "Europe/Kyiv";

function parseOrderDateKey(value?: string) {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
        ? value
        : undefined;
}

function getTimeZoneOffset(timestamp: number) {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: ORDER_TIME_ZONE,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
    }).formatToParts(new Date(timestamp));
    const values = Object.fromEntries(parts.map(part => [part.type, Number(part.value)]));
    const localTimestamp = Date.UTC(values.year, values.month - 1, values.day, values.hour, values.minute, values.second);
    return localTimestamp - Math.floor(timestamp / 1000) * 1000;
}

function getDayStart(year: number, month: number, day: number) {
    const utcMidnight = Date.UTC(year, month - 1, day);
    const estimate = utcMidnight - getTimeZoneOffset(utcMidnight);
    return new Date(utcMidnight - getTimeZoneOffset(estimate));
}

export function getDateKeyStart(dateKey: string, dayShift = 0) {
    const [year, month, day] = dateKey.split("-").map(Number);
    return getDayStart(year, month, day + dayShift);
}

export function getOrderDateEnd(value: string) {
    const dateKey = parseOrderDateKey(value);
    return dateKey ? new Date(getDateKeyStart(dateKey, 1).getTime() - 60_000) : undefined;
}

function getOrderDateBounds(params: IOrdersParams) {
    const from = parseOrderDateKey(params.dateFrom);
    const to = parseOrderDateKey(params.dateTo);
    return from && to && from > to ? {from: to, to: from} : {from, to};
}

export function getOrderFilters(params: IOrdersParams = {}) {
    const status = params.status;
    if (status && status !== "All" && !Object.values(OrderStatus).includes(status)) {
        throw new Error("Invalid order status");
    }

    const searchTerm = params.search?.trim();
    const isNumericSearch = /^[\d\s()+-]+$/.test(searchTerm ?? "") && /\d/.test(searchTerm ?? "");
    const digitsSearch = isNumericSearch ? searchTerm?.replace(/\D/g, "") ?? "" : "";
    const searchPhones = getOrderSearchPhones(digitsSearch);
    const searchId = searchTerm ? getOrderSearchId(searchTerm) : undefined;
    const dateBounds = getOrderDateBounds(params);
    const workerId = Number(params.workerId);
    const hasWorker = Number.isInteger(workerId) && workerId > 0;
    const where: Prisma.OrderWhereInput = {
        ...(hasWorker ? {workerId} : {}),
        ...(status === "All" ? {} : status
            ? {status}
            : {status: {notIn: hiddenByDefaultStatuses}}),
        ...(dateBounds.from || dateBounds.to ? {
            createdAt: {
                ...(dateBounds.from ? {gte: getDateKeyStart(dateBounds.from)} : {}),
                ...(dateBounds.to ? {lt: getDateKeyStart(dateBounds.to, 1)} : {}),
            },
        } : {}),
        ...(searchTerm ? {
            OR: isNumericSearch
                ? [
                    ...(searchId === undefined ? [] : [{id: {equals: searchId}}]),
                    {phone: {in: searchPhones}},
                    {ttnNumber: {equals: digitsSearch}},
                ]
                : [
                    {lastName: {contains: searchTerm, mode: "insensitive"}},
                    {email: {contains: searchTerm, mode: "insensitive"}},
                ],
        } : {}),
    };

    const conditions: Prisma.Sql[] = [];
    if (status !== "All") {
        conditions.push(status
            ? Prisma.sql`o."status"::text = ${status}`
            : Prisma.sql`o."status"::text NOT IN (${Prisma.join(hiddenByDefaultStatuses)})`);
    }
    if (hasWorker) {
        conditions.push(Prisma.sql`o."workerId" = ${workerId}`);
    }
    const localDate = Prisma.sql`TO_CHAR(o."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${ORDER_TIME_ZONE}, 'YYYY-MM-DD')`;
    if (dateBounds.from) {
        conditions.push(Prisma.sql`${localDate} >= ${dateBounds.from}`);
    }
    if (dateBounds.to) {
        conditions.push(Prisma.sql`${localDate} <= ${dateBounds.to}`);
    }
    if (searchTerm) {
        const pattern = `%${searchTerm}%`;
        const searchConditions = isNumericSearch
            ? [
                ...(searchId === undefined ? [] : [Prisma.sql`o."id" = ${searchId}`]),
                Prisma.sql`o."phone" IN (${Prisma.join(searchPhones)})`,
                Prisma.sql`o."ttnNumber" = ${digitsSearch}`,
            ]
            : [
                Prisma.sql`o."lastName" ILIKE ${pattern}`,
                Prisma.sql`o."email" ILIKE ${pattern}`,
            ];
        conditions.push(Prisma.sql`(${Prisma.join(searchConditions, " OR ")})`);
    }

    return {
        searchId,
        where,
        sql: conditions.length ? Prisma.join(conditions, " AND ") : Prisma.sql`TRUE`,
    };
}

export function getOrderPageQuery(params: IOrdersParams = {}, cursor?: IOrdersCursor) {
    const ascending = params.sort === "price_asc" || params.sort === "oldest";
    const direction = ascending ? "asc" : "desc";
    const byPrice = params.sort === "price_asc" || params.sort === "price_desc";
    const orderBy: Prisma.OrderOrderByWithRelationInput[] = [
        byPrice ? {totalAmount: direction} : {createdAt: direction},
        {id: direction},
    ];

    if (!cursor) return {orderBy, where: {}};
    if (!Number.isInteger(cursor.id) || cursor.id <= 0 || cursor.id > 2147483647
        || !Number.isFinite(cursor.totalAmount) || Number.isNaN(new Date(cursor.createdAt).getTime())) {
        throw new Error("Invalid order cursor");
    }

    const comparison = ascending ? "gt" : "lt";
    const boundary: Prisma.OrderWhereInput = byPrice
        ? {totalAmount: {[comparison]: cursor.totalAmount}}
        : {createdAt: {[comparison]: new Date(cursor.createdAt)}};
    const sameValue: Prisma.OrderWhereInput = byPrice
        ? {totalAmount: cursor.totalAmount}
        : {createdAt: new Date(cursor.createdAt)};
    const where: Prisma.OrderWhereInput = {
        OR: [boundary, {...sameValue, id: {[comparison]: cursor.id}}],
    };

    return {orderBy, where};
}

export function getDailyOrderSummaryQuery(dates: string[], filters: Prisma.Sql) {
    const sortedDates = [...dates].sort();
    const localDate = Prisma.sql`TO_CHAR(o."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Kyiv', 'YYYY-MM-DD')`;

    return Prisma.sql`
        WITH daily_orders AS (
            SELECT
                o."id",
                ${localDate} AS date,
                o."status",
                o."paymentMethod",
                o."totalAmount",
                SUM(oi."price" * oi."quantity") AS "itemsAmount"
            FROM "Order" o
            LEFT JOIN "OrderItem" oi ON oi."orderId" = o."id"
            WHERE ${filters}
              AND o."createdAt" >= (${sortedDates[0]}::date::timestamp AT TIME ZONE 'Europe/Kyiv' AT TIME ZONE 'UTC')
              AND o."createdAt" < ((${sortedDates[sortedDates.length - 1]}::date + INTERVAL '1 day') AT TIME ZONE 'Europe/Kyiv' AT TIME ZONE 'UTC')
              AND ${localDate} IN (${Prisma.join(dates)})
            GROUP BY o."id"
        )
        SELECT
            date,
            COUNT(*) FILTER (WHERE "status"::text NOT IN (${OrderStatus.CANCELLED}, ${OrderStatus.REFUNDED}, ${OrderStatus.FAILED}))::integer AS "ordersCount",
            COALESCE(SUM(CASE
                WHEN "status"::text NOT IN ('PAID', 'MANUFACTURING', 'PACKED', 'SHIPPED', 'ARRIVED', 'DELIVERED') THEN 0
                WHEN "paymentMethod"::text = 'CASH_ON_DELIVERY' AND "itemsAmount" IS NOT NULL
                    THEN GREATEST("itemsAmount", 0)
                ELSE "totalAmount"
            END), 0)::double precision AS "totalAmount"
        FROM daily_orders
        GROUP BY date
    `;
}
