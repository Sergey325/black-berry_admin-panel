"use server";

import {revalidatePath} from "next/cache";
import {Prisma} from "@prisma/client";
import prisma from "@/app/lib/prisma";
import {requireAdmin} from "@/app/lib/adminApi";
import {tryInvalidateStorefrontCache} from "@/app/lib/storefrontCache";

export interface ICatalogColorAvailability {
    id: number;
    code: string;
    name: string;
    hex: string;
    totalCount: number;
    availableCount: number;
}

const isNotDecorationColor = (filterAlias: "f" | "otherFilter") => Prisma.sql`
    NOT EXISTS (
        SELECT 1
        FROM "ProductColor" pc
        JOIN "Product" p ON p."id" = pc."productId"
        JOIN "Category" c ON c."id" = p."categoryId"
        WHERE pc."id" = ${Prisma.raw(`"${filterAlias}"`)}."productColorId" AND c."isDecoration" = TRUE
    )
`;

export async function getCatalogColorAvailability(): Promise<ICatalogColorAvailability[]> {
    await requireAdmin();

    return prisma.$queryRaw<ICatalogColorAvailability[]>`
        SELECT
            cc."id",
            cc."code",
            cc."name",
            cc."hex",
            COUNT(f."productColorId")::int AS "totalCount",
            COUNT(f."productColorId") FILTER (
                WHERE EXISTS (
                    SELECT 1 FROM "ProductSize" ps
                    WHERE ps."productColorId" = f."productColorId" AND ps."available" = TRUE
                )
            )::int AS "availableCount"
        FROM "CatalogColor" cc
        JOIN "ProductColorFilter" f ON f."catalogColorId" = cc."id"
        WHERE ${isNotDecorationColor("f")}
        GROUP BY cc."id"
        ORDER BY cc."name", cc."code"
    `;
}

export async function setCatalogColorAvailability(catalogColorId: number, available: boolean) {
    await requireAdmin();

    if (!Number.isInteger(catalogColorId) || catalogColorId <= 0) {
        throw new Error("Некоректний колір");
    }

    const changedSizes = available
        ? await prisma.$queryRaw<{id: number}[]>`
            UPDATE "ProductSize" ps
            SET "available" = TRUE
            FROM "ProductColorFilter" f
            WHERE
                f."productColorId" = ps."productColorId"
                AND f."catalogColorId" = ${catalogColorId}
                AND ${isNotDecorationColor("f")}
                AND ps."available" = FALSE
                AND (ps."quantity" IS NULL OR ps."quantity" > 0)
                AND NOT EXISTS (
                    SELECT 1 FROM "ProductColorFilter" other
                    WHERE
                        other."productColorId" = ps."productColorId"
                        AND other."catalogColorId" <> ${catalogColorId}
                        AND NOT EXISTS (
                            SELECT 1
                            FROM "ProductColorFilter" "otherFilter"
                            JOIN "ProductSize" "otherSize" ON "otherSize"."productColorId" = "otherFilter"."productColorId"
                            WHERE
                                "otherFilter"."catalogColorId" = other."catalogColorId"
                                AND "otherSize"."available" = TRUE
                                AND ${isNotDecorationColor("otherFilter")}
                        )
                )
            RETURNING ps."id"
        `
        : await prisma.$queryRaw<{id: number}[]>`
            UPDATE "ProductSize" ps
            SET "available" = FALSE
            FROM "ProductColorFilter" f
            WHERE
                f."productColorId" = ps."productColorId"
                AND f."catalogColorId" = ${catalogColorId}
                AND ${isNotDecorationColor("f")}
                AND ps."available" = TRUE
            RETURNING ps."id"
        `;

    const changedSizeIds = changedSizes.map(({id}) => id);
    const cacheInvalidated = changedSizeIds.length === 0
        || await tryInvalidateStorefrontCache({action: "stockChanged", changedSizeIds});

    revalidatePath("/products");

    return {changedCount: changedSizeIds.length, cacheInvalidated};
}
