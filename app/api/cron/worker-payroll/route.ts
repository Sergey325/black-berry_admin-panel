import {NextResponse} from "next/server";
import prisma from "@/app/lib/prisma";
import {sendTelegramMessage} from "@/app/lib/telegram";
import {createWeeklyWorkerPayroll, formatWorkerPayrollMessage} from "@/app/lib/workerPayroll";

async function notifyOwners(message: string) {
    const adminUrl = process.env.ADMIN_URL;
    const owners = await prisma.telegramUser.findMany({where: {role: "OWNER"}, select: {chatId: true}});
    const results = await Promise.allSettled(owners.map(({chatId}) => sendTelegramMessage(
        chatId,
        message,
        adminUrl ? {text: "📊 Відкрити статистику", url: `${adminUrl}/statistic`} : undefined,
    )));

    for (const result of results) {
        if (result.status === "rejected") console.error("[Worker payroll cron] Telegram notification failed", result.reason);
    }
}

export async function GET(request: Request) {
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
        return NextResponse.json({error: "Unauthorized"}, {status: 401});
    }

    try {
        const result = await createWeeklyWorkerPayroll();
        console.log("[Worker payroll cron] Completed", result);

        if (result.created > 0) {
            try {
                await notifyOwners(formatWorkerPayrollMessage(result));
            } catch (error: unknown) {
                console.error("[Worker payroll cron] Telegram notification failed", error);
            }
        }

        return NextResponse.json(result);
    } catch (error: unknown) {
        console.error("[Worker payroll cron] Failed", error);
        return NextResponse.json({error: "Failed to create worker payroll"}, {status: 500});
    }
}
