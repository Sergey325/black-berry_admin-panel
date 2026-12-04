"use client";

import {useTransition} from "react";
import {useRouter, useSearchParams} from "next/navigation";
import {FiX} from "react-icons/fi";
import {getOrderDateKey} from "@/app/utils/formatDate";

const inputClassName = "h-10 w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none transition focus:border-gray-500 focus:ring-2 focus:ring-gray-200 sm:w-[150px]";

const OrderDateFilter = () => {
    const router = useRouter();
    const params = useSearchParams();
    const [isPending, startTransition] = useTransition();
    const dateFrom = params.get("dateFrom") ?? "";
    const dateTo = params.get("dateTo") ?? "";
    const today = getOrderDateKey(new Date());

    const updateDates = (dates: {dateFrom?: string; dateTo?: string}) => {
        const nextParams = new URLSearchParams(params.toString());

        Object.entries(dates).forEach(([key, value]) => {
            if (value) {
                nextParams.set(key, value);
            } else {
                nextParams.delete(key);
            }
        });

        startTransition(() => {
            router.push(`/orders?${nextParams.toString()}`, {scroll: false});
        });
    };

    return (
        <div className={`flex w-full items-center gap-2 transition lg:w-fit ${isPending ? "opacity-60" : ""}`} aria-busy={isPending}>
            <input
                type="date"
                value={dateFrom}
                max={dateTo || today}
                onChange={(event) => updateDates({dateFrom: event.target.value})}
                aria-label="Дата від"
                className={inputClassName}
            />
            <span className="text-gray-400">—</span>
            <input
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                max={today}
                onChange={(event) => updateDates({dateTo: event.target.value})}
                aria-label="Дата до"
                className={inputClassName}
            />
            {(dateFrom || dateTo) && (
                <button
                    type="button"
                    onClick={() => updateDates({dateFrom: "", dateTo: ""})}
                    aria-label="Скинути дати"
                    className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-500 transition hover:bg-gray-50 hover:text-gray-800"
                >
                    <FiX className="size-4"/>
                </button>
            )}
        </div>
    );
};

export default OrderDateFilter;
