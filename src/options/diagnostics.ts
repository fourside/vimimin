import {
  BG_LOG_PREFIX,
  buildExport,
  CONTENT_LOG_PREFIX,
  INCIDENT_PREFIX,
  listIncidents,
  parseSettings,
  SETTINGS_KEY,
} from "../core/diag/retention.js";
import { isObject } from "../shared/guards.js";
import { sendToBackground } from "../shared/messages.js";
import { getById } from "./dom.js";

declare const __BUILD_ID__: string;

const enabledBox = getById("diag-enabled", HTMLInputElement);
const minutesInput = getById("diag-minutes", HTMLInputElement);
const statusEl = getById("diag-status", HTMLSpanElement);
const listEl = getById("diag-list", HTMLUListElement);

function showStatus(message: string, type: "success" | "error"): void {
  statusEl.textContent = message;
  statusEl.className = type;
}

async function removeByPrefix(prefixes: readonly string[]): Promise<void> {
  const keys = Object.keys(await browser.storage.local.get(null)).filter((k) =>
    prefixes.some((p) => k.startsWith(p)),
  );
  await browser.storage.local.remove(keys);
}

async function render(): Promise<void> {
  const incidents = listIncidents(await browser.storage.local.get(null));
  listEl.replaceChildren(
    ...incidents.map((inc) => {
      const li = document.createElement("li");
      li.textContent = `${new Date(inc.createdAt).toLocaleString()} — ${inc.trigger}, page: ${inc.snapshot.status}`;
      return li;
    }),
  );
  if (incidents.length === 0) {
    listEl.textContent = "No records.";
  }
}

async function exportAll(): Promise<void> {
  const incidents = listIncidents(await browser.storage.local.get(null));
  if (incidents.length === 0) {
    showStatus("No records to export.", "error");
    return;
  }
  const now = Date.now();
  const data = buildExport(
    incidents,
    { version: browser.runtime.getManifest().version, buildId: __BUILD_ID__ },
    now,
  );
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `vimimin-diagnostics-${new Date(now).toISOString().replace(/[:.]/g, "-")}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function setupDiagnostics(): Promise<void> {
  const stored = await browser.storage.local.get(SETTINGS_KEY);
  enabledBox.checked = parseSettings(stored[SETTINGS_KEY]).enabled;

  enabledBox.addEventListener("change", async () => {
    const enabled = enabledBox.checked;
    await browser.storage.local.set({ [SETTINGS_KEY]: { enabled } });
    if (!enabled) {
      await removeByPrefix([CONTENT_LOG_PREFIX, BG_LOG_PREFIX]);
    }
    showStatus(
      enabled ? "Diagnostics enabled." : "Diagnostics disabled; logs cleared.",
      "success",
    );
  });

  getById("diag-retro", HTMLButtonElement).addEventListener(
    "click",
    async () => {
      const res = await sendToBackground({
        type: "diag-record",
        minutes: Number(minutesInput.value),
      });
      const status = isObject(res) ? res.status : undefined;
      if (status === "ok") {
        showStatus("Record created.", "success");
      } else {
        showStatus(`Could not create a record (${String(status)}).`, "error");
      }
    },
  );

  getById("diag-export-all", HTMLButtonElement).addEventListener(
    "click",
    () => void exportAll(),
  );

  getById("diag-delete-all", HTMLButtonElement).addEventListener(
    "click",
    async () => {
      if (!confirm("Delete all diagnostic records and logs?")) {
        return;
      }
      await removeByPrefix([
        INCIDENT_PREFIX,
        CONTENT_LOG_PREFIX,
        BG_LOG_PREFIX,
      ]);
      showStatus("All records and logs deleted.", "success");
    },
  );

  browser.storage.onChanged.addListener((changes, area) => {
    if (
      area === "local" &&
      Object.keys(changes).some((k) => k.startsWith(INCIDENT_PREFIX))
    ) {
      void render();
    }
  });

  await render();
}
