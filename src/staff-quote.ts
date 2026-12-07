// Existing quote alerts are server-owned and predate an explicit quote reference.
// The writer uses quote-${uid}-${quoteId}; Firestore auto IDs are 20 alphanumerics.
export function quotePathForAlert(alertId: string): string | null {
  const match = /^quote-([^/]{1,128})-([A-Za-z0-9]{20})$/.exec(alertId);
  if (!match || match[1] === "." || match[1] === "..") return null;
  return `customers/${match[1]}/quotes/${match[2]}`;
}
