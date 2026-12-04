export function getOrderSearchId(value: string) {
    if (!/^\d+$/.test(value)) return undefined;
    const id = Number(value);
    return id > 0 && id <= 2147483647 ? id : undefined;
}

export function getOrderSearchPhones(digits: string) {
    if (!digits) return [];
    const normalized = /^0\d{9}$/.test(digits) ? `38${digits}`
        : /^\d{9}$/.test(digits) ? `380${digits}`
            : digits;
    return [...new Set([digits, normalized])];
}
