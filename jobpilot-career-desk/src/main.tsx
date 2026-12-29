import { createRoot } from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";
import { getRouter } from "./router";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing workspace root");
const router = getRouter();
if (location.protocol === "http:" && ["localhost", "127.0.0.1"].includes(location.hostname)) {
  createRoot(root).render(<RouterProvider router={router} />);
} else {
  root.textContent = "Open JobPilot from the local server on 127.0.0.1.";
}
