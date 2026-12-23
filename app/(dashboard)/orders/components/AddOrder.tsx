import {Controller, useFieldArray, useForm, useWatch} from "react-hook-form";
import axios from "axios";
import {type IOrderProduct, searchOrderProducts} from "@/app/actions/getProducts";
import {useEffect, useState} from "react";
import toast from "react-hot-toast";
import {City, FormValuesOrder, Warehouse} from "@/app/types";
import NovaPoshtaSelect from "@/app/(dashboard)/orders/components/NovePoshtaSelect";
import ContactForm from "@/app/(dashboard)/orders/components/ContactForm";
import ToolTip from "@/app/components/ToolTip";
import {useRouter} from "next/navigation";
import {IoIosArrowBack} from "react-icons/io";
import {FiTrash2} from "react-icons/fi";
import Image from "next/image";
import SearchSelect, {SearchSelectOption} from "@/app/components/SearchSelect";
import ImagesUpload from "@/app/components/ImagesUpload";
import {FiPlus} from "react-icons/fi";
import Dropdown from "@/app/components/DropDown";
import CheckBox from "@/app/components/CheckBox";
import type {IOrder} from "@/app/actions/getOrders";
import type {PaymentSource, TrafficSource} from "@prisma/client";
import Loader from "@/app/components/Loader";
import {showConfirmationToast} from "@/app/components/ConfirmationToast";
import {calculateCodPrepayment, MIN_COD_PREPAYMENT} from "@/app/lib/orderTotal";
import type {OrderDocumentChanges} from "@/app/lib/orderDocuments";
import {calculatePriceWithDiscount} from "@/app/utils/calculateDiscount";
import {getOrderDateKey} from "@/app/utils/formatDate";

type Props = {
    products: IOrderProduct[];
    order?: IOrder;
    codPrepaymentPercent: number;
};

type OrderSaveResponse = {
    ttn?: {
        status: "skipped" | "done" | "failed";
        error: string | null;
    };
    fiscalization: {
        status: "skipped" | "done" | "failed";
        error: string | null;
    };
};

type OrderSaveError = {
    error?: string;
    documents?: OrderDocumentChanges;
    version?: string;
    canSkipTtnCreation?: boolean;
    ttnInTransit?: boolean;
    createdTtnNumber?: string;
};

function getDocumentConfirmation(
    {ttn, receipt}: OrderDocumentChanges,
    ttnNumber: string,
    canSkipTtnCreation: boolean,
    replacesTtn: boolean,
    ttnInTransit: boolean,
) {
    const ttnInTransitWarning = ttnInTransit
        ? "ТТН уже передана Новій пошті, тому її не буде оновлено автоматично. Змініть вартість і суму післяплати в кабінеті Нової пошти."
        : "";
    const receiptAction = receipt === "replace" ? "оформить повернення попереднього чека та видасть новий"
        : receipt === "create" ? "створить фіскальний чек" : null;
    const receiptReminder = receipt === "replace" ? " Перевірте, що зміни відповідають фактичній оплаті." : "";
    if (ttn === "create") {
        const question = replacesTtn ? "Перестворити ТТН для цього замовлення?" : "Створити нову ТТН для цього замовлення?";
        const receiptMessage = receiptAction
            ? `${canSkipTtnCreation ? "В обох випадках збереження" : "Після створення ТТН система"} ${receiptAction}.`
            : "";
        return [question, receiptMessage, receiptReminder.trim()].filter(Boolean).join(" ");
    }

    const actions = [
        ttn === "update" ? "оновить ТТН у Новій пошті"
            : ttn === "link" ? (ttnNumber ? `прив’яже ТТН №${ttnNumber}` : "відв’яже ТТН") : null,
        receiptAction,
    ].filter(Boolean);

    const actionsMessage = actions.length ? `Збереження ${actions.join(" та ")}.${receiptReminder}` : "";
    return [ttnInTransitWarning, actionsMessage].filter(Boolean).join(" ");
}

const trafficSourceOptions = [
    {value: "FACEBOOK", label: "Facebook"},
    {value: "INSTAGRAM", label: "Instagram"},
    {value: "TELEGRAM", label: "Telegram"},
    {value: "PROM", label: "Prom"},
    {value: "GOOGLE_SEARCH", label: "Google Search"},
    {value: "GOOGLE_FREE_LISTING", label: "Google Free Listing"},
] satisfies {value: TrafficSource; label: string}[];

const paymentSourceOptions = [
    {value: "MONOBANK", label: "Monobank"},
    {value: "CURRENT_ACCOUNT", label: "Переказ на рахунок (IBAN)"},
] satisfies {value: PaymentSource; label: string}[];

const AddOrder = ({products: initialProducts, order, codPrepaymentPercent}: Props) => {
    const router = useRouter();
    const [products, setProducts] = useState(initialProducts);
    const [query, setQuery] = useState("");
    const [result, setResult] = useState<{query: string; products: IOrderProduct[]; failed: boolean} | null>(null);
    const term = query.trim();

    useEffect(() => {
        if (!term) return;
        let active = true;
        const timer = setTimeout(async () => {
            try {
                const matches = await searchOrderProducts(term);
                if (active) setResult({query: term, products: matches, failed: false});
            } catch {
                if (active) setResult({query: term, products: [], failed: true});
            }
        }, 300);
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [term]);
    const [isSaving, setIsSaving] = useState(false);
    const [isConfirming, setIsConfirming] = useState(false);
    const confirmationToastId = `save-order-documents-${order?.id}`;
    const hasFiscalReceipt = Boolean(order?.checkboxReceiptId || order?.checkboxReceiptStatus === "DONE");
    const [selectedCity, setSelectedCity] = useState<City | null>(() => order?.city ? {
        ref: order.cityRef ?? "",
        name: order.city,
        area: order.area ?? "",
    } : null);
    const [selectedWarehouse, setSelectedWarehouse] = useState<Warehouse | null>(() => order?.warehouse ? {
        ref: order.warehouseRef ?? "",
        number: order.warehouseNumber?.toString() ?? "",
        description: order.warehouse,
    } : null);

    const { register, control, handleSubmit, setValue, formState: { errors, isSubmitting }, setError, clearErrors, reset } = useForm<FormValuesOrder>({
        defaultValues: {
            firstName: order?.firstName ?? "",
            lastName: order?.lastName ?? "",
            phone: order?.phone ?? "",
            email: order?.email ?? "",
            comment: order?.comment ?? "",
            city: order?.city ?? "",
            area: order?.area ?? "",
            cityRef: order?.cityRef ?? "",
            warehouse: order?.warehouse ?? "",
            warehouseRef: order?.warehouseRef ?? "",
            ttnNumber: order?.ttnNumber ?? "",
            orderDate: order ? getOrderDateKey(order.createdAt) : undefined,
            paymentMethod: order?.paymentMethod ?? "MONOBANK",
            prepaymentAmount: order?.paymentMethod === "CASH_ON_DELIVERY" && order.status !== "DELIVERED" ? order.totalAmount : null,
            isWholesale: order?.isWholesale ?? false,
            createFiscalReceipt: !order,
            paymentSource: order?.paymentSource ?? "MONOBANK",
            trafficSource: order?.trafficSource ?? null,
            items: order?.items.map((item) => ({
                orderItemId: item.id,
                productId: item.productId,
                productColorId: item.productColorId,
                name: item.name,
                color: item.color ?? "",
                colorName: item.colorName ?? "",
                colorCode: item.colorCode ?? "",
                size: item.size ?? "",
                price: item.price,
                quantity: item.quantity,
                imageUrl: item.imageUrl ?? "",
                isCustom: item.isCustom,
                isLined: item.isLined,
                manufacturingPrice: item.manufacturingPrice,
            })) ?? [],
        },
    });

    useEffect(() => () => toast.dismiss(confirmationToastId), [confirmationToastId]);

    useEffect(() => {
        setValue("city", selectedCity?.name ?? "");
        setValue("area", selectedCity?.area ?? "");
        setValue("cityRef", selectedCity?.ref ?? "");
    }, [selectedCity, setValue]);

    useEffect(() => {
        setValue("warehouse", selectedWarehouse?.description ?? "");
        setValue("warehouseRef", selectedWarehouse?.ref ?? "");
    }, [selectedWarehouse, setValue]);

    const { fields: itemFields, append: appendItem, remove: removeItem } = useFieldArray({
        control,
        name: "items",
        rules: {
            required: "Додайте хоча б один товар",
            minLength: {
                value: 1,
                message: "Додайте хоча б один товар",
            },
        },
    });

    const [paymentMethod, watchedItems, manualPrepaymentAmount] = useWatch({
        control,
        name: ["paymentMethod", "items", "prepaymentAmount"],
    });
    const matches = result?.query === term ? result.products : [];
    const productOptions: SearchSelectOption[] = matches.map((product) => ({
        id: product.id,
        label: product.name,
        imageUrl: product.colors[0]?.images[0]?.url,
        description: `${calculatePriceWithDiscount(product.price, product.discount)} грн`,
    }));

    const handleSelectProduct = (product: IOrderProduct) => {
        const firstColor = product.colors[0];

        if (!firstColor) {
            toast.error("У товару немає доступних кольорів");
            return;
        }
        setProducts(previous => previous.some(item => item.id === product.id) ? previous : [...previous, product]);
        appendItem({
            productId: product.id,
            productColorId: firstColor.id,
            colorName: firstColor.colorName,
            name: product.name,
            color: firstColor.color,
            colorCode: firstColor.colorCode ?? "",
            size: firstColor.sizes[0]?.size ?? "",
            price: calculatePriceWithDiscount(product.price, product.discount),
            quantity: 1,
            imageUrl: firstColor.images[0]?.url ?? "",
            isCustom: false,
            isLined: false,
        });
        clearErrors("items");
    };

    const handleAddCustomProduct = () => {
        appendItem({
            productId: null,
            productColorId: null,
            name: "",
            color: "",
            colorName: "",
            colorCode: "",
            size: "",
            price: 0,
            quantity: 1,
            imageUrl: "",
            isCustom: true,
            isLined: false,
            manufacturingPrice: null,
        });
        clearErrors("items");
    };

    const totalAmount = (watchedItems?.reduce((acc, item) => acc + Math.round((item?.price ?? 0) * 100) * (item?.quantity ?? 0), 0) ?? 0) / 100;
    const automaticPrepaymentAmount = calculateCodPrepayment(Number.isFinite(totalAmount) ? Math.max(0, totalAmount) : 0, codPrepaymentPercent);
    const hasSavedPrepayment = order?.paymentMethod === "CASH_ON_DELIVERY" && order.status !== "DELIVERED";
    const prepaymentAmount = manualPrepaymentAmount ?? (hasSavedPrepayment ? order.totalAmount : automaticPrepaymentAmount);
    const isDeliveredOrder = order?.status === "DELIVERED";

    const saveOrder = async (data: FormValuesOrder, confirmDocuments?: string, skipTtnCreation?: boolean) => {
        setIsSaving(true);
        try {
            const payload = {
                ...data,
                warehouseNumber: selectedWarehouse?.number ? Number(selectedWarehouse.number) : null,
                phone: data.phone.replace(/\D/g, ""),
                ttnNumber: data.ttnNumber.trim(),
                confirmDocuments,
                skipTtnCreation,
            };

            const response = order
                ? await axios.patch<OrderSaveResponse>(`/api/order/${order.id}`, payload)
                : await axios.post<OrderSaveResponse>("/api/order", payload);

            if (response.data.fiscalization.status === "failed") {
                toast.error(order
                    ? "Замовлення оновлено, але чек не створено"
                    : "Замовлення створено, але чек не створено");
            }
            if (response.data.ttn?.status === "failed") {
                toast.error("Замовлення оновлено, але ТТН не створено");
            }
            if (response.data.fiscalization.status !== "failed" && response.data.ttn?.status !== "failed") {
                toast.success(order ? "Замовлення оновлено!" : "Замовлення створено!");
            }

            reset();
            setSelectedCity(null);
            setSelectedWarehouse(null);
            router.replace("/orders");
        } catch(error: unknown) {
            const failure = axios.isAxiosError<OrderSaveError>(error) ? error.response?.data : undefined;
            if (failure?.createdTtnNumber) {
                setValue("ttnNumber", failure.createdTtnNumber, {shouldDirty: true});
            }
            if (order && !confirmDocuments && failure?.documents && failure.version) {
                const version = failure.version;
                const canSkipTtnCreation = failure.canSkipTtnCreation === true;
                const replacesTtn = Boolean(order.ttnNumber);
                const confirmSave = async (skipTtnCreation?: boolean) => {
                    await saveOrder(data, version, skipTtnCreation);
                    setIsConfirming(false);
                };
                setIsConfirming(true);
                showConfirmationToast({
                    toastId: confirmationToastId,
                    message: getDocumentConfirmation(failure.documents, data.ttnNumber.trim(), canSkipTtnCreation, replacesTtn, failure.ttnInTransit === true),
                    confirmLabel: failure.documents.ttn === "create" ? (replacesTtn ? "Перестворити ТТН" : "Створити ТТН") : "Підтвердити",
                    cancelLabel: canSkipTtnCreation ? "Зберегти без ТТН" : undefined,
                    pendingLabel: "Збереження…",
                    variant: "primary",
                    onConfirmAction: () => confirmSave(),
                    onCancelAction: canSkipTtnCreation ? () => confirmSave(true) : () => setIsConfirming(false),
                });
                return;
            }
            console.error(error);
            const message = failure?.error;
            toast.error(typeof message === "string" ? message : order ? "Помилка оновлення замовлення" : "Помилка створення замовлення");
        } finally {
            setIsSaving(false);
        }
    };

    const onSubmit = async (data: FormValuesOrder) => {
        if (!data.items.length) {
            toast.error("Додайте товар замовлення")
            document.getElementById("order-items")?.scrollIntoView({
                behavior: "smooth",
                block: "center",
            });

            return;
        }

        if (data.paymentMethod === "CASH_ON_DELIVERY" && !isDeliveredOrder && (
            !Number.isFinite(prepaymentAmount) || Math.round(prepaymentAmount * 100) < 1
            || Math.round(prepaymentAmount * 100) >= Math.round(totalAmount * 100)
        )) {
            setError("prepaymentAmount", {
                type: "manual",
                message: "Передоплата має бути більшою за 0 грн та меншою за суму замовлення",
            });
            return;
        }

        if (!order && data.createFiscalReceipt) {
            showConfirmationToast({
                toastId: "save-order-receipt-new",
                message: "Створити фіскальний чек для цього замовлення?",
                confirmLabel: "Створити чек",
                cancelLabel: "Без чека",
                pendingLabel: "Створення…",
                variant: "primary",
                onConfirmAction: () => saveOrder({...data, createFiscalReceipt: true}),
                onCancelAction: () => saveOrder({...data, createFiscalReceipt: false}),
            });
        } else {
            await saveOrder(data);
        }
    };

    return (
        <div aria-busy={isSubmitting || isSaving}>
            {(isSubmitting || isSaving) && (
                <div className="fixed inset-0 z-50 bg-white/80 backdrop-blur-sm" role="status" aria-label="Збереження замовлення">
                    <Loader />
                </div>
            )}
            <button type="button" disabled={isSaving || isSubmitting} className="group mb-5 inline-flex items-center gap-1 text-sm font-medium text-gray-600 transition hover:text-gray-950" onClick={() => router.replace("/orders?tab=AllOrders")}>
                <IoIosArrowBack className="size-5 group" />
                <span className="select-none">Повернутися до замовлень</span>
            </button>
            <form data-scroll-navigation onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-5">
                <fieldset disabled={isConfirming || isSaving} className="contents">
                <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm md:p-5">
                    <div className="mb-4">
                        <h2 className="font-semibold text-gray-900">Контактні дані</h2>
                        <p className="mt-1 text-base text-gray-600">Інформація про отримувача замовлення</p>
                    </div>
                    <div>
                        <ContactForm register={register} errors={errors} control={control}/>
                    </div>
                </section>

                <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm md:p-5">
                    <div className="mb-4">
                        <h2 className="font-semibold text-gray-900">Доставка</h2>
                        <p className="mt-1 text-base text-gray-600">Місто й відділення Нової пошти</p>
                    </div>
                    <div id="order-delivery">
                        <NovaPoshtaSelect
                            selectedCity={selectedCity}
                            setSelectedCity={setSelectedCity}
                            selectedWarehouse={selectedWarehouse}
                            setSelectedWarehouse={setSelectedWarehouse}
                        />
                    </div>
                    {order && (
                        <div className="mt-4 flex flex-col gap-1">
                            <label className="text-base font-medium text-gray-700">Номер ТТН</label>
                            <input
                                inputMode="numeric"
                                maxLength={14}
                                placeholder="14 цифр"
                                {...register("ttnNumber", {
                                    validate: (value) => !value || /^\d{14}$/.test(value) || "ТТН має містити 14 цифр",
                                })}
                                className="rounded-lg border border-gray-300 px-3 py-2.5 text-base outline-none transition focus:border-gray-500 focus:ring-2 focus:ring-gray-200"
                            />
                            {errors.ttnNumber && <p className="text-sm text-red-500">{errors.ttnNumber.message}</p>}
                        </div>
                    )}
                </section>

                {order && (
                    <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm md:p-5">
                        <div className="mb-4">
                            <h2 className="font-semibold text-gray-900">Дата замовлення</h2>
                            <p className="mt-1 text-base text-gray-600">При перенесенні на іншу дату буде встановлено час 23:59</p>
                        </div>
                        <input
                            type="date"
                            max={getOrderDateKey(new Date())}
                            aria-label="Дата замовлення"
                            {...register("orderDate", {
                                required: "Вкажіть дату замовлення",
                                validate: (value) => !value || value === getOrderDateKey(order.createdAt)
                                    || value <= getOrderDateKey(new Date()) || "Дата замовлення не може бути в майбутньому",
                            })}
                            className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-base outline-none transition focus:border-gray-500 focus:ring-2 focus:ring-gray-200 sm:w-auto"
                        />
                        {errors.orderDate && <p className="mt-1 text-sm text-red-500">{errors.orderDate.message}</p>}
                    </section>
                )}

                <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm md:p-5">
                    <div className="mb-4">
                        <h2 className="font-semibold text-gray-900">Джерело замовлення</h2>
                        <p className="mt-1 text-base text-gray-600">Звідки клієнт дізнався про магазин</p>
                    </div>
                    <Controller
                        control={control}
                        name="trafficSource"
                        render={({field}) => (
                            <Dropdown<TrafficSource | null>
                                options={trafficSourceOptions}
                                value={field.value}
                                onChange={(option) => field.onChange(option.value)}
                                placeholder="Оберіть джерело"
                            />
                        )}
                    />
                </section>

                <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm md:p-5">
                    <h2 className="font-semibold text-gray-900">Спосіб оплати</h2>
                    <label className="mt-4 flex cursor-pointer items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 transition hover:border-gray-300">
                        <input
                            type="checkbox"
                            {...register("isWholesale")}
                            className="size-4 shrink-0 accent-black"
                        />
                        <span className="text-base font-medium text-gray-900">Оптове замовлення</span>
                    </label>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                        {(["MONOBANK", "CASH_ON_DELIVERY"] as const).map((method) => (
                            <label key={method} className={`flex cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 text-base font-medium transition ${paymentMethod === method ? "border-gray-900 bg-gray-50 text-gray-950" : "border-gray-200 text-gray-700 hover:border-gray-400 select-none"}`}>
                                <input type="radio" value={method} {...register("paymentMethod")} className="accent-black" />
                                <span>{method === "MONOBANK" ? "Повна оплата" : "Накладений платіж"}</span>
                            </label>
                        ))}
                    </div>
                    {paymentMethod === "CASH_ON_DELIVERY" && !isDeliveredOrder && (
                        <div className="mt-4 flex w-full">
                            <div className="w-full">
                                <>
                                        <label htmlFor="prepayment-amount" className="text-base font-medium text-gray-700">Передоплата (грн)</label>
                                        <Controller
                                            control={control}
                                            name="prepaymentAmount"
                                            rules={{
                                                validate: (value) => paymentMethod !== "CASH_ON_DELIVERY" || value == null
                                                    || (Number.isFinite(value) && Math.round(value * 100) >= 1)
                                                    || "Передоплата має бути більшою за 0 грн",
                                            }}
                                            render={({field}) => (
                                                <input
                                                    id="prepayment-amount"
                                                    type="number"
                                                    inputMode="decimal"
                                                    min={0.01}
                                                    step={0.01}
                                                    max={Math.max(0, totalAmount - 0.01)}
                                                    name={field.name}
                                                    ref={field.ref}
                                                    onBlur={field.onBlur}
                                                    value={field.value ?? ""}
                                                    onChange={(event) => {
                                                        field.onChange(event.target.value === "" ? null : event.target.valueAsNumber);
                                                        clearErrors("prepaymentAmount");
                                                    }}
                                                    placeholder={automaticPrepaymentAmount.toString()}
                                                    aria-invalid={Boolean(errors.prepaymentAmount)}
                                                    aria-describedby="prepayment-description prepayment-error"
                                                    className="rounded-lg border border-gray-300 px-3 py-2.5 text-base outline-none transition focus:border-gray-500 focus:ring-2 focus:ring-gray-200 w-full"
                                                />
                                            )}
                                        />
                                        <p id="prepayment-description" className="text-sm text-gray-600">
                                            Будь-яка сума більша за 0 та менша за суму замовлення. {hasSavedPrepayment
                                                ? `Залиште порожнім, щоб зберегти поточну передоплату: ${prepaymentAmount.toLocaleString("uk-UA")} грн.`
                                                : `Залиште порожнім для автоматичного розрахунку: ${codPrepaymentPercent}%, округлення вгору до десятків, мінімум ${MIN_COD_PREPAYMENT} грн. Зараз: ${automaticPrepaymentAmount.toLocaleString("uk-UA")} грн.`}
                                        </p>
                                </>
                                {errors.prepaymentAmount && <p id="prepayment-error" className="text-sm text-red-500">{errors.prepaymentAmount.message}</p>}
                            </div>


                        </div>
                    )}
                    <div className="flex flex-col md:flex-row gap-3 w-full">
                        <div className="mt-4 w-full md:w-1/2">
                            <Controller
                                control={control}
                                name="paymentSource"
                                render={({field}) => (
                                    <Dropdown<PaymentSource>
                                        label={paymentMethod === "CASH_ON_DELIVERY" ? "Джерело передоплати" : "Джерело оплати"}
                                        options={paymentSourceOptions}
                                        value={field.value}
                                        onChange={(option) => field.onChange(option.value)}
                                    />
                                )}
                            />
                        </div>
                        {!hasFiscalReceipt && <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-lg border border-gray-200 bg-gray-50 px-2 py-2 transition hover:border-gray-300 w-full md:w-1/2">
                            <input
                                type="checkbox"
                                {...register("createFiscalReceipt")}
                                className="mt-1 size-4 shrink-0 accent-black"
                            />
                            <span>
                            <span className="block text-base font-medium text-gray-900">Створити фіскальний чек</span>
                            <span className="mt-0.5 block text-sm leading-5 text-gray-600">
                                {paymentMethod === "CASH_ON_DELIVERY" && !isDeliveredOrder
                                    ? `Буде створено чек передоплати ${prepaymentAmount} грн`
                                    : "Буде створено чек повної оплати"}
                            </span>
                        </span>
                        </label>}
                    </div>
                </section>

                <section id="order-items" className="flex flex-col gap-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm md:p-5">
                    <div>
                        <h2 className="font-semibold text-gray-900">Товари</h2>
                        <p className="mt-1 text-base text-gray-600">Додайте позиції та налаштуйте варіанти</p>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                        <SearchSelect
                            options={productOptions}
                            onSearchChange={setQuery}
                            emptyText={!term ? "Введіть назву товару" : result?.query !== term ? "Пошук…" : result.failed ? "Не вдалося завантажити товари" : "Нічого не знайдено"}
                            value={[]}
                            onChange={(selected) => {
                                const selectedProduct = matches.find((product) => product.id === selected[0]?.id);
                                if (selectedProduct) handleSelectProduct(selectedProduct);
                            }}
                            placeholder="Пошук товару..."
                            showImages
                        />
                        <button
                            type="button"
                            onClick={handleAddCustomProduct}
                            className="inline-flex h-[41.6px] items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-base font-medium text-gray-800 transition hover:border-gray-500 hover:bg-gray-50"
                        >
                            <FiPlus className="size-5"/>
                            Додати власний товар
                        </button>
                    </div>

                    {errors.items?.root && (
                        <p className="text-red-500 text-sm">
                            {errors.items.root.message}
                        </p>
                    )}
                    {itemFields.map((field, index) => {
                        const currentItem = watchedItems?.[index];
                        const product = products.find(p => p.id === currentItem?.productId);
                        const selectedColor = product?.colors.find(c => c.id === currentItem?.productColorId);
                        const isCustom = currentItem?.isCustom ?? field.isCustom;
                        const colorsOptions =
                            product?.colors.map(color => {
                                return {
                                    value: color.id,
                                    label: color.colorName,
                                    onClick: () => {
                                        setValue(`items.${index}.productColorId`, color.id);
                                        setValue(`items.${index}.color`, color.color);
                                        setValue(`items.${index}.colorName`, color.colorName);
                                        setValue(`items.${index}.colorCode`, color.colorCode ?? "");
                                        setValue(`items.${index}.size`, color.sizes[0]?.size ?? "");
                                        setValue(`items.${index}.imageUrl`, color.images[0]?.url ?? "");
                                    }
                                }
                            }) || []

                        const sizesOptions =
                            selectedColor?.sizes.map(size => {
                                return {
                                    value: size.size,
                                    label:size.size,
                                    onClick: () => setValue(`items.${index}.size`, size.size)
                                }
                            }) || []


                        return (
                            <div key={field.id} className="flex flex-col gap-4 rounded-xl border border-gray-200 bg-gray-50/60 p-4">

                                <div className="flex items-center justify-center gap-3">
                                    {currentItem?.imageUrl && (
                                        <Image src={currentItem.imageUrl} width={48} height={48} className="size-12 rounded object-cover" alt="" />
                                    )}
                                    <div className="min-w-0 flex-1">
                                        {isCustom ? (
                                            <>
                                                <input
                                                    {...register(`items.${index}.name`, {required: "Введіть назву товару"})}
                                                    placeholder="Назва товару*"
                                                    className="block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base outline-none transition focus:border-gray-500 focus:ring-2 focus:ring-gray-200"
                                                />
                                                {errors.items?.[index]?.name && (
                                                    <p className="mt-1 text-sm text-red-500">{errors.items[index].name.message}</p>
                                                )}
                                            </>
                                        ) : (
                                            <p className="font-medium">{currentItem?.name}</p>
                                        )}
                                    </div>
                                    <ToolTip label="Видалити">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                removeItem(index);
                                                if (itemFields.length === 1) {
                                                    setError("items", {
                                                        type: "manual",
                                                        message: "Додайте хоча б один товар",
                                                    });
                                                }
                                            }}
                                            className="inline-flex size-9 items-center justify-center rounded-lg text-gray-500 transition hover:bg-red-50 hover:text-red-600"
                                            aria-label="Видалити товар"
                                        >
                                            <FiTrash2 className="size-5"/>
                                        </button>
                                    </ToolTip>
                                </div>

                                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                                    <div className="flex flex-col gap-1">
                                        <label className="text-sm font-medium text-gray-700">Колір</label>
                                        {isCustom ? (
                                            <input
                                                {...register(`items.${index}.colorName`)}
                                                placeholder="Необов'язково"
                                                className="rounded-lg border border-gray-300 bg-white px-2 py-2 text-base outline-none"
                                            />
                                        ) : (
                                            <Dropdown
                                                value={currentItem?.productColorId}
                                                options={colorsOptions}
                                                className="min-w-0"
                                                buttonClassName={"rounded-lg! px-2! sm:px-4!"}
                                            />
                                        )}
                                    </div>

                                    <div className="flex flex-col gap-1">
                                        <label className="text-sm font-medium text-gray-700">Розмір</label>
                                        {isCustom ? (
                                            <input
                                                {...register(`items.${index}.size`)}
                                                placeholder="Необов'язково"
                                                className="rounded-lg border border-gray-300 bg-white px-2 py-2 text-base outline-none"
                                            />
                                        ) : (
                                            <Dropdown
                                                value={currentItem?.size}
                                                options={sizesOptions}
                                                className="min-w-0"
                                                buttonClassName={"rounded-lg! px-2! sm:px-4!"}
                                            />
                                        )}
                                    </div>

                                    <div className="flex flex-col gap-1">
                                        <label className="text-sm font-medium text-gray-700">Ціна (грн)</label>
                                        <input
                                            type="number"
                                            min={1}
                                            {...register(`items.${index}.price`, {
                                                valueAsNumber: true,
                                                required: "Введіть ціну",
                                                min: {value: 1, message: "Мінімальна ціна — 1 грн"},
                                            })}
                                            className="rounded-lg border border-gray-300 bg-white px-2 py-2 text-base outline-none"
                                        />
                                        {errors.items?.[index]?.price && (
                                            <p className="text-sm text-red-500">{errors.items[index].price.message}</p>
                                        )}
                                    </div>

                                    <div className="flex flex-col gap-1">
                                        <label className="text-sm font-medium text-gray-700">Кількість</label>
                                        <input
                                            type="number"
                                            min={1}
                                            {...register(`items.${index}.quantity`, {
                                                valueAsNumber: true,
                                                required: "Введіть кількість",
                                                min: {value: 1, message: "Мінімальна кількість — 1"},
                                            })}
                                            className="rounded-lg border border-gray-300 bg-white px-2 py-2 text-base outline-none"
                                        />
                                        {errors.items?.[index]?.quantity && (
                                            <p className="text-sm text-red-500">{errors.items[index].quantity.message}</p>
                                        )}
                                    </div>

                                </div>
                                <Controller
                                    control={control}
                                    name={`items.${index}.isLined`}
                                    render={({field}) => (
                                        <CheckBox label="З підкладкою" checked={field.value} onChange={field.onChange}/>
                                    )}
                                />
                                {isCustom && (
                                    <div className="flex flex-col gap-1 sm:w-1/4">
                                        <label className="text-sm font-medium text-gray-700">Ціна виготовлення (грн)</label>
                                        <input
                                            type="number"
                                            min={0}
                                            step="0.01"
                                            placeholder="Необов'язково"
                                            {...register(`items.${index}.manufacturingPrice`, {
                                                setValueAs: (value: string | number | null) => value === "" || value === null ? null : Number(value),
                                                min: {value: 0, message: "Не може бути від'ємною"},
                                            })}
                                            className="rounded-lg border border-gray-300 bg-white px-2 py-2 text-base outline-none"
                                        />
                                        {errors.items?.[index]?.manufacturingPrice && (
                                            <p className="text-sm text-red-500">{errors.items[index].manufacturingPrice.message}</p>
                                        )}
                                    </div>
                                )}
                                {isCustom && (
                                    <div className="flex flex-col gap-2">
                                        <label className="text-sm font-medium text-gray-700">Зображення</label>
                                        <ImagesUpload
                                            value={currentItem?.imageUrl ? [currentItem.imageUrl] : []}
                                            onChange={(images) => setValue(`items.${index}.imageUrl`, images[0] ?? "", {shouldDirty: true})}
                                            folder="BlackBerry/Orders/CustomItems"
                                            maxFiles={1}
                                            multiple={false}
                                            uploadLabel="Додати зображення (необов'язково)"
                                        />
                                    </div>
                                )}
                            </div>
                        );
                    })}

                    {itemFields.length > 0 && paymentMethod === "CASH_ON_DELIVERY" && !isDeliveredOrder && (
                        <div className="flex flex-col gap-2 text-base text-gray-700">
                            <div className="flex justify-between gap-3">
                                <span>Передоплата</span>
                                <span>{prepaymentAmount.toLocaleString("uk-UA")} грн</span>
                            </div>
                            <div className="flex justify-between gap-3">
                                <span>До сплати при отриманні</span>
                                <span>{Math.max(0, totalAmount - prepaymentAmount).toLocaleString("uk-UA")} грн</span>
                            </div>
                        </div>
                    )}
                    {itemFields.length > 0 && (
                        <div className="flex items-center justify-between rounded-lg bg-gray-900 px-4 py-3 text-white">
                            <span className="text-base text-gray-100">Сума замовлення</span>
                            <span className="font-semibold">{totalAmount.toLocaleString("uk-UA")} грн</span>
                        </div>
                    )}
                </section>

                <button type="submit" disabled={isSubmitting || isSaving} className="rounded-lg bg-black py-3 text-base font-medium text-white transition hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-60">
                    {isSubmitting || isSaving ? "Збереження..." : order ? "Оновити замовлення" : "Створити замовлення"}
                </button>
                </fieldset>
            </form>
        </div>
    );
};

export default AddOrder;
