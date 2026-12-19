import {NextResponse} from "next/server";
import {isAdminRequest, unauthorizedResponse} from "@/app/lib/adminApi";
import prisma from "@/app/lib/prisma";

export async function POST(req: Request) {
    if (!await isAdminRequest()) return unauthorizedResponse();
    const {name} = await req.json();

    if (typeof name !== "string" || !name.trim()) {
        return NextResponse.json({error: "Ім'я обов'язкове"}, {status: 400});
    }

    try {
        const worker = await prisma.worker.create({
            data: {name: name.trim()},
            select: {id: true, name: true, isActive: true},
        });
        return NextResponse.json(worker, {status: 201});
    } catch (error: unknown) {
        console.error(error);
        return NextResponse.json({error: "Помилка сервера"}, {status: 500});
    }
}
