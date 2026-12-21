import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { startInput } from "./input/input";
import "./styles.css";

startInput();

// Block the browser context menu and default file-drop navigation in the launcher.
window.addEventListener("contextmenu", (e) => {
  if (!(e.target as HTMLElement).closest("input, textarea")) e.preventDefault();
});
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
