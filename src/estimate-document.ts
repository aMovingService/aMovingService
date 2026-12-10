export const HOURLY_RATE_CENTS = 12_500;
export const DEPOSIT_CENTS = 25_000;
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export type EstimateDraft = {
  called: boolean; accessReviewed: boolean; inventoryReviewed: boolean; scopeReviewed: boolean;
  hours: number | null; scope: string; notes: string;
};
export type EstimateQuote = {
  fullName?: string; email?: string; phone?: string; origin?: string; destination?: string;
  moveDate?: string; moveSize?: string; preferredCallWindow?: string;
};

export function formatEstimate(hours: number | null) {
  if (hours === null || !Number.isInteger(hours * 4) || hours < 2 || hours > 100) return null;
  return {
    hours, total: dollars.format(hours * HOURLY_RATE_CENTS / 100),
    rate: dollars.format(HOURLY_RATE_CENTS / 100), deposit: dollars.format(DEPOSIT_CENTS / 100),
  };
}
