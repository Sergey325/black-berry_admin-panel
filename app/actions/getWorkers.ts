"use server";
import {requireAdmin} from "@/app/lib/adminApi";

import prisma from "@/app/lib/prisma";

export interface IWorker {
    id: number;
    name: string;
    isActive: boolean;
}

export async function getWorkers(): Promise<IWorker[]> {
    await requireAdmin();
    try {
        return await prisma.worker.findMany({
            select: {id: true, name: true, isActive: true},
            orderBy: [{isActive: "desc"}, {name: "asc"}],
        });
    } catch (error) {
        console.error("Failed to get workers:", error);

        throw new Error("Failed to get workers");
    }
}
