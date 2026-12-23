import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ThemeProvider, ToastProvider, AuthProvider } from "./context/AppContext";
import { CommandPaletteProvider } from "./components/CommandPalette";
import { MotionRoot } from "./components/Motion";
import App from "./App";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/ui.css";
import "./styles/bench.css";
import "./styles/app.css";
import "./styles/landing.css";
import "./styles/workspace.css";
import "./styles/workbench.css";
import "./styles/diagram.css";
import "./styles/making.css";
import "./styles/documents.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <MotionRoot>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <CommandPaletteProvider>
              <App />
            </CommandPaletteProvider>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </MotionRoot>
    </BrowserRouter>
  </StrictMode>
);
