"use client";

// The money scope of the request, for the client components (cett/filament-catalog-local#58, slice 1a). The root layout resolves it on
// the server and passes it down as a prop; a client component reads it with useMoneyScope(). No browser-side cache of the value.

import { createContext, useContext, type ReactNode } from "react";
import { ROW_CURRENCY_SCOPE, type MoneyScope } from "@/lib/format";

const MoneyScopeContext = createContext<MoneyScope>(ROW_CURRENCY_SCOPE);

export function MoneyScopeProvider({ scope, children }: { scope: MoneyScope; children: ReactNode }) {
  return <MoneyScopeContext.Provider value={scope}>{children}</MoneyScopeContext.Provider>;
}

export const useMoneyScope = (): MoneyScope => useContext(MoneyScopeContext);
