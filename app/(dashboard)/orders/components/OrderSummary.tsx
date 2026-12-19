import React from "react";
import {useRouter} from "next/navigation";
import {IOrder} from "@/app/actions/getOrders";
import {OrderStatus} from "@prisma/client";
import toast from "react-hot-toast";
import {formatDateAndTime} from "@/app/utils/formatDate";
import axios from "axios";
import Dropdown from "@/app/components/DropDown";
import {FiCopy} from "react-icons/fi";
import {canChangeOrderStatus} from "@/app/lib/orderStatus";
import {getOrderFullAmount} from "@/app/lib/orderTotal";
import type {IWorker} from "@/app/actions/getWorkers";

type Props = {
    order: IOrder;
    workers: IWorker[];
};

type StatusOption = {
    value: OrderStatus;
    label: string;
};

export const orderStatuses: StatusOption[] = [
    {
        value: OrderStatus.PENDING,
        label: "Створено",
    },
    {
        value: OrderStatus.PAID,
        label: "Оплачено",
    },
    {
        value: OrderStatus.MANUFACTURING,
        label: "Виготовляється",
    },
    {
        value: OrderStatus.PACKED,
        label: "Запаковано",
    },
    {
        value: OrderStatus.SHIPPED,
        label: "Відправлено",
    },
    {
        value: OrderStatus.ARRIVED,
        label: "Доставлено",
    },
    {
        value: OrderStatus.DELIVERED,
        label: "Отримано",
    },
    {
        value: OrderStatus.CANCELLED,
        label: "Відмінено",
    },
    {
        value: OrderStatus.REFUNDED,
        label: "Повернено",
    },
    {
        value: OrderStatus.FAILED,
        label: "Помилка оплати",
    },
];

const NO_WORKER = "none";
const workerAssignableStatuses: OrderStatus[] = [OrderStatus.PAID, OrderStatus.MANUFACTURING, OrderStatus.PACKED];

const OrderSummary = ({order, workers}: Props) => {
    const router = useRouter()
    const canAssignWorker = workerAssignableStatuses.includes(order.status);
    const workerOptions = [
        {value: NO_WORKER, label: "Не призначено", onClick: () => onChangeWorker(null)},
        ...workers
            .filter((worker) => worker.isActive || worker.id === order.workerId)
            .map((worker) => ({
                value: String(worker.id),
                label: worker.isActive ? worker.name : `${worker.name} (неактивний)`,
                onClick: () => onChangeWorker(worker.id),
            })),
    ];

    const onChangeWorker = async (workerId: number | null) => {
        if (workerId === order.workerId) return;
        await axios.patch(`/api/order/${order.id}`, {workerId})
        .then(() => {
            router.refresh()
            toast.success("Працівника оновлено!")
        })
        .catch((error) => {
            toast.error(error?.response?.data?.error)
        });
    }
    const isDeliveredCashOnDelivery = order.paymentMethod === "CASH_ON_DELIVERY" && order.status === OrderStatus.DELIVERED;

    const statusOptions = orderStatuses.filter(({value}) => canChangeOrderStatus(order.status, value)
        && (value !== OrderStatus.REFUNDED || order.paidAt !== null)).map((option) => ({
        ...option,
        onClick: () => onChangeStatus(option.value),
    }));

    const onChangeStatus  = async (status: string) => {
        await axios.patch(`/api/order/${order.id}`, {
            status: status,
        })
        .then(()=> {
            router.refresh()
            toast.success("Статус оновлено!")
        })
        .catch((error) => {
            toast.error(error?.response?.data?.error)
        });
    }

    const copyToClipboard = async (text: string) => {
        await navigator.clipboard.writeText(text);
    };

    return (
        <aside className="self-start rounded-xl border border-gray-200 bg-gray-50 p-4 text-gray-900">
            <h2 className="font-semibold">
                Підсумок замовлення
            </h2>

            <div className="mt-5 space-y-4 text-base">
                <div className="flex items-start justify-between gap-4">
                    <span className="text-gray-600">Створено</span>
                    <span className="text-right font-medium text-gray-800">{formatDateAndTime(order.createdAt)}</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                    <p className="text-gray-600">Статус</p>
                    <Dropdown options={statusOptions} value={order.status} buttonClassName="py-1.5! px-3!" className="max-w-[170px]"/>
                </div>
                <div className="flex items-center justify-between gap-4">
                    <p className="text-gray-600">Працівник</p>
                    <Dropdown
                        options={workerOptions}
                        value={order.workerId === null ? NO_WORKER : String(order.workerId)}
                        disabled={!canAssignWorker}
                        buttonClassName="py-1.5! px-3!"
                        className="max-w-[170px]"
                    />
                </div>
                <div className="flex items-start justify-between gap-4">
                    <span className="text-gray-600">Спосіб оплати</span>
                    <span className="max-w-[60%] text-right font-medium text-gray-800">{order.paymentMethod === "CASH_ON_DELIVERY" ? "Післяплата" : "Повна оплата"}</span>
                </div>
                <div className="flex items-start justify-between gap-4">
                    <span className="text-gray-600">{order.paymentMethod === "CASH_ON_DELIVERY" ? "Джерело передоплати" : "Джерело оплати"}</span>
                    <span className="max-w-[60%] text-right font-medium text-gray-800">{order.paymentSource === "CURRENT_ACCOUNT" ? "Переказ на рахунок (IBAN)" : "Monobank"}</span>
                </div>
                {
                    order.ttnNumber && (
                        <div className="flex items-center justify-between gap-4">
                            <span className="text-gray-600">ТТН</span>
                            <button
                                type="button"
                                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-medium text-gray-800 transition hover:bg-gray-200"
                                onClick={() => {
                                    if(!order.ttnNumber) return
                                    copyToClipboard(order.ttnNumber)
                                    toast.success("ТТН скопійовано")
                                }}
                            >
                                {order.ttnNumber}
                                <FiCopy className="size-3.5 text-gray-500"/>
                            </button>
                        </div>
                    )
                }
                {order.paymentMethod === "CASH_ON_DELIVERY" && !isDeliveredCashOnDelivery && (
                    <div className="flex items-end justify-between gap-4 border-t border-gray-300 pt-4">
                        <div className="font-medium text-gray-700">Сума замовлення</div>
                        <span className="text-lg font-semibold text-gray-950">{getOrderFullAmount(order).toLocaleString("uk-UA")} грн</span>
                    </div>
                )}
                <div className="flex items-end justify-between gap-4 ">
                    <div className="font-medium text-gray-700">Усього оплачено</div>
                    <span className="text-lg font-semibold text-gray-950">{(isDeliveredCashOnDelivery ? getOrderFullAmount(order) : order.totalAmount).toLocaleString("uk-UA")} грн</span>
                </div>

            </div>
        </aside>
    );
};

export default OrderSummary;
