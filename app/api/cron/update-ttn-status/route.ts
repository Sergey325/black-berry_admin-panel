import {OrderStatus, PaymentMethod} from "@prisma/client";
import {after, NextResponse} from "next/server";
import prisma from "@/app/lib/prisma";
import {chunk, getStatusDocuments} from "@/app/lib/novaposhta";
import {mapNPStatusToOrderStatus} from "@/app/lib/npStatusMapping";
import {fiscalizeStorefrontOrder} from "@/app/lib/storefrontFiscalization";
import {getOrderStatusUpdate, isShippedStatus} from "@/app/lib/orderStatus";
import {getOrderFullAmount} from "@/app/lib/orderTotal";

const FINAL_ORDER_STATUSES = [
    OrderStatus.DELIVERED,
    OrderStatus.CANCELLED,
    OrderStatus.REFUNDED,
    OrderStatus.FAILED,
];

export const maxDuration = 300;

async function processStorefrontAfterpayments() {
    const orders = await prisma.order.findMany({
        where: {
            status: OrderStatus.DELIVERED,
            paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
            checkboxReceiptStatus: "DONE",
            checkboxPrepaymentRelationId: {not: null},
            checkboxAfterpaymentCreatedAt: null,
        },
        select: {
            id: true,
            ttnNumber: true,
            checkboxPrepaymentRelationId: true,
        },
        orderBy: {id: "asc"},
    });

    let processedOrders = 0;
    let errors = 0;

    for (const order of orders) {
        const context = {
            orderId: order.id,
            ttnNumber: order.ttnNumber,
            checkboxPrepaymentRelationId: order.checkboxPrepaymentRelationId,
        };

        try {
            await fiscalizeStorefrontOrder(order.id, {type: "afterpayment"});

            processedOrders += 1;
            console.log("[Storefront fiscalization] Afterpayment receipt completed", context);
        } catch (error: unknown) {
            errors += 1;
            console.error("[Storefront fiscalization] Afterpayment failed", {
                ...context,
                error,
            });
        }
    }

    console.log("[Storefront fiscalization] Afterpayment processing completed", {
        totalOrders: orders.length,
        processedOrders,
        errors,
    });
}

export async function processTtnUpdates() {
    let totalOrders = 0;
    let processedOrders = 0;
    let errors = 0;

    try {
        const orders = await prisma.order.findMany({
            where: {
                ttnNumber: {not: null},
                status: {notIn: FINAL_ORDER_STATUSES},
            },
            select: {
                id: true,
                ttnNumber: true,
            },
        });
        const trackedOrders = orders.filter((order): order is typeof order & {
            ttnNumber: string;
        } => order.ttnNumber !== null
            && order.ttnNumber.trim().length > 0);

        totalOrders = trackedOrders.length;

        for (const [batchIndex, batch] of chunk(trackedOrders, 100).entries()) {
            let statuses: Awaited<ReturnType<typeof getStatusDocuments>>;

            try {
                statuses = await getStatusDocuments(batch.map((order) => ({
                    Number: order.ttnNumber.trim(),
                })));
            } catch (error: unknown) {
                errors += 1;
                console.error("[TTN cron] Nova Poshta batch failed", {
                    batch: batchIndex + 1,
                    orders: batch.length,
                    error,
                });
                continue;
            }

            const ordersByNumber = new Map(batch.map((order) => [order.ttnNumber.trim(), order]));
            const updatedAt = new Date();
            for (const [resultIndex, statusDocument] of statuses.entries()) {
                try {
                    const listedOrder = ordersByNumber.get(statusDocument.Number);

                    if (!listedOrder) {
                        throw new Error(`No order found for TTN ${statusDocument.Number}`);
                    }

                    await prisma.$transaction(async (transaction) => {
                        await transaction.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${listedOrder.id} FOR UPDATE`;
                        const order = await transaction.order.findUnique({
                            where: {id: listedOrder.id},
                            select: {
                                status: true,
                                paidAt: true,
                                paymentMethod: true,
                                totalAmount: true,
                                shippedAt: true,
                                ttnNumber: true,
                                items: {select: {price: true, quantity: true}},
                            },
                        });
                        if (!order || order.ttnNumber !== listedOrder.ttnNumber) throw new Error("Order changed during TTN update");

                        const status = mapNPStatusToOrderStatus(statusDocument.StatusCode, order.status);
                        await transaction.order.update({
                            where: {id: listedOrder.id},
                            select: {id: true},
                            data: {
                                ttnStatus: statusDocument.Status,
                                ttnStatusCode: String(statusDocument.StatusCode),
                                ttnStatusUpdatedAt: updatedAt,
                                ...(status === null ? {} : getOrderStatusUpdate(order, status, updatedAt)),
                                ...(status !== null && isShippedStatus(status) && order.shippedAt === null ? {shippedAt: updatedAt} : {}),
                                ...(status === OrderStatus.DELIVERED && order.paymentMethod === PaymentMethod.CASH_ON_DELIVERY
                                    ? {totalAmount: getOrderFullAmount(order)}
                                    : {}),
                            },
                        });
                    });
                    processedOrders += 1;
                } catch (error: unknown) {
                    errors += 1;
                    console.error("[TTN cron] Order update failed", {
                        batch: batchIndex + 1,
                        result: resultIndex + 1,
                        error,
                    });
                }
            }
        }
    } catch (error: unknown) {
        errors += 1;
        console.error("[TTN cron] Processing failed", error);
    } finally {
        console.log("[TTN cron] Processing completed", {
            totalOrders,
            processedOrders,
            errors,
        });
    }

    try {
        await processStorefrontAfterpayments();
    } catch (error: unknown) {
        console.error("[Storefront fiscalization] Afterpayment processing failed", error);
    }
}

export function GET(request: Request) {
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
        return NextResponse.json({error: "Unauthorized"}, {status: 401});
    }

    after(processTtnUpdates);

    return NextResponse.json({status: "accepted"}, {status: 202});
}
