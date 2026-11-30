export type DeliveryType = "NariNow 2H" | "Tiêu chuẩn";

export const NARINOW_FREE_SHIPPING_THRESHOLD = 90000;
export const STANDARD_FREE_SHIPPING_THRESHOLD = 249000;
export const DEFAULT_SHIPPING_FEE = 25000;

export function calculateShippingFee(subtotal: number, deliveryType: DeliveryType): number {
  if (!Number.isFinite(subtotal) || subtotal <= 0) {
    return 0;
  }
  if (deliveryType === "NariNow 2H") {
    return subtotal >= NARINOW_FREE_SHIPPING_THRESHOLD ? 0 : DEFAULT_SHIPPING_FEE;
  }
  return subtotal >= STANDARD_FREE_SHIPPING_THRESHOLD ? 0 : DEFAULT_SHIPPING_FEE;
}

export function isEligibleForFreeShipping(subtotal: number, deliveryType: DeliveryType): boolean {
  if (!Number.isFinite(subtotal) || subtotal <= 0) {
    return false;
  }
  return calculateShippingFee(subtotal, deliveryType) === 0;
}
