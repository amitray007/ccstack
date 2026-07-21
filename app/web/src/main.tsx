import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "./App";
import { ScopeProvider } from "./contexts/ScopeContext";
import "./theme.css";

const el = document.getElementById("root");
if (!el) throw new Error("root element missing");

const queryClient = new QueryClient();

createRoot(el).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ScopeProvider>
        <App />
      </ScopeProvider>
    </QueryClientProvider>
  </StrictMode>,
);
