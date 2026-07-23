import { createContext, useContext, type ReactNode } from "react";

const NavCountsContext = createContext<Record<string, number>>({});

export function NavCountsProvider({
  counts,
  children,
}: {
  counts: Record<string, number>;
  children: ReactNode;
}) {
  return <NavCountsContext.Provider value={counts}>{children}</NavCountsContext.Provider>;
}

export function useNavCounts() {
  return useContext(NavCountsContext);
}
