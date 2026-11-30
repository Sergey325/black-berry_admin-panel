import OrdersClient from "@/app/(dashboard)/orders/OrdersClient";
import {getOrderById, getOrders, IOrdersParams} from "@/app/actions/getOrders";
import {getOrderProducts} from "@/app/actions/getProducts";

export const dynamic = 'force-dynamic'

type Props = {
    searchParams: Promise<IOrdersParams>;
};

const Orders = async ({searchParams}: Props) => {
    const params = await searchParams;
    const isFormOpen = params.tab === "AddOrder";
    const orderId = Number(params.orderId);
    const hasOrderId = Number.isInteger(orderId) && orderId > 0;
    const [ordersPage, order] = await Promise.all([
        isFormOpen ? Promise.resolve(null) : getOrders(params),
        isFormOpen && hasOrderId ? getOrderById(orderId) : null,
    ]);

    const productIds = order?.items.flatMap(item => item.productId === null || item.isCustom ? [] : [item.productId]) ?? [];
    const products = isFormOpen ? await getOrderProducts([...new Set(productIds)]) : [];

    return (
        <OrdersClient ordersPage={ordersPage} ordersParams={params} ordersVersion={crypto.randomUUID()} order={order} products={products} codPrepaymentPercent={Number(process.env.COD_PREPAYMENT_PERCENT)}/>
    );
};

export default Orders;
