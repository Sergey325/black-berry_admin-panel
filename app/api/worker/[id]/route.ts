import {NextResponse} from "next/server";
import {isAdminRequest, unauthorizedResponse} from "@/app/lib/adminApi";
import prisma from "@/app/lib/prisma";

export async function PUT(
    req: Request,
    {params}: {params: Promise<{id: string}>}
) {
    if (!await isAdminRequest()) return unauthorizedResponse();
    const workerId = Number((await params).id);
    const {name, isActive} = await req.json();

    if (!Number.isInteger(workerId) || workerId <= 0) {
        return NextResponse.json({error: "Некоректний ідентифікатор"}, {status: 400});
    }
    if (name !== undefined && (typeof name !== "string" || !name.trim())) {
        return NextResponse.json({error: "Ім'я обов'язкове"}, {status: 400});
    }
    if (isActive !== undefined && typeof isActive !== "boolean") {
        return NextResponse.json({error: "Некоректний статус"}, {status: 400});
    }

    try {
        const worker = await prisma.worker.update({
            where: {id: workerId},
            data: {
                ...(name !== undefined ? {name: name.trim()} : {}),
                ...(isActive !== undefined ? {isActive} : {}),
            },
            select: {id: true, name: true, isActive: true},
        });
        return NextResponse.json(worker);
    } catch (error: unknown) {
        console.error(error);
        return NextResponse.json({error: "Помилка сервера"}, {status: 500});
    }
}

export async function DELETE(
    _req: Request,
    {params}: {params: Promise<{id: string}>}
) {
    if (!await isAdminRequest()) return unauthorizedResponse();
    const workerId = Number((await params).id);

    if (!Number.isInteger(workerId) || workerId <= 0) {
        return NextResponse.json({error: "Некоректний ідентифікатор"}, {status: 400});
    }

    const ordersCount = await prisma.order.count({where: {workerId}});
    if (ordersCount > 0) {
        return NextResponse.json(
            {error: "Неможливо видалити: працівник має призначені замовлення. Деактивуйте його"},
            {status: 409}
        );
    }

    try {
        const worker = await prisma.worker.delete({
            where: {id: workerId},
            select: {id: true, name: true, isActive: true},
        });
        return NextResponse.json(worker);
    } catch (error: unknown) {
        console.error(error);
        return NextResponse.json({error: "Помилка сервера"}, {status: 500});
    }
}
