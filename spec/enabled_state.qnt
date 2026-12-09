// Per-tab enabled state of vimimin: one tab, top frame only.
// Each `await` in an async handler is a separate atomic step, and
// messages in flight may be delivered in any order.
module enabledState {
  const BLACKLISTED: bool
  const MAX_USER_OPS: int

  // browser.storage.session["tab:N:enabled"]
  type Store = Unset | Saved(bool)

  type Phase = NotLoaded | Waiting | Ready

  type ToBackground = GetEnabled | SetEnabled(bool)

  type ToContent = InitReply(bool) | ToolbarMessage(bool)

  // A background handler suspended at one of its awaits.
  type Handler =
    | GetRead                // getEnabled(): storage.session.get (+ blacklist)
    | GetIcon(bool)          // updateIcon(), then reply to content
    | SetWrite(bool)         // "set-enabled": storage.session.set
    | SetIcon(bool)          //   then updateIcon()
    | ClickRead              // action.onClicked: toggleEnabled() reads
    | ClickWrite(bool)       //   writes
    | ClickIcon(bool)        //   updateIcon()
    | ClickSend(bool)        //   tabs.sendMessage(set-enabled)
    | ActivateRead           // tabs.onActivated: storage.session.get
    | ActivateIcon(bool)     //   updateIcon()

  var store: Store
  var icon: bool
  var phase: Phase
  var contentEnabled: bool
  var toggledByShortcut: bool
  var toBackground: List[ToBackground]
  var toContent: List[ToContent]
  var handlers: List[Handler]
  var userOps: int

  pure def effective(s: Store, blacklisted: bool): bool = match s {
    | Unset => not(blacklisted)
    | Saved(v) => v
  }

  pure def removeAt(l: List[a], i: int): List[a] =
    l.slice(0, i).concat(l.slice(i + 1, l.length()))

  action init = all {
    store' = Unset,
    icon' = true,
    phase' = NotLoaded,
    contentEnabled' = true,
    toggledByShortcut' = false,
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
    toggledByShortcut' = toggledByShortcut,
    toContent' = toContent, handlers' = handlers, userOps' = userOps,
  }

  // controller.ts keydown with gateKey(...) == "toggle-enabled" (Shift+Escape)
  action shortcut = all {
    userOps < MAX_USER_OPS,
    phase != NotLoaded,
    contentEnabled' = not(contentEnabled),
    toggledByShortcut' = true,
    toBackground' = toBackground.append(SetEnabled(not(contentEnabled))),
    userOps' = userOps + 1,
    store' = store, icon' = icon, phase' = phase,
    toContent' = toContent, handlers' = handlers,
  }

  action startHandler(h: Handler): bool = all {
    userOps < MAX_USER_OPS,
    handlers' = handlers.append(h),
    userOps' = userOps + 1,
    store' = store, icon' = icon, phase' = phase, contentEnabled' = contentEnabled,
    toggledByShortcut' = toggledByShortcut,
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
    store' = store, icon' = icon, phase' = phase, contentEnabled' = contentEnabled,
    toggledByShortcut' = toggledByShortcut,
    toContent' = toContent, userOps' = userOps,
  }

  action resumeHandler(i: int): bool = {
    val finished = handlers.removeAt(i)
    all {
      phase' = phase, contentEnabled' = contentEnabled,
      toggledByShortcut' = toggledByShortcut,
      toBackground' = toBackground, userOps' = userOps,
      match handlers[i] {
        | GetRead => all {
            handlers' = handlers.replaceAt(i, GetIcon(effective(store, BLACKLISTED))),
            store' = store, icon' = icon, toContent' = toContent,
          }
        | GetIcon(v) => all {
            icon' = v,
            toContent' = toContent.append(InitReply(v)),
            handlers' = finished, store' = store,
          }
        | SetWrite(v) => all {
            store' = Saved(v),
            handlers' = handlers.replaceAt(i, SetIcon(v)),
            icon' = icon, toContent' = toContent,
          }
        | SetIcon(v) => all {
            icon' = v,
            handlers' = finished, store' = store, toContent' = toContent,
          }
        | ClickRead => all {
            handlers' = handlers.replaceAt(i, ClickWrite(not(effective(store, BLACKLISTED)))),
            store' = store, icon' = icon, toContent' = toContent,
          }
        | ClickWrite(v) => all {
            store' = Saved(v),
            handlers' = handlers.replaceAt(i, ClickIcon(v)),
            icon' = icon, toContent' = toContent,
          }
        | ClickIcon(v) => all {
            icon' = v,
            handlers' = handlers.replaceAt(i, ClickSend(v)),
            store' = store, toContent' = toContent,
          }
        | ClickSend(v) => all {
            toContent' = toContent.append(ToolbarMessage(v)),
            handlers' = finished, store' = store, icon' = icon,
          }
        // background/index.ts reads the stored value and falls back to `true`,
        // unlike getEnabled(), which falls back to the blacklist.
        | ActivateRead => all {
            handlers' = handlers.replaceAt(i, ActivateIcon(match store {
              | Unset => true
              | Saved(v) => v
            })),
            store' = store, icon' = icon, toContent' = toContent,
          }
        | ActivateIcon(v) => all {
            icon' = v,
            handlers' = finished, store' = store, toContent' = toContent,
          }
      },
    }
  }

  // controller.setEnabled(value, "init" | "toolbar")
  action receiveInContent(i: int): bool = all {
    toContent' = toContent.removeAt(i),
    match toContent[i] {
      | InitReply(v) => all {
          phase' = Ready,
          contentEnabled' = if (toggledByShortcut) contentEnabled else v,
        }
      | ToolbarMessage(v) => all { phase' = phase, contentEnabled' = v }
    },
    store' = store, icon' = icon, toggledByShortcut' = toggledByShortcut,
    toBackground' = toBackground, handlers' = handlers, userOps' = userOps,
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
    store' = store, icon' = icon, phase' = phase, contentEnabled' = contentEnabled,
    toggledByShortcut' = toggledByShortcut,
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
    all {
      handlers.length() > 0,
      nondet i = handlers.indices().oneOf()
      resumeHandler(i),
    },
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
  import enabledState(BLACKLISTED = false, MAX_USER_OPS = 2).*
}

module blacklistedSite {
  import enabledState(BLACKLISTED = true, MAX_USER_OPS = 2).*
}
