// What the form of a drying offers for the ticked spools: a pure calculation, so it runs in the browser as they are ticked.

/** The drying values the profile of a spool states; null: it states none. */
export interface DryingNeeds {
  tempC: number | null;
  hours: number | null;
}

export interface DrySuggestion {
  /** the lowest temperature among the spools, never above what the dryer reaches: the warmest that harms none of them */
  tempC: number | null;
  /** the longest time among the spools */
  hours: number | null;
  /** the spools ask for more than the dryer reaches */
  capped: boolean;
  /** the spools whose profile states no temperature */
  noTemp: number;
  /** the spools ask for different temperatures */
  mixed: boolean;
}

export function suggestDrying(spools: readonly DryingNeeds[], maxC: number | null): DrySuggestion {
  const temps = spools.flatMap((s) => (s.tempC === null ? [] : [s.tempC]));
  const hours = spools.flatMap((s) => (s.hours === null ? [] : [s.hours]));
  const lowest = temps.length ? Math.min(...temps) : null;
  const capped = lowest !== null && maxC !== null && lowest > maxC;
  return {
    tempC: capped ? maxC : lowest,
    hours: hours.length ? Math.max(...hours) : null,
    capped,
    noTemp: spools.length - temps.length,
    mixed: new Set(temps).size > 1,
  };
}
