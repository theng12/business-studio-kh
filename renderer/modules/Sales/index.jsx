import { PosSale } from './PosSale.jsx';
import { SalesDocsPage } from './SalesDocsPage.jsx';
import { SalesPromotions, SalesPriceRules } from './PricingPromoPage.jsx';

export { PosSale, SalesPromotions, SalesPriceRules };
export function SalesInvoices() { return <SalesDocsPage docType="invoice" />; }
export function SalesQuotations() { return <SalesDocsPage docType="quotation" />; }
export function SalesOrders() { return <SalesDocsPage docType="order" />; }
export function SalesReturns() { return <SalesDocsPage docType="return" />; }
export function SalesDeliveries() { return <SalesDocsPage docType="delivery" />; }
