import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import { PortalProvider } from "./lib/portal";
import "./styles.css";
import { PwaControls } from "./components/PwaControls";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PwaControls />
    <BrowserRouter>
      <PortalProvider>
        <App />
      </PortalProvider>
    </BrowserRouter>
  </StrictMode>,
);
