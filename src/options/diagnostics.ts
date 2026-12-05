import {
  BG_LOG_PREFIX,
  buildExport,
  CONTENT_LOG_PREFIX,
  INCIDENT_PREFIX,
  type Incident,
  listIncidents,
  parseSettings,
  SETTINGS_KEY,
} from "../core/diag/retention.js";

declare const __BUILD_ID__: string;

const MAX_NOTE_LENGTH = 500;

function el<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

const enabledBox = el<HTMLInputElement>("diag-enabled");
const minutesInput = el<HTMLInputElement>("diag-minutes");
const statusEl = el<HTMLSpanElement>("diag-status");
const listEl = el<HTMLTableSectionElement>("diag-list");
const emptyEl = el<HTMLParagraphElement>("diag-empty");

function showStatus(message: string, type: "success" | "error"): void {
  statusEl.textContent = message;
  statusEl.className = type;
}

function download(data: unknown, name: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportIncidents(incidents: readonly Incident[]): void {
  const now = Date.now();
  const data = buildExport(
    incidents.map((inc) => ({
      ...inc,
      note:
        inc.note === null ? null : String(inc.note).slice(0, MAX_NOTE_LENGTH),
    })),
    { version: browser.runtime.getManifest().version, buildId: __BUILD_ID__ },
    now,
  );
  const stamp = new Date(now).toISOString().replace(/[:.]/g, "-");
  download(data, `vimimin-diagnostics-${stamp}.json`);
}

async function loadIncidents(): Promise<Incident[]> {
  return listIncidents(await browser.storage.local.get(null));
}

function describeTrigger(inc: Incident): string {
  return inc.rule ? `${inc.trigger} (${inc.rule})` : inc.trigger;
}

function button(label: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "secondary small";
  b.textContent = label;
  b.addEventListener("click", onClick);
  return b;
}

async function render(): Promise<void> {
  const incidents = await loadIncidents();
  listEl.replaceChildren();
  emptyEl.hidden = incidents.length > 0;
  for (const inc of incidents) {
    const tr = document.createElement("tr");

    const time = document.createElement("td");
    time.textContent = new Date(inc.createdAt).toLocaleString();
    const trigger = document.createElement("td");
    trigger.textContent = describeTrigger(inc);
    const state = document.createElement("td");
    state.textContent = inc.snapshot.content.status;

    const noteCell = document.createElement("td");
    const note = document.createElement("input");
    note.type = "text";
    note.maxLength = MAX_NOTE_LENGTH;
    note.placeholder = "optional note (exported; avoid URLs or personal info)";
    note.value = inc.note ?? "";
    note.addEventListener("change", async () => {
      const key = `${INCIDENT_PREFIX}${inc.id}`;
      const stored = (await browser.storage.local.get(key))[key];
      if (!stored) return;
      const text = note.value.trim().slice(0, MAX_NOTE_LENGTH);
      await browser.storage.local.set({
        [key]: { ...(stored as Incident), note: text === "" ? null : text },
      });
      showStatus("Note saved.", "success");
    });
    noteCell.appendChild(note);

    const actions = document.createElement("td");
    actions.append(
      button("Export", () => exportIncidents([inc])),
      button("Delete", async () => {
        await browser.storage.local.remove(`${INCIDENT_PREFIX}${inc.id}`);
        await render();
      }),
    );

    tr.append(time, trigger, state, noteCell, actions);
    listEl.appendChild(tr);
  }
}

async function removeByPrefix(prefixes: readonly string[]): Promise<void> {
  const dump = await browser.storage.local.get(null);
  const keys = Object.keys(dump).filter((k) =>
    prefixes.some((p) => k.startsWith(p)),
  );
  if (keys.length > 0) await browser.storage.local.remove(keys);
}

export async function setupDiagnostics(): Promise<void> {
  const stored = await browser.storage.local.get(SETTINGS_KEY);
  enabledBox.checked = parseSettings(stored[SETTINGS_KEY]).enabled;

  enabledBox.addEventListener("change", async () => {
    const enabled = enabledBox.checked;
    await browser.storage.local.set({ [SETTINGS_KEY]: { enabled } });
    if (!enabled) {
      // Stop and forget the rolling logs. Saved records are kept until
      // deleted explicitly.
      await removeByPrefix([CONTENT_LOG_PREFIX, BG_LOG_PREFIX]);
    }
    showStatus(
      enabled ? "Diagnostics enabled." : "Diagnostics disabled; logs cleared.",
      "success",
    );
  });

  el("diag-retro").addEventListener("click", async () => {
    const minutes = Number(minutesInput.value);
    if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 1440) {
      showStatus("Minutes must be between 1 and 1440.", "error");
      return;
    }
    const res = (await browser.runtime.sendMessage({
      type: "diag-record",
      trigger: "retroactive",
      minutes,
    })) as { status?: string } | undefined;
    if (res?.status === "ok") showStatus("Record created.", "success");
    else showStatus(`Could not create a record (${res?.status}).`, "error");
    await render();
  });

  el("diag-export-all").addEventListener("click", async () => {
    const incidents = await loadIncidents();
    if (incidents.length === 0) {
      showStatus("No records to export.", "error");
      return;
    }
    exportIncidents(incidents);
  });

  el("diag-delete-all").addEventListener("click", async () => {
    if (!confirm("Delete all diagnostic records?")) return;
    await removeByPrefix([INCIDENT_PREFIX]);
    showStatus("All records deleted.", "success");
    await render();
  });

  el("diag-clear-logs").addEventListener("click", async () => {
    await removeByPrefix([CONTENT_LOG_PREFIX, BG_LOG_PREFIX]);
    showStatus("Logs cleared. Saved records are kept.", "success");
  });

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
