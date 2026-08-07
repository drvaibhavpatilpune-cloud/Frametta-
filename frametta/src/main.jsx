import React from "react";
import ReactDOM from "react-dom/client";
import Frametta from "./App.jsx";
import { initNativeShell } from "./native";
import { notifyOtaReady } from "./ota";
import "./index.css";

// Kick off native shell setup (status bar, splash hide). Safe no-op on web.
initNativeShell();

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <Frametta />
  </React.StrictMode>
);

// OtaKit rollback safety net.
// A freshly downloaded OTA bundle is considered "on trial" until this call
// fires. If the app crashes or fails to boot before this executes, OtaKit
// auto-restores the previous known-good bundle on next launch. We defer
// with requestIdleCallback + setTimeout so the app has already painted at
// least one frame — if we throw or hang before this, we WANT to be
// rolled back.
if (typeof window !== "undefined") {
  const fire = () => notifyOtaReady();
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(fire, { timeout: 3000 });
  } else {
    setTimeout(fire, 800);
  }
}
