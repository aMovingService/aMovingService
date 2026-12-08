// Existing quote alerts are server-owned and predate an explicit quote reference.
// The writer uses quote-${uid}-${quoteId}. The SES rollout also produced
// historical test quotes with a timestamped ID instead of an auto ID.
export function quotePathForAlert(alertId: string): string | null {
  const match = /^quote-([A-Za-z0-9_-]{1,128})-([A-Za-z0-9]{20}|ses-quote-qa-[0-9]{8}T[0-9]{6}Z-[a-f0-9]{8})$/.exec(alertId);
  if (!match || /^__.*__$/.test(match[1])) return null;
  return `customers/${match[1]}/quotes/${match[2]}`;
}
