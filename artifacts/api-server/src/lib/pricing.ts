export const PLATFORM_FEE = 5.0;
export const FREE_DELIVERY_THRESHOLD = 199.0;
export const BASE_DELIVERY_FEE = 25.0;
export const SURGE_MULTIPLIER = 1.5;

export interface PricingResult {
  subTotal: number;
  deliveryFee: number;
  platformFee: number;
  surgeFee: number;
  discount: number;
  totalAmount: number;
}

export function calculatePricing(
  subTotal: number,
  discount = 0,
  isSurge = false,
): PricingResult {
  const deliveryFee =
    subTotal >= FREE_DELIVERY_THRESHOLD ? 0 : BASE_DELIVERY_FEE;
  const surgeFee = isSurge ? deliveryFee * (SURGE_MULTIPLIER - 1) : 0;
  const totalAmount = subTotal + deliveryFee + surgeFee + PLATFORM_FEE - discount;

  return {
    subTotal,
    deliveryFee,
    platformFee: PLATFORM_FEE,
    surgeFee,
    discount,
    totalAmount: Math.max(0, totalAmount),
  };
}
