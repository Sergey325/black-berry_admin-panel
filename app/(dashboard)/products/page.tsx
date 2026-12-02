import {getProductById, getProductList, IProductsParams} from "@/app/actions/getProducts";
import ProductsClient from "@/app/(dashboard)/products/ProductsClient";
import {getProductFormReferences} from "@/app/actions/getProductFormReferences";
import {getCatalogColorAvailability} from "@/app/actions/catalogColorAvailability";

type Props = {
    searchParams: Promise<IProductsParams>;
};

const Products = async ({searchParams}: Props) => {
    const params = await searchParams;
    const isFormOpen = params.tab === "AddProduct";
    const productId = Number(params.productId);
    const hasProductId = Number.isInteger(productId) && productId > 0;

    const [products, product, references, catalogColorAvailability] = await Promise.all([
        getProductList(isFormOpen ? undefined : params),
        isFormOpen && hasProductId ? getProductById(productId) : null,
        isFormOpen ? getProductFormReferences() : null,
        isFormOpen ? [] : getCatalogColorAvailability(),
    ]);

    return (
        <ProductsClient
            products={products}
            catalogColorAvailability={catalogColorAvailability}
            product={product}
            references={references}
        />
    );
};

export default Products;
