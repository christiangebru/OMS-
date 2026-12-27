import type { IconName } from "@/components/Layout/NavIcon";

export type PaymentMethod = "cash" | "telebirr" | "cbe_birr" | "bank" | "other";

export const PAYMENT_METHODS: Array<{ value: PaymentMethod; label: string; icon: IconName }> = [
  { value: "cash", label: "Cash", icon: "payroll" },
  { value: "telebirr", label: "Telebirr", icon: "phone" },
  { value: "cbe_birr", label: "CBE Birr", icon: "phone" },
  { value: "bank", label: "Bank transfer", icon: "bank" },
  { value: "other", label: "Other", icon: "owed" }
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
  orderedAt?: string;
  totalAgreedPrice: number;
  paid: number;
  balance: number;
  payments: Payment[];
};
