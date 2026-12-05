/** Deep link to open a transaction on the Transactions page. */
export function transactionHref(id: string): string {
  return `/transactions/?id=${encodeURIComponent(id)}`;
}
