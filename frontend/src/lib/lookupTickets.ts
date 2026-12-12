/**
 * Ordering guard for lookups.
 *
 * The panel can start a second lookup while the first one is still in flight:
 * pressing Enter twice, or clicking a term in the result while the search that
 * produced it is still pending. Those requests are independent, so the network
 * decides which answer arrives last, and without a guard the older one can
 * overwrite the word the user is now looking at.
 *
 * Every lookup takes a ticket; only the newest ticket may publish. The rule is
 * a small pure object so it can be exercised without a React renderer.
 */
export interface LookupTickets {
  /** Grants the next ticket and returns it. */
  take: () => number;
  /** True when `ticket` is still the newest one issued. */
  isCurrent: (ticket: number) => boolean;
}

export function createLookupTickets(): LookupTickets {
  let latest = 0;
  return {
    take: () => {
      latest += 1;
      return latest;
    },
    isCurrent: (ticket) => ticket === latest,
  };
}
