import { v4 as uuidv4 } from "uuid";
import { logger } from "./logger";

export type PaymentMethod = "UPI" | "CARD" | "WALLET" | "COD";

export interface PaymentResult {
  success: boolean;
  transactionId: string;
  gatewayResponse: string;
  failureReason?: string;
}

const SUCCESS_RATE: Record<PaymentMethod, number> = {
  UPI: 0.92,
  CARD: 0.88,
  WALLET: 0.99,
  COD: 1.0,
};

export async function processPayment(
  method: PaymentMethod,
  amount: number,
  orderId: number,
): Promise<PaymentResult> {
  await new Promise((res) => setTimeout(res, 200));

  const txnId = `TXN-${uuidv4().split("-")[0].toUpperCase()}`;

  if (method === "COD") {
    logger.info({ orderId, method, amount, txnId }, "COD payment recorded");
    return {
      success: true,
      transactionId: txnId,
      gatewayResponse: JSON.stringify({ status: "COD_RECORDED", txnId }),
    };
  }

  const rand = Math.random();
  const threshold = SUCCESS_RATE[method] ?? 0.9;

  if (rand < threshold) {
    logger.info({ orderId, method, amount, txnId }, "Payment successful");
    return {
      success: true,
      transactionId: txnId,
      gatewayResponse: JSON.stringify({ status: "SUCCESS", txnId, method }),
    };
  } else {
    const reasons = [
      "Insufficient funds",
      "Bank declined",
      "Network timeout",
      "Invalid card details",
    ];
    const failureReason = reasons[Math.floor(Math.random() * reasons.length)];
    logger.warn({ orderId, method, amount, failureReason }, "Payment failed");
    return {
      success: false,
      transactionId: txnId,
      gatewayResponse: JSON.stringify({ status: "FAILED", reason: failureReason }),
      failureReason,
    };
  }
}

export async function processRefund(
  originalTxnId: string,
  amount: number,
  orderId: number,
): Promise<PaymentResult> {
  await new Promise((res) => setTimeout(res, 150));
  const refundId = `REF-${uuidv4().split("-")[0].toUpperCase()}`;
  logger.info({ orderId, originalTxnId, amount, refundId }, "Refund processed");
  return {
    success: true,
    transactionId: refundId,
    gatewayResponse: JSON.stringify({ status: "REFUNDED", refundId }),
  };
}
