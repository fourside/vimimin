// Per-tab enabled state of vimimin: one tab, top frame only.
// The background script is the only writer of storage and the icon. It runs one
// handler per tab at a time, but each await is a separate step, so content-side
// events interleave.
// Messages in flight may be delivered in any order.
module enabledState {
  const BLACKLISTED: bool
  const MAX_USER_OPS: int

  type State = { enabled: bool, version: int }

  // browser.storage.session["tab:N:enabled"]
  type Store = Unset | Saved(State)

  type Phase = NotLoaded | Waiting | Ready

  type ToBackground = GetEnabled | SetEnabled(bool)

  type ToContent = InitReply(State) | StateMessage(State)

  // A background handler suspended at one of its awaits.
  type Handler =
    | GetRead                  // "get-enabled": read storage (+ blacklist)
    | GetIcon(State)           //   updateIcon(), then reply
    | SetWrite(bool)           // "set-enabled": write storage
    | SetIcon(State)           //   updateIcon(), then reply
    | ClickRead                // action.onClicked: read storage
    | ClickWrite(bool)         //   write storage
    | ClickIcon(State)         //   updateIcon()
    | ClickSend(State)         //   tabs.sendMessage(set-enabled)
    | ActivateRead             // tabs.onActivated: read storage (+ blacklist)
    | ActivateIcon(bool)       //   updateIcon()

  var store: Store
  var icon: bool
  var phase: Phase
  var contentEnabled: bool
  var contentVersion: int
  var toBackground: List[ToBackground]
  var toContent: List[ToContent]
  var handlers: List[Handler]
  var userOps: int

  pure def effective(s: Store, blacklisted: bool): bool = match s {
    | Unset => not(blacklisted)
    | Saved(r) => r.enabled
  }

  pure def version(s: Store): int = match s {
    | Unset => 0
    | Saved(r) => r.version
  }

  pure def removeAt(l: List[a], i: int): List[a] =
    l.slice(0, i).concat(l.slice(i + 1, l.length()))

  action init = all {
    store' = Unset,
    icon' = true,
    phase' = NotLoaded,
    contentEnabled' = true,
    contentVersion' = -1,
    toBackground' = [],
    toContent' = [],
    handlers' = [],
    userOps' = 0,
  }

  // content/index.ts: setupController(), then sendToBackground({ type: "get-enabled" })
  action load = all {
    phase == NotLoaded,
    phase' = Waiting,
    toBackground' = toBackground.append(GetEnabled),
    store' = store, icon' = icon, contentEnabled' = contentEnabled,
    contentVersion' = contentVersion,
    toContent' = toContent, handlers' = handlers, userOps' = userOps,
  }

  // controller.ts keydown with gateKey(...) == "toggle-enabled" (Shift+Escape):
  // applied at once, then confirmed by the background's versioned reply
  action shortcut = all {
    userOps < MAX_USER_OPS,
    phase != NotLoaded,
    toBackground' = toBackground.append(SetEnabled(not(contentEnabled))),
    userOps' = userOps + 1,
    store' = store, icon' = icon, phase' = phase,
    contentEnabled' = not(contentEnabled), contentVersion' = contentVersion,
    toContent' = toContent, handlers' = handlers,
  }

  action startHandler(h: Handler): bool = all {
    userOps < MAX_USER_OPS,
    handlers' = handlers.append(h),
    userOps' = userOps + 1,
    store' = store, icon' = icon, phase' = phase,
    contentEnabled' = contentEnabled, contentVersion' = contentVersion,
    toBackground' = toBackground, toContent' = toContent,
  }

  action toolbarClick = startHandler(ClickRead)

  action activateTab = startHandler(ActivateRead)

  action receiveInBackground(i: int): bool = all {
    toBackground' = toBackground.removeAt(i),
    handlers' = handlers.append(match toBackground[i] {
      | GetEnabled => GetRead
      | SetEnabled(v) => SetWrite(v)
    }),
    store' = store, icon' = icon, phase' = phase,
    contentEnabled' = contentEnabled, contentVersion' = contentVersion,
    toContent' = toContent, userOps' = userOps,
  }

  // Only the head of the per-tab queue runs.
  action resumeHandler = {
    val finished = handlers.removeAt(0)
    val nextVersion = version(store) + 1
    all {
      handlers.length() > 0,
      phase' = phase, contentEnabled' = contentEnabled,
      contentVersion' = contentVersion,
      toBackground' = toBackground, userOps' = userOps,
      match handlers[0] {
        | GetRead => all {
            handlers' = handlers.replaceAt(0, GetIcon({ enabled: effective(store, BLACKLISTED), version: version(store) })),
            store' = store, icon' = icon, toContent' = toContent,
          }
        | GetIcon(r) => all {
            icon' = r.enabled,
            toContent' = toContent.append(InitReply(r)),
            handlers' = finished, store' = store,
          }
        | SetWrite(v) => all {
            store' = Saved({ enabled: v, version: nextVersion }),
            handlers' = handlers.replaceAt(0, SetIcon({ enabled: v, version: nextVersion })),
            icon' = icon, toContent' = toContent,
          }
        | SetIcon(r) => all {
            icon' = r.enabled,
            toContent' = toContent.append(StateMessage(r)),
            handlers' = finished, store' = store,
          }
        | ClickRead => all {
            handlers' = handlers.replaceAt(0, ClickWrite(not(effective(store, BLACKLISTED)))),
            store' = store, icon' = icon, toContent' = toContent,
          }
        | ClickWrite(v) => all {
            store' = Saved({ enabled: v, version: nextVersion }),
            handlers' = handlers.replaceAt(0, ClickIcon({ enabled: v, version: nextVersion })),
            icon' = icon, toContent' = toContent,
          }
        | ClickIcon(r) => all {
            icon' = r.enabled,
            handlers' = handlers.replaceAt(0, ClickSend(r)),
            store' = store, toContent' = toContent,
          }
        | ClickSend(r) => all {
            toContent' = toContent.append(StateMessage(r)),
            handlers' = finished, store' = store, icon' = icon,
          }
        | ActivateRead => all {
            handlers' = handlers.replaceAt(0, ActivateIcon(effective(store, BLACKLISTED))),
            store' = store, icon' = icon, toContent' = toContent,
          }
        | ActivateIcon(v) => all {
            icon' = v,
            handlers' = finished, store' = store, toContent' = toContent,
          }
      },
    }
  }

  // controller.applyState(): only a newer version replaces the current state
  action receiveInContent(i: int): bool = {
    val r = match toContent[i] { | InitReply(m) => m | StateMessage(m) => m }
    all {
      toContent' = toContent.removeAt(i),
      phase' = match toContent[i] { | InitReply(_) => Ready | StateMessage(_) => phase },
      contentEnabled' = if (r.version > contentVersion) r.enabled else contentEnabled,
      contentVersion' = if (r.version > contentVersion) r.version else contentVersion,
      store' = store, icon' = icon,
      toBackground' = toBackground, handlers' = handlers, userOps' = userOps,
    }
  }

  val quiescent: bool = and {
    phase == Ready,
    toBackground.length() == 0,
    toContent.length() == 0,
    handlers.length() == 0,
  }

  action done = all {
    quiescent,
    userOps == MAX_USER_OPS,
    store' = store, icon' = icon, phase' = phase,
    contentEnabled' = contentEnabled, contentVersion' = contentVersion,
    toBackground' = toBackground, toContent' = toContent,
    handlers' = handlers, userOps' = userOps,
  }

  action step = any {
    load,
    shortcut,
    toolbarClick,
    activateTab,
    all {
      toBackground.length() > 0,
      nondet i = toBackground.indices().oneOf()
      receiveInBackground(i),
    },
    resumeHandler,
    all {
      toContent.length() > 0,
      nondet i = toContent.indices().oneOf()
      receiveInContent(i),
    },
    done,
  }

  // When nothing is in flight, the icon, the content script and storage agree.
  val consistent: bool =
    quiescent implies (icon == contentEnabled and contentEnabled == effective(store, BLACKLISTED))
}

module allowedSite {
  import enabledState(BLACKLISTED = false, MAX_USER_OPS = 4).*
}

module blacklistedSite {
  import enabledState(BLACKLISTED = true, MAX_USER_OPS = 4).*
}
