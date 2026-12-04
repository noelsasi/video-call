const trimSlash = (s: string) => s.replace(/\/+$/, "");

export const config = {
  wsUrl: trimSlash(import.meta.env.VITE_WS_URL ?? ""),
  apiUrl: trimSlash(import.meta.env.VITE_API_URL ?? ""),
};
