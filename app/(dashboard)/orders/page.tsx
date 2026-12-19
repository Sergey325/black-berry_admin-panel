import OrdersClient from "@/app/(dashboard)/orders/OrdersClient";
import {getOrderById, getOrders, IOrdersParams} from "@/app/actions/getOrders";
import {getOrderProducts} from "@/app/actions/getProducts";
import {getWorkers} from "@/app/actions/getWorkers";

export const dynamic = 'force-dynamic'

type Props = {
    searchParams: Promise<IOrdersParams>;
};

const Orders = async ({searchParams}: Props) => {
    const params = await searchParams;
    const isFormOpen = params.tab === "AddOrder";
    const orderId = Number(params.orderId);
    const hasOrderId = Number.isInteger(orderId) && orderId > 0;
    const [ordersPage, order, workers] = await Promise.all([
        isFormOpen ? Promise.resolve(null) : getOrders(params),
        isFormOpen && hasOrderId ? getOrderById(orderId) : null,
        isFormOpen ? Promise.resolve([]) : getWorkers(),
    ]);

    const productIds = order?.items.flatMap(item => item.productId === null || item.isCustom ? [] : [item.productId]) ?? [];
    const products = isFormOpen ? await getOrderProducts([...new Set(productIds)]) : [];

    return (
        <OrdersClient ordersPage={ordersPage} ordersParams={params} ordersVersion={crypto.randomUUID()} workers={workers} order={order} products={products} codPrepaymentPercent={Number(process.env.COD_PREPAYMENT_PERCENT)}/>
    );
};

export default Orders;
