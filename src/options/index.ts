import { parseConfig } from "../core/config.js";
import { setupDiagnostics } from "./diagnostics.js";
import { getById } from "./dom.js";

const textarea = getById("config", HTMLTextAreaElement);
const saveButton = getById("save", HTMLButtonElement);
const status = getById("status", HTMLSpanElement);

function showStatus(message: string, type: "success" | "error"): void {
  status.textContent = message;
  status.className = type;
}

async function load(): Promise<void> {
  try {
    const stored = await browser.storage.local.get("userConfig");
    if (stored.userConfig) {
      textarea.value = JSON.stringify(stored.userConfig, null, 2);
    } else {
      textarea.value = "{}";
    }
  } catch {
    textarea.value = "{}";
  }
}

saveButton.addEventListener("click", async () => {
  try {
    const { config, issues } = parseConfig(JSON.parse(textarea.value));
    if (issues.length > 0) {
      showStatus(issues.join("; "), "error");
      return;
    }
    await browser.storage.local.set({ userConfig: config });
    textarea.value = JSON.stringify(config, null, 2);
    showStatus("Saved. Reload pages to apply.", "success");
  } catch (e) {
    showStatus(e instanceof Error ? e.message : "Invalid JSON", "error");
  }
});

load();
setupDiagnostics();
