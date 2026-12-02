"use client";

import {Control, UseFormGetValues, UseFormSetValue, useWatch} from "react-hook-form";
import {FormValuesProduct} from "@/app/types";
import CheckBox from "@/app/components/CheckBox";
import {showConfirmationToast} from "@/app/components/ConfirmationToast";

type Props = {
    control: Control<FormValuesProduct>;
    getValues: UseFormGetValues<FormValuesProduct>;
    setValue: UseFormSetValue<FormValuesProduct>;
};

const ProductAvailabilityToggle = ({control, getValues, setValue}: Props) => {
    const colors = useWatch({control, name: "colors"}) ?? [];
    const sizes = colors.flatMap((color) => color.sizes ?? []);
    const availableCount = sizes.filter(({available}) => available).length;

    if (sizes.length === 0) return null;

    const applyAvailability = (available: boolean) => {
        getValues("colors").forEach((color, colorIndex) => {
            color.sizes.forEach((size, sizeIndex) => {
                if (size.available === available || (available && size.quantity === 0)) return;
                setValue(`colors.${colorIndex}.sizes.${sizeIndex}.available`, available, {shouldDirty: true});
            });
        });
    };

    const handleChange = (available: boolean) => {
        showConfirmationToast({
            toastId: "product-availability-toggle",
            message: available
                ? "Повернути в наявність усі розміри всіх кольорів товару?"
                : "Зняти з наявності всі розміри всіх кольорів товару?",
            confirmLabel: available ? "Увімкнути" : "Вимкнути",
            pendingLabel: "Застосування…",
            variant: available ? "primary" : "danger",
            onConfirmAction: () => applyAvailability(available),
        });
    };

    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <CheckBox
                label="Усі кольори в наявності"
                checked={availableCount > 0}
                onChange={handleChange}
                colorOnChecked="text-gray-950"
                labelStyle="text-nowrap text-base font-medium"
            />
            <span className="text-xs text-gray-500">
                {availableCount}/{sizes.length} розмірів у наявності · зміни застосуються після збереження товару
            </span>
        </div>
    );
};

export default ProductAvailabilityToggle;
