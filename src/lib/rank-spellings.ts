/**
 * One suggestion per folded value, from the rows of a `GROUP BY` over the stored spellings: spellings that differ only in case
 * or at the ends are one value, shown in the spelling that occurs most often (a tie goes to the code-point first one, so the
 * choice does not depend on the locale). Most used first (the total of all spellings of the value), then alphabetically in
 * Hungarian; at most `limit`. Empty and whitespace-only values are left out.
 */
export function rankSpellings(rows: { value: string | null; n: number }[], limit: number): string[] {
  // spellings of one value: the same text with other case or spaces at the ends
  const groups = new Map<string, { total: number; spellings: Map<string, number> }>();
  for (const row of rows) {
    const spelling = String(row.value ?? "").trim();
    if (spelling === "") continue;
    const folded = spelling.toLocaleLowerCase("hu");
    const group = groups.get(folded) ?? { total: 0, spellings: new Map<string, number>() };
    group.total += row.n;
    group.spellings.set(spelling, (group.spellings.get(spelling) ?? 0) + row.n);
    groups.set(folded, group);
  }

  const ranked = [...groups.values()].map((g) => {
    // the most used spelling; a tie goes to the code-point first one
    const [best] = [...g.spellings.entries()].sort(([a, na], [b, nb]) => nb - na || (a < b ? -1 : a > b ? 1 : 0));
    return { value: best[0], total: g.total };
  });
  ranked.sort((a, b) => b.total - a.total || a.value.localeCompare(b.value, "hu"));
  return ranked.slice(0, limit).map((r) => r.value);
}
