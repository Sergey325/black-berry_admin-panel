import {getOrders, type IOrder, type IOrdersPage, type IOrdersParams} from "@/app/actions/getOrders";
import {orderStatuses} from "@/app/(dashboard)/orders/components/OrderSummary";
import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {useRouter, useSearchParams} from "next/navigation";
import qs from "query-string";
import {FiPlus, FiUsers} from "react-icons/fi";
import type {IWorker} from "@/app/actions/getWorkers";
import ToolTip from "@/app/components/ToolTip";
import WorkersPanel from "@/app/(dashboard)/orders/components/WorkersPanel";
import {AiOutlineLoading} from "react-icons/ai";
import {formatDate, getOrderDateKey} from "@/app/utils/formatDate";
import OrderCard from "@/app/(dashboard)/orders/components/OrderCard";
import Dropdown from "@/app/components/DropDown";
import {pluralizeUk} from "@/app/utils/pluralizeUk";
import SearchInput from "@/app/components/SearchInput";
import OrderDateFilter from "@/app/(dashboard)/orders/components/OrderDateFilter";

type Props = {
    initialPage: IOrdersPage;
    version: string;
    filters: IOrdersParams;
    workers: IWorker[];
    onAdd: () => void;
    onEdit: (order: IOrder) => void;
};

const AllOrders = ({initialPage, version, filters, workers, onAdd, onEdit}: Props) => {
    const params = useSearchParams();
    const router = useRouter();
    const [workersOpen, setWorkersOpen] = useState(false);
    const status = useMemo(() => {
        return params?.get("status") || "All";
    }, [params])
    const workerFilter = params?.get("workerId") || "All";

    const statusOptions = orderStatuses.map((option) => ({
        ...option,
        onClick: () => handleChangeFilter("status", option.value),
    }));

    const workerOptions = [
        {value: "All", label: "Усі працівники", onClick: () => handleChangeFilter("workerId", "All")},
        ...workers.map((worker) => ({
            value: String(worker.id),
            label: worker.isActive ? worker.name : `${worker.name} (неактивний)`,
            onClick: () => handleChangeFilter("workerId", String(worker.id)),
        })),
    ];

    const handleChangeFilter = useCallback((key: "status" | "workerId", value: string) => {
        let currentQuery = {}

        if ((params?.get(key) || "All") === value) return null

        if(params){
            currentQuery = qs.parse(params.toString())
        }

        const updatedQuery = {
            ...currentQuery,
            [key]: value === "All" && key === "workerId" ? null : value
        }

        const url = qs.stringifyUrl({
            url: '/orders',
            query: updatedQuery
        }, {skipNull: true})

        router.push(url)
    }, [params, router])

    return (
        <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-3 2xl:flex-row 2xl:items-center 2xl:justify-between">
                <div className="flex w-full items-center gap-3 2xl:min-w-fit">
                    <SearchInput
                        searchParam="search"
                        placeholder="Пошук за №, ТТН, прізвищем, телефоном або email..."
                    />
                    <button
                        type="button"
                        className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-black px-3 text-sm font-medium text-white transition hover:bg-gray-800 sm:px-4"
                        onClick={onAdd}
                    >
                        <FiPlus className="size-5"/>
                        <span className="hidden sm:inline">Додати замовлення</span>
                    </button>
                </div>
                <div className="flex w-full flex-col gap-3 md:flex-row md:flex-wrap md:justify-between 2xl:w-fit 2xl:flex-nowrap">
                    <OrderDateFilter/>
                    <div className="flex w-full flex-col gap-3 md:w-auto md:flex-row">
                        <Dropdown
                            options={[
                                {
                                    value: "All",
                                    label: "Усі",
                                    onClick:function() {handleChangeFilter("status", "All")}
                                },
                                ...statusOptions,
                            ]}
                            defaultValue={status}
                            className="md:w-44 md:shrink-0"
                        />
                        <div className="flex w-full min-w-0 items-center gap-2 md:w-60 md:shrink-0">
                            <Dropdown
                                options={workerOptions}
                                defaultValue={workerFilter}
                            />
                            <ToolTip label="Працівники">
                                <button
                                    type="button"
                                    onClick={() => setWorkersOpen(open => !open)}
                                    aria-label="Керування працівниками"
                                    aria-expanded={workersOpen}
                                    className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-black text-white transition hover:bg-gray-800"
                                >
                                    <FiUsers className="size-5"/>
                                </button>
                            </ToolTip>
                        </div>
                    </div>
                </div>
            </div>
            {workersOpen && <WorkersPanel workers={workers}/>}
            <OrderResults key={version} initialPage={initialPage} filters={filters} workers={workers} onEdit={onEdit}/>
        </div>
    );
};

const OrderResults = ({initialPage, filters, workers, onEdit}: Pick<Props, "initialPage" | "filters" | "workers" | "onEdit">) => {
    const params = useSearchParams();
    const router = useRouter();
    const status = params.get("status") || "All";
    const hasSearch = Boolean(params.get("search")?.trim());
    const hasDate = Boolean(params.get("dateFrom") || params.get("dateTo"));
    const [page, setPage] = useState(initialPage);
    const [isLoading, setIsLoading] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const loadTrigger = useRef<HTMLDivElement>(null);
    const requestInFlight = useRef(false);
    const isMounted = useRef(false);
    const {orders, nextCursor, dailySummaries} = page;

    useEffect(() => {
        isMounted.current = true;
        return () => {
            isMounted.current = false;
        };
    }, []);

    const loadMore = useCallback(async () => {
        if (!isMounted.current || !nextCursor || requestInFlight.current) return;

        requestInFlight.current = true;
        setIsLoading(true);
        setLoadError(null);

        try {
            const nextPage = await getOrders(filters, nextCursor);
            if (!isMounted.current) return;

            setPage(currentPage => {
                const loadedIds = new Set(currentPage.orders.map(order => order.id));
                const summaries = new Map(currentPage.dailySummaries.map(summary => [summary.date, summary]));
                nextPage.dailySummaries.forEach(summary => summaries.set(summary.date, summary));

                return {
                    orders: [...currentPage.orders, ...nextPage.orders.filter(order => !loadedIds.has(order.id))],
                    nextCursor: nextPage.nextCursor,
                    dailySummaries: [...summaries.values()],
                };
            });
        } catch {
            if (isMounted.current) {
                setLoadError("Не вдалося завантажити замовлення. Спробуйте ще раз.");
            }
        } finally {
            requestInFlight.current = false;
            if (isMounted.current) setIsLoading(false);
        }
    }, [filters, nextCursor]);

    useEffect(() => {
        const trigger = loadTrigger.current;
        if (!trigger || !nextCursor || isLoading || loadError || typeof IntersectionObserver === "undefined") return;

        const observer = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) void loadMore();
        }, {rootMargin: "300px"});
        observer.observe(trigger);

        return () => observer.disconnect();
    }, [isLoading, loadError, loadMore, nextCursor]);

    const groupedOrders = Object.entries(
        orders.reduce((acc, order) => {
            const date = getOrderDateKey(order.createdAt);

            if (!acc[date]) {
                acc[date] = [];
            }

            acc[date].push(order);

            return acc;
        }, {} as Record<string, typeof orders>)
    );

    return (
        <div className="flex flex-col gap-5">
            {orders.length === 0 && (
                <div className="flex min-h-64 flex-col items-center justify-center rounded-xl border border-gray-200 bg-white px-4 text-center shadow-sm">
                    <p className="font-medium text-gray-700">
                        {hasSearch
                            ? "Замовлень за вашим запитом не знайдено"
                            : hasDate ? "Замовлень за обраний період не знайдено" : "Замовлень із вказаним статусом не знайдено"}
                    </p>
                    <p className="mt-1 text-base text-gray-600">
                        {hasSearch ? "Перевірте запит або змініть фільтр" : hasDate ? "Спробуйте обрати інший період або статус" : "Спробуйте обрати інший статус"}
                    </p>
                    {!hasSearch && (status !== "All" || hasDate) && (
                        <button type="button" className="mt-5 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50" onClick={() => router.push("/orders")}>Скинути фільтр</button>
                    )}
                </div>
            )}
            {groupedOrders.map(([date, orders]) => {
                const summary = dailySummaries.find(summary => summary.date === date);

                return (
                    <section key={date} className="space-y-3">
                        <div className="flex items-center gap-3">
                            <div className="h-px flex-1 bg-gray-200" />
                            <div className="whitespace-nowrap rounded-full border border-gray-200 bg-white px-4 py-2 text-center shadow-sm">
                                <div className="text-base font-semibold text-gray-900">
                                    {formatDate(orders[0].createdAt)}
                                </div>
                                <div className="mt-0.5 text-sm text-gray-600">
                                    {summary?.ordersCount ?? orders.length} {pluralizeUk(summary?.ordersCount ?? orders.length, ["замовлення", "замовлення", "замовлень"])} · {(summary?.totalAmount ?? 0).toLocaleString("uk-UA")} грн
                                </div>
                            </div>
                            <div className="h-px flex-1 bg-gray-200" />
                        </div>
                        <div className="space-y-3">
                            {orders.map(order => <OrderCard key={order.id} order={order} workers={workers} onEdit={onEdit}/>) }
                        </div>
                    </section>
                );
            })}
            {nextCursor && (
                <div ref={loadTrigger} className="flex min-h-20 flex-col items-center justify-center gap-3" aria-live="polite" aria-busy={isLoading}>
                    {isLoading ? (
                        <div role="status" className="flex items-center gap-2 text-sm text-gray-600">
                            <AiOutlineLoading className="size-5 animate-spin" aria-hidden="true"/>
                            Завантаження замовлень...
                        </div>
                    ) : (
                        <>
                            {loadError && <p role="alert" className="text-center text-sm text-red-600">{loadError}</p>}
                            <button
                                type="button"
                                onClick={() => void loadMore()}
                                className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
                            >
                                {loadError ? "Спробувати ще раз" : "Завантажити ще"}
                            </button>
                        </>
                    )}
                </div>
            )}
        </div>
    );
};

export default AllOrders;
