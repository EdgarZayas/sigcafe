import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import Remote from "./Remote";
import { CafeEasterEgg } from "./CafeEasterEgg";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <>
      {location.pathname === "/remote.html" ? <Remote /> : <App />}
      <CafeEasterEgg />
    </>
  </React.StrictMode>,
);
