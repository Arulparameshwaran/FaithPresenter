import { createContext, useContext } from "react";

export const BibleBrowserContext = createContext(null);

export function useBibleBrowser() {
  return useContext(BibleBrowserContext);
}
