import "server-only";

export async function sendTelegramMessage(chatId: string, text: string, button?: {text: string; url: string}): Promise<void> {
    const token = process.env.TELEGRAM_BOT_TOKEN;

    if (!token) {
        throw new Error("TELEGRAM_BOT_TOKEN is not configured");
    }

    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
            chat_id: chatId,
            text,
            parse_mode: "HTML",
            ...(button ? {reply_markup: {inline_keyboard: [[button]]}} : {}),
        }),
    });

    if (!response.ok) {
        throw new Error(`Telegram sendMessage returned status ${response.status}`);
    }
}
