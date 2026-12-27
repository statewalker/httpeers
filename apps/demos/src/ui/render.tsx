import "./styles.css";
import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";

/** Mount a page, in the visitor's own light or dark theme. */
export function renderPage(page: ReactNode): void {
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const apply = (): void => {
    document.documentElement.classList.toggle("dark", dark.matches);
  };
  apply();
  dark.addEventListener("change", apply);
  const root = document.querySelector("#root");
  if (root == null) throw new Error("no #root in the markup");
  createRoot(root).render(<StrictMode>{page}</StrictMode>);
}
