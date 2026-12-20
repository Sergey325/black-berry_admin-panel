import { NextResponse } from "next/server";
import {isAdminRequest, unauthorizedResponse} from "@/app/lib/adminApi";
import prisma from "@/app/lib/prisma";
import {OrderStatus, PaymentMethod} from "@prisma/client";
import {FormValuesOrder, isPaymentSource} from "@/app/types";
import {fiscalizeStorefrontOrder} from "@/app/lib/storefrontFiscalization";
import {OrderItemError, reconcileOrderItems} from "@/app/lib/orderItems";
import {getOrderStatusUpdate, isShippedStatus, OrderStatusError} from "@/app/lib/orderStatus";
import {calculateCodPrepayment, getOrderFullAmount} from "@/app/lib/orderTotal";
import {saveTTN} from "@/app/lib/novaposhta";
import {prepareOrderReceiptCorrection} from "@/app/lib/checkboxCorrection";
import {getOrderDocumentChanges, getOrderItemsAmount, getShipmentData} from "@/app/lib/orderDocuments";
import {isTtnHandedOver} from "@/app/lib/npStatusMapping";
import {createHash} from "node:crypto";
import {getOrderDateEnd} from "@/app/lib/orderPagination";
import {getOrderDateKey} from "@/app/utils/formatDate";

interface IParams {
    orderId: string;
}

type OrderUpdateRequest = FormValuesOrder & {
    warehouseNumber: number | null;
    confirmDocuments?: string;
    skipTtnCreation?: boolean;
};

type OrderPatchRequest = {
    status: OrderStatus;
} | {
    workerId: number | null;
} | OrderUpdateRequest;

const workerAssignableStatuses: readonly OrderStatus[] = [OrderStatus.PAID, OrderStatus.MANUFACTURING, OrderStatus.PACKED];

const orderStatuses = new Set<string>(Object.values(OrderStatus));

export const maxDuration = 90;

class OrderDocumentError extends Error {
    constructor(message: string, readonly createdTtnNumber?: string) {
        super(message);
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

export async function PATCH(
    request: Request,
    { params }: { params: Promise<IParams> }
) {
    if (!await isAdminRequest()) return unauthorizedResponse();
    const requestStartedAt = Date.now();

    try {
        const {orderId} = await params;
        const id = Number(orderId);
        const requestBody: unknown = await request.json();

        if (!Number.isInteger(id) || id <= 0) {
            return NextResponse.json({error: "Invalid order ID"}, {status: 400});
        }

        if (!isRecord(requestBody)) {
            return NextResponse.json({error: "Invalid request body"}, {status: 400});
        }

        const body = requestBody as OrderPatchRequest;

        if ("status" in body) {
            if (!orderStatuses.has(body.status)) {
                return NextResponse.json({error: "Invalid order status"}, {status: 400});
            }

            await prisma.$transaction(async (transaction) => {
                const order = await transaction.order.findUnique({
                    where: {id},
                    select: {
                        status: true,
                        paidAt: true,
                        paymentMethod: true,
                        totalAmount: true,
                        updatedAt: true,
                        shippedAt: true,
                        items: {select: {price: true, quantity: true}},
                    },
                });
                if (!order) throw new Error("Order not found");
                const result = await transaction.order.updateMany({
                    where: {id, status: order.status, paidAt: order.paidAt, paymentMethod: order.paymentMethod, totalAmount: order.totalAmount, updatedAt: order.updatedAt},
                    data: {
                        ...getOrderStatusUpdate(order, body.status),
                        ...(isShippedStatus(body.status) && order.shippedAt === null ? {shippedAt: new Date()} : {}),
                        ...(body.status === OrderStatus.DELIVERED && order.paymentMethod === PaymentMethod.CASH_ON_DELIVERY
                            ? {totalAmount: getOrderFullAmount(order)}
                            : {}),
                    },
                });
                if (result.count !== 1) throw new OrderStatusError("Замовлення змінилося. Оновіть сторінку");
            });

            return NextResponse.json(null, {status: 200});
        }

        if ("workerId" in body) {
            const workerId = body.workerId;
            if (workerId !== null && (!Number.isInteger(workerId) || workerId <= 0)) {
                return NextResponse.json({error: "Invalid worker ID"}, {status: 400});
            }

            await prisma.$transaction(async (transaction) => {
                const order = await transaction.order.findUnique({
                    where: {id},
                    select: {status: true, workerId: true, updatedAt: true},
                });
                if (!order) throw new Error("Order not found");
                if (!workerAssignableStatuses.includes(order.status)) {
                    throw new OrderStatusError("Працівника можна призначити лише оплаченому замовленню до відправлення");
                }
                if (workerId === order.workerId) return;
                if (workerId !== null) {
                    const worker = await transaction.worker.findUnique({where: {id: workerId}, select: {isActive: true}});
                    if (!worker?.isActive) throw new OrderStatusError("Працівника не знайдено або його деактивовано");
                }

                const status = workerId !== null && order.status === OrderStatus.PAID
                    ? OrderStatus.MANUFACTURING
                    : workerId === null && order.status === OrderStatus.MANUFACTURING
                        ? OrderStatus.PAID
                        : order.status;
                const result = await transaction.order.updateMany({
                    where: {id, status: order.status, workerId: order.workerId, updatedAt: order.updatedAt},
                    data: {workerId, workerAssignedAt: workerId === null ? null : new Date(), status},
                });
                if (result.count !== 1) throw new OrderStatusError("Замовлення змінилося. Оновіть сторінку");
            });

            return NextResponse.json(null, {status: 200});
        }

        if (!Array.isArray(body.items) || body.items.length === 0) {
            return NextResponse.json({error: "Order must contain at least one item"}, {status: 400});
        }

        if (body.isWholesale !== undefined && typeof body.isWholesale !== "boolean") {
            return NextResponse.json({error: "Invalid wholesale flag"}, {status: 400});
        }

        if (!isPaymentSource(body.paymentSource)) {
            return NextResponse.json({error: "Invalid payment source"}, {status: 400});
        }

        if ((body.paymentMethod !== PaymentMethod.MONOBANK && body.paymentMethod !== PaymentMethod.CASH_ON_DELIVERY)
            || typeof body.ttnNumber !== "string" || typeof body.phone !== "string") {
            return NextResponse.json({error: "Некоректний спосіб оплати, телефон або номер ТТН"}, {status: 400});
        }

        const normalizedTtnNumber = body.ttnNumber.trim() || null;
        if (normalizedTtnNumber && !/^\d{14}$/.test(normalizedTtnNumber)) {
            return NextResponse.json({error: "TTN number must contain 14 digits"}, {status: 400});
        }

        if (body.orderDate !== undefined && (typeof body.orderDate !== "string" || !getOrderDateEnd(body.orderDate))) {
            return NextResponse.json({error: "Некоректна дата замовлення"}, {status: 400});
        }

        const normalizedPhone = body.phone.replace(/\D/g, "") || null;
        const itemsSubtotal = getOrderItemsAmount(body.items);
        if (!Number.isFinite(itemsSubtotal) || itemsSubtotal <= 0 || body.items.some((item) => (
            !Number.isFinite(item.price) || item.price <= 0 || !Number.isSafeInteger(item.quantity) || item.quantity <= 0
        ))) {
            return NextResponse.json({error: "Некоректна ціна або кількість товару"}, {status: 400});
        }
        const transactionStartedAt = Date.now();

        const result = await prisma.$transaction(async (transaction) => {
            const existingOrder = await transaction.order.findUnique({
                where: {id},
                include: {items: true},
            });

            if (!existingOrder) {
                throw new Error("Order not found");
            }

            const newOrderDate = body.orderDate && body.orderDate !== getOrderDateKey(existingOrder.createdAt)
                ? body.orderDate
                : undefined;
            if (newOrderDate && newOrderDate > getOrderDateKey(new Date())) {
                throw new OrderItemError("Дата замовлення не може бути в майбутньому");
            }

            if (body.prepaymentAmount != null && (typeof body.prepaymentAmount !== "number" || !Number.isFinite(body.prepaymentAmount))) {
                throw new OrderItemError("Некоректна сума передоплати");
            }
            const requestedPrepayment = body.prepaymentAmount == null ? null : Math.round(body.prepaymentAmount * 100) / 100;
            const paidAmount = body.paymentMethod === PaymentMethod.CASH_ON_DELIVERY && existingOrder.status !== OrderStatus.DELIVERED
                ? requestedPrepayment ?? (existingOrder.paymentMethod === PaymentMethod.CASH_ON_DELIVERY
                    ? existingOrder.totalAmount
                    : calculateCodPrepayment(itemsSubtotal, Number(process.env.COD_PREPAYMENT_PERCENT)))
                : itemsSubtotal;

            if (body.paymentMethod === PaymentMethod.CASH_ON_DELIVERY && existingOrder.status !== OrderStatus.DELIVERED
                && (Math.round(paidAmount * 100) < 1 || Math.round(paidAmount * 100) >= Math.round(itemsSubtotal * 100))) {
                throw new OrderItemError("Передоплата має бути більшою за 0 грн та меншою за суму замовлення");
            }

            const next = {
                id,
                status: existingOrder.status,
                firstName: body.firstName,
                lastName: body.lastName,
                email: body.email,
                phone: normalizedPhone,
                cityRef: body.cityRef,
                warehouseRef: body.warehouseRef,
                warehouse: body.warehouse,
                ttnNumber: normalizedTtnNumber,
                totalAmount: paidAmount,
                paymentMethod: body.paymentMethod,
                paymentSource: body.paymentSource,
                items: body.items,
            };
            const documents = getOrderDocumentChanges(existingOrder, next, body.createFiscalReceipt === true);
            const ttnInTransit = documents.ttn === "update" && isTtnHandedOver(existingOrder.ttnStatusCode);
            if (ttnInTransit) documents.ttn = null;
            const receiptNeedsTtn = Boolean(documents.receipt && body.paymentMethod === PaymentMethod.CASH_ON_DELIVERY);
            const canSkipTtnCreation = documents.ttn === "create" && !receiptNeedsTtn;
            if (documents.receipt === "replace" && (
                existingOrder.status === OrderStatus.REFUNDED || existingOrder.status === OrderStatus.CANCELLED
                || existingOrder.status === OrderStatus.FAILED
            )) {
                throw new OrderItemError("Для цього статусу коригування чека потрібно виконати в Checkbox");
            }
            if (documents.receipt === "replace" && existingOrder.status === OrderStatus.DELIVERED
                && existingOrder.paymentMethod === PaymentMethod.CASH_ON_DELIVERY && !existingOrder.checkboxAfterpaymentReceiptId) {
                throw new OrderItemError("Дочекайтеся фіскалізації післяплати перед коригуванням чека");
            }
            if (receiptNeedsTtn && !normalizedTtnNumber && documents.ttn !== "create") {
                throw new OrderItemError("Для фіскалізації передоплати потрібен номер ТТН");
            }

            const {confirmDocuments, skipTtnCreation, ...changes} = body;
            const version = createHash("sha256").update(JSON.stringify([id, existingOrder.updatedAt, changes])).digest("hex");
            if (confirmDocuments !== undefined && confirmDocuments !== version) {
                throw new OrderStatusError("Замовлення змінилося. Відкрийте його знову");
            }
            if ((documents.ttn || documents.receipt || ttnInTransit) && confirmDocuments !== version) {
                return {confirmation: {documents, version, canSkipTtnCreation, ttnInTransit}};
            }
            if (skipTtnCreation === true) {
                if (!canSkipTtnCreation) throw new OrderItemError("Це збереження не можна виконати без створення ТТН");
                documents.ttn = null;
            }

            const result = await transaction.order.updateMany({
                where: {id, updatedAt: existingOrder.updatedAt},
                data: {
                    totalAmount: paidAmount,
                    ...(existingOrder.status !== OrderStatus.DELIVERED ? {
                        prepaymentAmount: body.paymentMethod === PaymentMethod.CASH_ON_DELIVERY ? paidAmount : null,
                    } : {}),
                    ...(newOrderDate ? {createdAt: getOrderDateEnd(newOrderDate)} : {}),
                    firstName: body.firstName,
                    lastName: body.lastName,
                    phone: normalizedPhone,
                    email: body.email,
                    comment: body.comment,
                    city: body.city,
                    area: body.area,
                    cityRef: body.cityRef,
                    warehouse: body.warehouse,
                    warehouseNumber: body.warehouseNumber,
                    warehouseRef: body.warehouseRef,
                    paymentMethod: body.paymentMethod,
                    paymentSource: body.paymentSource,
                    trafficSource: body.trafficSource,
                    ...(body.isWholesale !== undefined ? {isWholesale: body.isWholesale} : {}),
                    ttnNumber: normalizedTtnNumber,
                    ...(documents.ttn === "link" || documents.ttn === "create" ? {
                        ttnRef: null,
                        ttnStatus: null,
                        ttnStatusCode: null,
                        ttnStatusUpdatedAt: null,
                    } : {}),
                },
            });
            if (result.count !== 1) throw new OrderStatusError("Замовлення змінилося. Відкрийте його знову");
            await reconcileOrderItems(transaction, id, body.items);

            let completeCorrection: Awaited<ReturnType<typeof prepareOrderReceiptCorrection>> | undefined;
            const receiptNeedsNewTtn = documents.ttn === "create" && next.paymentMethod === PaymentMethod.CASH_ON_DELIVERY;
            if (documents.receipt === "replace" && !receiptNeedsNewTtn) {
                try {
                    completeCorrection = await prepareOrderReceiptCorrection(existingOrder, next);
                } catch (error: unknown) {
                    throw new OrderDocumentError(`Не вдалося підготувати коригування чека. ${error instanceof Error ? error.message : ""}`);
                }
            }

            let ttn: {ttnNumber: string; ttnRef: string} | undefined;
            if (documents.ttn === "create" || documents.ttn === "update") {
                try {
                    const shipment = getShipmentData(next);
                    const document = documents.ttn === "update" && existingOrder.ttnNumber
                        ? {
                            ttnNumber: existingOrder.ttnNumber,
                            ttnRef: existingOrder.ttnRef,
                            hadCod: getShipmentData(existingOrder).codAmount > 0,
                        }
                        : undefined;
                    ttn = await saveTTN(shipment, document);
                    if (documents.ttn === "update" && ttn.ttnNumber !== existingOrder.ttnNumber) {
                        throw new Error(`Нова пошта повернула новий номер ${ttn.ttnNumber}. Перевірте ТТН і прив’яжіть її вручну`);
                    }
                } catch (error: unknown) {
                    throw new OrderDocumentError(`Не вдалося зберегти ТТН. ${error instanceof Error ? error.message : ""}`);
                }
            }

            let receipt: Awaited<ReturnType<NonNullable<typeof completeCorrection>>> | undefined;
            if (documents.receipt === "replace") {
                try {
                    const correctReceipt = completeCorrection ?? await prepareOrderReceiptCorrection(existingOrder, {
                        ...next,
                        ttnNumber: ttn?.ttnNumber ?? next.ttnNumber,
                    });
                    receipt = await correctReceipt();
                } catch (error: unknown) {
                    const createdTtnNumber = documents.ttn === "create" ? ttn?.ttnNumber : undefined;
                    const retryMessage = createdTtnNumber
                        ? `ТТН №${createdTtnNumber} створено. Повторіть збереження з цим номером.`
                        : `${ttn ? "ТТН уже оновлено в Новій пошті. " : ""}Повторіть збереження з тими самими змінами.`;
                    throw new OrderDocumentError(
                        `Коригування чека не завершено. ${retryMessage} ${error instanceof Error ? error.message : ""}`,
                        createdTtnNumber,
                    );
                }
            }

            const order = ttn || receipt
                ? await transaction.order.update({where: {id}, data: {...ttn, ...receipt}})
                : next;
            return {order, documents};
        }, {timeout: 75_000});
        const transactionDurationMs = Date.now() - transactionStartedAt;
        if ("confirmation" in result) {
            return NextResponse.json({error: "Підтвердьте зміни в документах замовлення", ...result.confirmation}, {status: 409});
        }
        const {order, documents} = result;

        let fiscalizationStatus: "skipped" | "done" | "failed" = documents.receipt === "replace" ? "done" : "skipped";
        let fiscalizationError: string | null = null;
        let fiscalizationDurationMs: number | null = null;

        if (documents.receipt === "create") {
            const fiscalizationStartedAt = Date.now();

            try {
                await fiscalizeStorefrontOrder(id, {
                    type: "initial",
                    paymentSource: order.paymentSource,
                });
                fiscalizationStatus = "done";
            } catch (error: unknown) {
                fiscalizationStatus = "failed";
                fiscalizationError = error instanceof Error ? error.message : "Fiscalization failed";
                console.error("[Storefront fiscalization] Initial receipt failed", {
                    orderId: id,
                    error,
                });
            } finally {
                fiscalizationDurationMs = Date.now() - fiscalizationStartedAt;
            }
        }

        const totalDurationMs = Date.now() - requestStartedAt;
        console.log("[Order update] Completed", {
            orderId: id,
            transactionDurationMs,
            fiscalizationDurationMs,
            totalDurationMs,
        });

        return NextResponse.json({
            orderId: id,
            ttn: {
                status: documents.ttn ? "done" : "skipped",
            },
            fiscalization: {
                status: fiscalizationStatus,
                error: fiscalizationError,
            },
            timings: {
                transactionDurationMs,
                fiscalizationDurationMs,
                totalDurationMs,
            },
        }, {status: 200});
    } catch (error: unknown) {
        if (error instanceof OrderDocumentError) {
            console.error("[Order update] Document operation failed", error);
            return NextResponse.json({error: error.message, createdTtnNumber: error.createdTtnNumber}, {status: 502});
        }
        if (error instanceof OrderStatusError) return NextResponse.json({error: error.message}, {status: 409});
        if (error instanceof OrderItemError) return NextResponse.json({error: error.message}, {status: 400});
        console.error("[Order update] Failed", {
            totalDurationMs: Date.now() - requestStartedAt,
            error,
        });
        const message = error instanceof Error ? error.message : "Failed to update order";
        return NextResponse.json({error: message}, {status: message === "Order not found" ? 404 : 500});
    }
}
