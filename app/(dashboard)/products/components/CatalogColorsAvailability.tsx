"use client";

import {useState} from "react";
import {useRouter} from "next/navigation";
import toast from "react-hot-toast";
import {
    ICatalogColorAvailability,
    setCatalogColorAvailability,
} from "@/app/actions/catalogColorAvailability";
import {showConfirmationToast} from "@/app/components/ConfirmationToast";
import {CACHE_INVALIDATION_WARNING} from "@/app/utils/cacheInvalidationWarning";
import {pluralizeUk} from "@/app/utils/pluralizeUk";

type Props = {
    colors: ICatalogColorAvailability[];
    isOpen: boolean;
};

const CatalogColorsAvailability = ({colors, isOpen}: Props) => {
    const router = useRouter();
    const [pendingColorId, setPendingColorId] = useState<number | null>(null);

    const handleToggle = (color: ICatalogColorAvailability, available: boolean) => {
        const variantsLabel = `${color.totalCount} ${pluralizeUk(color.totalCount, ["варіант", "варіанти", "варіантів"])}`;

        showConfirmationToast({
            toastId: `catalog-color-availability-${color.id}`,
            message: available
                ? `Повернути в наявність усі розміри кольору «${color.name}» (${color.code})? Комбіновані кольори увімкнуться, лише якщо інші їхні кольори в наявності.`
                : `Зняти з наявності всі розміри кольору «${color.name}» (${color.code})? Це вплине на ${variantsLabel}, включно з комбінованими кольорами.`,
            confirmLabel: available ? "Увімкнути" : "Вимкнути",
            pendingLabel: "Збереження…",
            variant: available ? "primary" : "danger",
            onConfirmAction: async () => {
                setPendingColorId(color.id);
                try {
                    const {changedCount, cacheInvalidated} = await setCatalogColorAvailability(color.id, available);

                    if (!cacheInvalidated) {
                        toast(CACHE_INVALIDATION_WARNING, {icon: "⚠️"});
                    } else if (changedCount === 0) {
                        toast("Змін немає", {icon: "ℹ️"});
                    } else {
                        toast.success(`Оновлено ${changedCount} ${pluralizeUk(changedCount, ["розмір", "розміри", "розмірів"])}`);
                    }
                    router.refresh();
                } catch (error: unknown) {
                    toast.error(error instanceof Error ? error.message : "Не вдалося оновити наявність");
                    throw error;
                } finally {
                    setPendingColorId(null);
                }
            },
        });
    };

    return (
        <div className={`grid transition-[grid-template-rows,margin] duration-300 ${isOpen ? "grid-rows-[1fr]" : "-mt-4 grid-rows-[0fr]"}`}>
            <div inert={!isOpen} className="overflow-hidden">
                <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm md:p-5">
                    <div className="mb-3">
                        <h2 className="font-semibold text-gray-900">Наявність за кольорами</h2>
                        <p className="mt-0.5 text-xs text-gray-500">
                            Зніміть позначку, щоб прибрати з наявності всі товари цього кольору
                        </p>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                        {colors.map((color) => {
                            const isAvailable = color.availableCount > 0;
                            const isPending = pendingColorId === color.id;

                            return (
                                <label
                                    key={color.id}
                                    className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 transition hover:border-gray-400 ${isAvailable ? "border-gray-200" : "border-gray-200 bg-gray-50 opacity-70"} ${pendingColorId !== null ? "pointer-events-none" : ""}`}
                                >
                                    <input
                                        type="checkbox"
                                        className="size-4 shrink-0 cursor-pointer accent-black"
                                        checked={isAvailable}
                                        disabled={pendingColorId !== null}
                                        onChange={(event) => handleToggle(color, event.target.checked)}
                                    />
                                    <span
                                        className="size-5 shrink-0 rounded-full border border-gray-300"
                                        style={{backgroundColor: color.hex}}
                                    />
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-sm font-medium text-gray-900">{color.name}</span>
                                        <span className="text-xs text-gray-500">
                                            {isPending ? "збереження..." : `Код ${color.code} · ${color.availableCount}/${color.totalCount}`}
                                        </span>
                                    </span>
                                </label>
                            );
                        })}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default CatalogColorsAvailability;
