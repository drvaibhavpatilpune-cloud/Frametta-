import React from "react";
import ReactDOM from "react-dom/client";
import Frametta from "./App.jsx";
import { initNativeShell } from "./native";
import "./index.css";

// Kick off native shell setup (status bar, splash hide). Safe no-op on web.
initNativeShell();

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <Frametta />
  </React.StrictMode>
);
