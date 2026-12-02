export const range = (r: [number, number], unit: string) =>
  r[1] === 0 ? "—" : r[0] === r[1] ? `${r[0]} ${unit}` : `${r[0]}–${r[1]} ${unit}`;
