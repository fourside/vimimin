import { ActionRegistry } from "../core/action-registry.js";
import { mergeKeymap, mergeSiteinfos, validateConfig } from "../core/config.js";
import { parseSettings, SETTINGS_KEY } from "../core/diag/retention.js";
import { classifyError, classifyUrl } from "../core/diag/sanitize.js";
import { defaultKeymap } from "../core/keymap.js";
import { defaultSiteinfos } from "../core/siteinfo.js";
import { formatMarkdownLink } from "../core/yank.js";
import type { BackgroundResponse } from "../shared/messages.js";
import { isBackgroundMessage } from "../shared/messages.js";
import { applyLdrize } from "./actions/ldrize.js";
import { registerPageNavActions } from "./actions/page-nav.js";
import { registerScrollActions } from "./actions/scroll.js";
import { setupController } from "./controller.js";
import { createContentRecorder } from "./diag.js";

declare const __E2E__: boolean;

(async () => {
  let keymap = defaultKeymap;
  let siteinfos = defaultSiteinfos;
  let configLoaded = false;
  let configError: unknown = null;
  let diagEnabled = true;

  try {
    const stored = await browser.storage.local.get([
      "userConfig",
      SETTINGS_KEY,
    ]);
    diagEnabled = parseSettings(stored[SETTINGS_KEY]).enabled;
    if (stored.userConfig) {
      const config = validateConfig(stored.userConfig);
      keymap = mergeKeymap(defaultKeymap, config.keymap);
      siteinfos = mergeSiteinfos(defaultSiteinfos, config.siteinfo);
    }
    configLoaded = true;
  } catch (e) {
    configError = e;
    // The user's opt-out could not be read: do not record.
    diagEnabled = false;
    console.warn("vimimin: failed to load user config, using defaults", e);
  }

  const diag = createContentRecorder(diagEnabled);
  if (configError) {
    diag.record("content.init_failed", {
      stage: "config",
      ...classifyError(configError),
    });
  }

  const registry = new ActionRegistry();
  registerScrollActions(registry);
  applyLdrize(registry, siteinfos);
  registerPageNavActions(registry);

  registry.register("yank-url", () => {
    navigator.clipboard.writeText(window.location.href).catch(() => {});
  });

  registry.register("yank-markdown", () => {
    const text = formatMarkdownLink(document.title, window.location.href);
    navigator.clipboard.writeText(text).catch(() => {});
  });

  registry.register("open-clipboard-url", () => {
    navigator.clipboard
      .readText()
      .then((text) => {
        const url = text.trim();
        if (url) {
          browser.runtime.sendMessage({ type: "tab-open", url });
        }
      })
      .catch(() => {});
  });

  registry.register("reload", () => {
    location.reload();
  });

  registry.register("go-back", () => {
    history.back();
  });

  registry.register("go-forward", () => {
    history.forward();
  });

  const controller = setupController(keymap, registry, diag);

  diag.record("content.initialized", {
    msSinceNavStart: performance.now(),
    configLoaded,
    isTop: window === window.top,
    scheme: classifyUrl(location.href).scheme,
  });

  browser.runtime.sendMessage({ type: "get-enabled" }).then(
    (response) => {
      if (
        typeof response === "object" &&
        response !== null &&
        typeof (response as Record<string, unknown>).enabled === "boolean"
      ) {
        const res = response as BackgroundResponse;
        diag.setMeta({
          tabId: res.tabId ?? null,
          frameId: res.frameId ?? null,
          bgBootId: res.bootId ?? null,
        });
        controller.setEnabled(res.enabled, "init");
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
    if (!isBackgroundMessage(message)) return undefined;
    if (message.type === "diag-snapshot") {
      return Promise.resolve({
        state: controller.getSnapshot(),
        log: diag.snapshot(),
        recording: diag.isEnabled(),
      });
    }
    controller.setEnabled(message.enabled, "toolbar");
    return undefined;
  });

  // Persist promptly when the page goes away; storage writes are async, so
  // this is best effort.
  const flush = () => void diag.flush();
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });

  browser.storage.onChanged.addListener((changes, area) => {
    const change = changes[SETTINGS_KEY];
    if (area === "local" && change) {
      diag.setEnabled(
        parseSettings(change.newValue).enabled &&
          !browser.extension.inIncognitoContext,
      );
    }
  });

  if (__E2E__) {
    document.documentElement.dataset.vimiminLoaded = "true";
    window.addEventListener("message", (event) => {
      if (event.origin !== window.location.origin) return;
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
              if (k.startsWith("diag")) data[k] = v;
            }
            window.postMessage(
              { type: "vimimin-e2e-diag", data, inst: diag.key },
              window.location.origin,
            );
          });
      }
      if (event.data?.type === "vimimin-e2e-record") {
        browser.runtime
          .sendMessage({ type: "diag-record", trigger: event.data.trigger })
          .then((result) => {
            window.postMessage(
              { type: "vimimin-e2e-record-done", result },
              window.location.origin,
            );
          });
      }
    });
  }
})();
