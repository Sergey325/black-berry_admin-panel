const API_URL = "https://api.novaposhta.ua/v2.0/json/";
const MAX_DESCRIPTION_LENGTH = 100;

interface NovaPoshtaAccount {
    apiKey: string | undefined;
    senderRef: string | undefined;
    contactSenderRef: string | undefined;
    senderPhone: string | undefined;
    senderCityRef: string | undefined;
    senderWarehouseRef: string | undefined;
}

function getCurrentAccount(): NovaPoshtaAccount {
    return {
        apiKey: process.env.NOVA_POSHTA_API_KEY,
        senderRef: process.env.NOVA_POSHTA_SENDER_REF,
        contactSenderRef: process.env.NOVA_POSHTA_CONTACT_SENDER_REF,
        senderPhone: process.env.NOVA_POSHTA_SENDER_PHONE,
        senderCityRef: process.env.NOVA_POSHTA_SENDER_CITY_REF,
        senderWarehouseRef: process.env.NOVA_POSHTA_SENDER_WAREHOUSE_REF,
    };
}

function getLegacyAccount(): NovaPoshtaAccount | null {
    const apiKey = process.env.NOVA_POSHTA_LEGACY_API_KEY;
    if (!apiKey) return null;

    return {
        apiKey,
        senderRef: process.env.NOVA_POSHTA_LEGACY_SENDER_REF,
        contactSenderRef: process.env.NOVA_POSHTA_LEGACY_CONTACT_SENDER_REF,
        senderPhone: process.env.NOVA_POSHTA_LEGACY_SENDER_PHONE,
        senderCityRef: process.env.NOVA_POSHTA_LEGACY_SENDER_CITY_REF,
        senderWarehouseRef: process.env.NOVA_POSHTA_LEGACY_SENDER_WAREHOUSE_REF,
    };
}

function getAccountsForExistingDocument(): NovaPoshtaAccount[] {
    const legacy = getLegacyAccount();
    return legacy ? [getCurrentAccount(), legacy] : [getCurrentAccount()];
}

export interface NovaPoshtaDocument {
    Number: string;
}

export interface NovaPoshtaStatusDocument {
    Number: string;
    RefEW?: string;
    Status: string;
    StatusCode: string | number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function isStatusDocument(value: unknown): value is NovaPoshtaStatusDocument {
    if (!isRecord(value)) return false;

    const hasStatusCode = typeof value.StatusCode === "string" || typeof value.StatusCode === "number";

    return typeof value.Number === "string" && typeof value.Status === "string" && hasStatusCode;
}

function formatApiErrors(errors: unknown) {
    if (!Array.isArray(errors)) return "Nova Poshta API request failed";

    const messages = errors.filter((error): error is string => typeof error === "string");
    return messages.length > 0 ? messages.join(", ") : "Nova Poshta API request failed";
}

export function chunk<T>(arr: T[], size: number): T[][] {
    if (!Number.isInteger(size) || size <= 0) {
        throw new RangeError("Chunk size must be a positive integer");
    }

    const chunks: T[][] = [];
    for (let index = 0; index < arr.length; index += size) {
        chunks.push(arr.slice(index, index + size));
    }

    return chunks;
}

export async function getStatusDocuments(
    documents: NovaPoshtaDocument[],
): Promise<NovaPoshtaStatusDocument[]> {
    const apiKey = process.env.NOVA_POSHTA_API_KEY;
    if (!apiKey) throw new Error("NOVA_POSHTA_API_KEY is not configured");

    const response = await fetch(API_URL, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
            apiKey,
            modelName: "TrackingDocument",
            calledMethod: "getStatusDocuments",
            methodProperties: {
                Documents: documents.map(({Number}) => ({
                    DocumentNumber: Number.trim(),
                })),
            },
        }),
        signal: AbortSignal.timeout(8_000),
    });

    if (!response.ok) {
        throw new Error(`Nova Poshta API returned HTTP ${response.status}`);
    }

    const result: unknown = await response.json();
    if (!isRecord(result)) throw new Error("Nova Poshta API returned an invalid response");
    if (result.success === false) throw new Error(formatApiErrors(result.errors));
    if (result.success !== true || !Array.isArray(result.data) || !result.data.every(isStatusDocument)) {
        throw new Error("Nova Poshta API returned an invalid response");
    }

    return result.data;
}

async function fetchTtnMarkingPdf(apiKey: string, ttnNumber: string): Promise<ArrayBuffer> {
    const response = await fetch(
        `https://my.novaposhta.ua/orders/printMarking100x100/orders[]/${ttnNumber}/type/pdf/apiKey/${apiKey}`,
        {signal: AbortSignal.timeout(15_000)},
    );

    if (!response.ok) throw new Error(`Nova Poshta API returned HTTP ${response.status}`);
    if (!response.headers.get("content-type")?.includes("pdf")) {
        throw new Error("Нова пошта не повернула наклейку");
    }

    return response.arrayBuffer();
}

export async function getTtnMarkingPdf(ttnNumber: string): Promise<ArrayBuffer> {
    if (!process.env.NOVA_POSHTA_API_KEY) throw new Error("NOVA_POSHTA_API_KEY is not configured");
    if (!/^\d{14}$/.test(ttnNumber)) throw new Error("Некоректний номер ТТН");

    let firstError: unknown;
    for (const {apiKey} of getAccountsForExistingDocument()) {
        if (!apiKey) continue;
        try {
            return await fetchTtnMarkingPdf(apiKey, ttnNumber);
        } catch (error: unknown) {
            firstError ??= error;
        }
    }

    throw firstError ?? new Error("Нова пошта не повернула наклейку");
}

async function getOrCreateRecipient(apiKey: string, {
    firstName,
    lastName,
    phone,
    cityRef,
}: {
    firstName: string;
    lastName: string;
    phone: string;
    cityRef: string;
}) {
    const res = await fetch(API_URL, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
            apiKey,
            modelName: "Counterparty",
            calledMethod: "save",
            methodProperties: {
                FirstName: firstName,
                LastName: lastName,
                Phone: phone,
                CityRef: cityRef,
                CounterpartyType: "PrivatePerson",
                CounterpartyProperty: "Recipient",
            },
        }),
        signal: AbortSignal.timeout(8_000),
    });

    if (!res.ok) throw new Error(`Nova Poshta API returned HTTP ${res.status}`);
    const data: unknown = await res.json();

    if (!isRecord(data) || data.success !== true) {
        throw new Error(isRecord(data) ? formatApiErrors(data.errors) : "Не вдалося створити отримувача");
    }
    const recipient: unknown = Array.isArray(data.data) ? data.data[0] : undefined;
    const contact: unknown = isRecord(recipient) && isRecord(recipient.ContactPerson) &&
        Array.isArray(recipient.ContactPerson.data) ? recipient.ContactPerson.data[0] : undefined;
    if (!isRecord(recipient) || typeof recipient.Ref !== "string" || !isRecord(contact) || typeof contact.Ref !== "string") {
        throw new Error("Нова пошта не повернула дані отримувача");
    }

    return {
        recipientRef: recipient.Ref,
        contactRecipientRef: contact.Ref,
    };
}

type Shipment = {
    recipientFirstName: string;
    recipientLastName: string;
    recipientPhone: string;
    recipientCityRef: string;
    recipientWarehouseRef: string;
    cost: number;
    codAmount: number;
    serviceType: string;
    description: string;
};

export async function saveTTN(shipment: Shipment, document?: {ttnNumber: string; ttnRef: string | null; hadCod: boolean}) {
    if (!document) return saveTtnWithAccount(getCurrentAccount(), shipment);

    const ref = document.ttnRef || (await getStatusDocuments([{Number: document.ttnNumber}]))
        .find(({Number}) => Number === document.ttnNumber)?.RefEW;
    if (typeof ref !== "string" || !ref) throw new Error("Нова пошта не повернула ідентифікатор ТТН");

    let firstError: unknown;
    for (const account of getAccountsForExistingDocument()) {
        try {
            return await saveTtnWithAccount(account, shipment, {ttnRef: ref, hadCod: document.hadCod});
        } catch (error: unknown) {
            firstError ??= error;
        }
    }

    throw firstError;
}

async function saveTtnWithAccount(account: NovaPoshtaAccount, {
    recipientFirstName,
    recipientLastName,
    recipientPhone,
    recipientCityRef,
    recipientWarehouseRef,
    cost,
    codAmount,
    serviceType,
    description,
}: Shipment, existing?: {ttnRef: string; hadCod: boolean}) {
    const {apiKey, senderWarehouseRef} = account;
    const ttnRef = existing?.ttnRef;

    if (!apiKey) throw new Error("NOVA_POSHTA_API_KEY is not configured");
    if (!recipientFirstName || !recipientLastName || !recipientPhone || !recipientCityRef || !recipientWarehouseRef) {
        throw new Error("Заповніть дані отримувача, місто та відділення");
    }
    if (!senderWarehouseRef) {
        throw new Error("NOVA_POSHTA_SENDER_WAREHOUSE_REF is not configured");
    }

    const { recipientRef, contactRecipientRef } = await getOrCreateRecipient(apiKey, {
        firstName: recipientFirstName,
        lastName: recipientLastName,
        phone: recipientPhone,
        cityRef: recipientCityRef,
    });

    const fullDescription = Array.from(`Одяг: ${description}`);
    const shipmentDescription = fullDescription.length <= MAX_DESCRIPTION_LENGTH
        ? fullDescription.join("")
        : `${fullDescription.slice(0, MAX_DESCRIPTION_LENGTH - 3).join("").trimEnd().replace(/,$/, "")}...`;

    const payload = {
        apiKey,
        modelName: "InternetDocument",
        calledMethod: ttnRef ? "update" : "save",
        methodProperties: {
            ...(ttnRef ? {Ref: ttnRef} : {}),
            CitySender: account.senderCityRef,
            Sender: account.senderRef,
            SenderAddress: senderWarehouseRef,
            ContactSender: account.contactSenderRef,
            SendersPhone: account.senderPhone,

            CityRecipient: recipientCityRef,
            Recipient: recipientRef,
            RecipientAddress: recipientWarehouseRef,
            ContactRecipient: contactRecipientRef,
            RecipientsPhone: recipientPhone,

            PayerType: "Recipient",
            PaymentMethod: "Cash",
            CargoType: "Parcel",
            Weight: 2,
            ServiceType: serviceType,
            SeatsAmount: "1",
            OptionsSeat: [
                {
                    weight: 2,
                    volumetricWidth: 20,
                    volumetricLength: 20,
                    volumetricHeight: 10,
                    volumetricVolume: 0.002
                }
            ],
            Description: shipmentDescription,
            Cost: cost,
            AfterpaymentOnGoodsCost: codAmount > 0 || existing?.hadCod ? String(codAmount) : undefined,
        },
    };
    const res = await fetch(API_URL, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) throw new Error(`Nova Poshta API returned HTTP ${res.status}`);
    const data: unknown = await res.json();
    if (!isRecord(data) || data.success !== true) {
        throw new Error(isRecord(data) ? formatApiErrors(data.errors) : "Некоректна відповідь Нової пошти");
    }
    const saved: unknown = Array.isArray(data.data) ? data.data[0] : undefined;
    if (!isRecord(saved) || typeof saved.IntDocNumber !== "string" || typeof saved.Ref !== "string" ||
        !/^\d{14}$/.test(saved.IntDocNumber) || !saved.Ref) {
        throw new Error("Нова пошта не повернула номер або ідентифікатор ТТН");
    }

    return {
        ttnNumber: saved.IntDocNumber,
        ttnRef: saved.Ref,
    };
}
