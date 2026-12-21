const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("searchApi", {
  sendLyrics: (text) => ipcRenderer.send("search:importLyrics", text),
});

// Floating "Send lyrics" button injected into whatever search page is
// loaded. Reads the user's current text selection and forwards it to the
// control window, which opens the new-song form prefilled.
(function injectSendButton() {
  const BTN_ID = "fp-send-lyrics-btn";

  function ensureButton() {
    if (document.getElementById(BTN_ID)) return;
    if (!document.body) return;
    const btn = document.createElement("button");
    btn.id = BTN_ID;
    btn.type = "button";
    btn.textContent = "Send lyrics to FaithPresenter";
    Object.assign(btn.style, {
      position: "fixed",
      right: "16px",
      bottom: "16px",
      zIndex: "2147483647",
      padding: "8px 14px",
      borderRadius: "8px",
      border: "none",
      background: "#2563eb",
      color: "#fff",
      font: "600 13px/1.2 system-ui, sans-serif",
      cursor: "pointer",
      boxShadow: "0 2px 10px rgba(0,0,0,.4)",
    });
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      const text = (window.getSelection()?.toString() || "").trim().slice(0, 50000);
      if (!text) {
        btn.textContent = "Select lyrics first";
        setTimeout(() => {
          btn.textContent = "Send lyrics to FaithPresenter";
        }, 1600);
        return;
      }
      ipcRenderer.send("search:importLyrics", text);
      btn.textContent = "Sent ✓";
      setTimeout(() => {
        btn.textContent = "Send lyrics to FaithPresenter";
      }, 1600);
    });
    document.body.appendChild(btn);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", ensureButton);
  } else {
    ensureButton();
  }
  // SPA navigations / late body — retry a few times.
  window.addEventListener("load", ensureButton);
  setInterval(ensureButton, 3000);
})();
