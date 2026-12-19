import {NextRequest, NextResponse} from "next/server";
import {OrderStatus} from "@prisma/client";
import prisma from "@/app/lib/prisma";
import {isAdminRequest, unauthorizedResponse} from "@/app/lib/adminApi";
import {getTtnMarkingPdf} from "@/app/lib/novaposhta";

interface Params {
    orderId: string;
}

export async function GET(request: NextRequest, {params}: {params: Promise<Params>}) {
    if (!await isAdminRequest(request)) return unauthorizedResponse();

    const id = Number((await params).orderId);
    if (!Number.isInteger(id) || id <= 0) {
        return NextResponse.json({error: "Некоректний ідентифікатор"}, {status: 400});
    }

    try {
        const order = await prisma.order.findUnique({
            where: {id},
            select: {ttnNumber: true},
        });
        if (!order?.ttnNumber) return NextResponse.json({error: "ТТН не знайдено"}, {status: 404});

        const pdf = await getTtnMarkingPdf(order.ttnNumber);

        await prisma.order.updateMany({
            where: {id, status: {in: [OrderStatus.PAID, OrderStatus.MANUFACTURING]}},
            data: {status: OrderStatus.PACKED, packedAt: new Date()},
        });

        return new NextResponse(pdf, {
            headers: {
                "Content-Type": "application/pdf",
                "Content-Disposition": `inline; filename="ttn-${order.ttnNumber}.pdf"`,
                "Cache-Control": "private, no-store",
            },
        });
    } catch (error) {
        console.error("Failed to get TTN marking", error);
        return NextResponse.json({error: "Не вдалося отримати наклейку ТТН"}, {status: 502});
    }
}
