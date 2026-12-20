import {OrderStatus, PaymentMethod} from "@prisma/client";

const transitions: Record<OrderStatus, readonly OrderStatus[]> = {
    PENDING: ["PAID", "CANCELLED", "FAILED"],
    PAID: ["MANUFACTURING", "PACKED", "SHIPPED", "ARRIVED", "DELIVERED", "CANCELLED", "REFUNDED"],
    MANUFACTURING: ["PACKED", "SHIPPED", "ARRIVED", "DELIVERED", "CANCELLED", "REFUNDED"],
    PACKED: ["SHIPPED", "ARRIVED", "DELIVERED", "CANCELLED", "REFUNDED"],
    SHIPPED: ["ARRIVED", "DELIVERED", "CANCELLED", "REFUNDED"],
    ARRIVED: ["DELIVERED", "CANCELLED", "REFUNDED"],
    DELIVERED: ["REFUNDED"],
    CANCELLED: ["PAID","REFUNDED"],
    REFUNDED: [],
    FAILED: ["PENDING", "PAID", "CANCELLED"],
};

const shippedStatuses: readonly OrderStatus[] = ["SHIPPED", "ARRIVED", "DELIVERED"];

export function isShippedStatus(status: OrderStatus) {
    return shippedStatuses.includes(status);
}

export class OrderStatusError extends Error {}

export function canChangeOrderStatus(current: OrderStatus, next: OrderStatus) {
    return current === next || transitions[current].includes(next);
}

export function getOrderStatusUpdate(
    order: {status: OrderStatus; paidAt: Date | null; paymentMethod: PaymentMethod},
    status: OrderStatus,
    now = new Date(),
) {
    if (!canChangeOrderStatus(order.status, status)) {
        throw new OrderStatusError("Недопустимий перехід статусу замовлення");
    }
    if (status === OrderStatus.REFUNDED && order.paidAt === null) {
        throw new OrderStatusError("Неможливо повернути оплату неоплаченого замовлення");
    }
    const confirmsPayment = status === OrderStatus.PAID
        || status === OrderStatus.DELIVERED && order.paymentMethod === PaymentMethod.CASH_ON_DELIVERY;
    return {status, paidAt: order.paidAt ?? (confirmsPayment ? now : null)};
}
