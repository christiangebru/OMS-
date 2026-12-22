import { startPhoneShell } from "@/lib/phoneShell";
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { registerSW } from "virtual:pwa-register";
import App from "./App";
import { askConfirm, ConfirmHost } from "./components/ui/Confirm";
import "./index.css";
import { AuthProvider } from "./context/AuthContext";
import { ToastProvider } from "./context/ToastContext";
import { prefetchApiHealth } from "./lib/healthPrefetch.js";

prefetchApiHealth({ apiBase: import.meta.env.VITE_API_URL });

registerSW({
  immediate: true,
  onNeedRefresh() {
    void askConfirm({ title: "A new version is ready", action: "Reload", keep: "Later" }).then((yes) => yes && window.location.reload());
  }
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <App />
          <ConfirmHost />
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);

startPhoneShell();
