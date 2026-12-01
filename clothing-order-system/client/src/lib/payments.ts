export type PaymentMethod = "cash" | "telebirr" | "cbe_birr" | "bank" | "other";

export const PAYMENT_METHODS: Array<{ value: PaymentMethod; label: string }> = [
  { value: "cash", label: "Cash" },
  { value: "telebirr", label: "Telebirr" },
  { value: "cbe_birr", label: "CBE Birr" },
  { value: "bank", label: "Bank transfer" },
  { value: "other", label: "Other" }
];

export function methodLabel(m?: string) {
  return PAYMENT_METHODS.find((x) => x.value === m)?.label || "Other";
}

export type Payment = {
  _id: string;
  amount: number;
  method: PaymentMethod;
  paidAt: string;
  note: string;
  recordedBy: string | null;
};

export type MoneyState = {
  orderId: string;
  totalAgreedPrice: number;
  paid: number;
  balance: number;
  payments: Payment[];
};
