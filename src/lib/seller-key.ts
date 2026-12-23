/**
 * The key that ties the spellings of one seller together: trimmed and lower-cased with the Hungarian rules. The server
 * (the purchase suggestions) and the purchase form both call it, so they always agree on which seller is which.
 */
export function sellerKey(seller: string): string {
  return seller.trim().toLocaleLowerCase("hu");
}
