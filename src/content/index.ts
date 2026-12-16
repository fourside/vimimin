import { mergeKeymap, mergeSiteinfos, parseConfig } from "../core/config.js";
import { parseSettings, SETTINGS_KEY } from "../core/diag/retention.js";
import { classifyError, classifyScheme } from "../core/diag/sanitize.js";
import { defaultKeymap } from "../core/keymap.js";
import { defaultSiteinfos } from "../core/siteinfo.js";
import { isObject } from "../shared/guards.js";
import {
  isBackgroundMessage,
  isEnabledState,
  sendToBackground,
} from "../shared/messages.js";
import { createPageActions } from "./actions/page-actions.js";
import { setupController } from "./controller.js";
import { createContentRecorder } from "./diag.js";

declare const __E2E__: boolean;

(async () => {
  const diag = createContentRecorder();
  const applySettings = (value: unknown) =>
    diag.setEnabled(
      parseSettings(value).enabled && !browser.extension.inIncognitoContext,
    );
  let settingsChanged = false;
  browser.storage.onChanged.addListener((changes, area) => {
    const change = changes[SETTINGS_KEY];
    if (area === "local" && change) {
      settingsChanged = true;
      applySettings(change.newValue);
    }
  });

  let stored: Record<string, unknown> | null = null;
  try {
    stored = await browser.storage.local.get(["userConfig", SETTINGS_KEY]);
  } catch (e) {
    console.warn("vimimin: failed to read storage", e);
  }
  if (stored !== null && !settingsChanged) {
    applySettings(stored[SETTINGS_KEY]);
  }

  let keymap = defaultKeymap;
  let siteinfos = defaultSiteinfos;
  let configIssues = 0;
  if (stored?.userConfig) {
    const { config, issues } = parseConfig(stored.userConfig);
    keymap = mergeKeymap(defaultKeymap, config.keymap);
    siteinfos = mergeSiteinfos(defaultSiteinfos, config.siteinfo);
    configIssues = issues.length;
    if (issues.length > 0) {
      console.warn("vimimin: ignored invalid user config entries", issues);
    }
  }

  const controller = setupController(
    keymap,
    createPageActions(siteinfos),
    diag,
  );

  diag.record("content.initialized", {
    configLoaded: stored !== null,
    configIssues,
    scheme: classifyScheme(location.href),
  });

  sendToBackground({ type: "get-enabled" }).then(
    (response) => {
      const tabId = isObject(response) ? response.tabId : undefined;
      if (isEnabledState(response)) {
        diag.setMeta({ tabId: typeof tabId === "number" ? tabId : null });
        controller.applyState(response, "init");
      }
    },
    (e: unknown) => {
      diag.record("content.init_failed", {
        stage: "enabled-state",
        ...classifyError(e),
      });
    },
  );

  browser.runtime.onMessage.addListener((message) => {
    if (!isBackgroundMessage(message)) {
      return undefined;
    }
    if (message.type === "diag-snapshot") {
      return Promise.resolve({
        state: controller.getSnapshot(),
        log: diag.snapshot(),
        recording: diag.isEnabled(),
      });
    }
    controller.applyState(message, "toolbar");
    return undefined;
  });

  const flush = () => void diag.flush();
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flush();
    }
  });

  if (__E2E__) {
    document.documentElement.dataset.vimiminLoaded = "true";
    window.addEventListener("message", (event) => {
      if (event.origin !== window.location.origin) {
        return;
      }
      if (event.data?.type === "vimimin-e2e-set-storage") {
        const items: Record<string, unknown> = event.data.items ?? {
          userConfig: event.data.config,
        };
        browser.storage.local.set(items).then(() => {
          window.postMessage(
            { type: "vimimin-e2e-storage-done" },
            window.location.origin,
          );
        });
      }
      if (event.data?.type === "vimimin-e2e-get-diag") {
        diag
          .flush()
          .then(() => browser.storage.local.get(null))
          .then((all) => {
            const data: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(all)) {
              if (k.startsWith("diag")) {
                data[k] = v;
              }
            }
            window.postMessage(
              { type: "vimimin-e2e-diag", data, inst: diag.key },
              window.location.origin,
            );
          });
      }
      if (event.data?.type === "vimimin-e2e-toolbar-disable") {
        sendToBackground({ type: "set-enabled", enabled: false }).then(
          (res) => {
            if (isEnabledState(res)) {
              controller.applyState(res, "toolbar");
            }
          },
        );
      }
      if (event.data?.type === "vimimin-e2e-record") {
        sendToBackground({
          type: "diag-record",
          minutes: event.data.minutes,
        }).then((result) => {
          window.postMessage(
            { type: "vimimin-e2e-record-done", result },
            window.location.origin,
          );
        });
      }
    });
  }
})();
