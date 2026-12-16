// Turning diagnostics off in the options page: settings, live recorders
// (background and content scripts) and the log keys in storage.local.
// Each await is a separate step; storage.onChanged events reach only the
// listeners registered when the settings were written. Every recorder listens
// before it reads the settings, and a change it has seen wins over the read.
// A recorder that sees diagnostics turned off removes its own log once its
// writes have landed.
module diagPurge {
  const CONTENT: Set[str]
  const MAX_TOGGLES: int

  pure val BACKGROUND = "bg"

  type Phase = Idle | Reading | ReadDone | Running

  type Recorder = {
    phase: Phase,
    readValue: bool,
    listening: bool,
    enabled: bool,
    dirty: bool,
    writing: bool,
    events: List[bool],
    sawChange: bool,
    removing: bool,
  }

  type Options = Settled | Listing | Removing

  var settingsOn: bool
  var logs: Set[str]
  var recorders: str -> Recorder
  var options: Options
  var listed: Set[str]
  var toggles: int

  pure def recorderNames(content: Set[str]): Set[str] = content.union(Set(BACKGROUND))

  val names = recorderNames(CONTENT)

  action init = all {
    settingsOn' = true,
    logs' = Set(),
    recorders' = names.mapBy(_ => {
      phase: Idle, readValue: false, listening: false, enabled: false,
      dirty: false, writing: false, events: [], sawChange: false, removing: false,
    }),
    options' = Settled,
    listed' = Set(),
    toggles' = 0,
  }

  action update(r: str, rec: Recorder): bool = all {
    recorders' = recorders.set(r, rec),
    settingsOn' = settingsOn, options' = options, listed' = listed, toggles' = toggles,
  }

  action start(r: str): bool = {
    val rec = recorders.get(r)
    all {
      rec.phase == Idle,
      update(r, { ...rec, phase: Reading, listening: true }),
      logs' = logs,
    }
  }

  action readSettings(r: str): bool = {
    val rec = recorders.get(r)
    all {
      rec.phase == Reading,
      update(r, { ...rec, phase: ReadDone, readValue: settingsOn }),
      logs' = logs,
    }
  }

  action readResolved(r: str): bool = {
    val rec = recorders.get(r)
    all {
      rec.phase == ReadDone,
      update(r, {
        ...rec,
        phase: Running,
        enabled: if (rec.sawChange) rec.enabled else rec.readValue,
      }),
      logs' = logs,
    }
  }

  // recorder.setEnabled(newValue): disabling clears the ring and the timer and
  // schedules the removal of the stored log
  action receiveChange(r: str): bool = {
    val rec = recorders.get(r)
    all {
      rec.events.length() > 0,
      val on = rec.events[0]
      update(r, {
        ...rec,
        events: rec.events.slice(1, rec.events.length()),
        enabled: on,
        dirty: rec.dirty and on,
        sawChange: true,
        removing: rec.removing or not(on),
      }),
      logs' = logs,
    }
  }

  action record(r: str): bool = {
    val rec = recorders.get(r)
    all {
      rec.phase == Running,
      rec.enabled,
      not(rec.dirty),
      update(r, { ...rec, dirty: true }),
      logs' = logs,
    }
  }

  // recorder.flush() from the debounce timer: storage.set is in flight
  action startWrite(r: str): bool = {
    val rec = recorders.get(r)
    all {
      rec.enabled,
      rec.dirty,
      not(rec.writing),
      update(r, { ...rec, dirty: false, writing: true }),
      logs' = logs,
    }
  }

  action writeLanded(r: str): bool = {
    val rec = recorders.get(r)
    all {
      rec.writing,
      update(r, { ...rec, writing: false }),
      logs' = logs.union(Set(r)),
    }
  }

  action removeOwnLog(r: str): bool = {
    val rec = recorders.get(r)
    all {
      rec.removing,
      not(rec.writing),
      update(r, { ...rec, removing: false }),
      logs' = logs.exclude(Set(r)),
    }
  }

  // options/diagnostics.ts: storage.local.set(settings), then removeByPrefix
  action toggleSettings = all {
    options == Settled,
    toggles < MAX_TOGGLES,
    val on = not(settingsOn)
    all {
      settingsOn' = on,
      recorders' = recorders.keys().mapBy(r => {
        val rec = recorders.get(r)
        if (rec.listening) { ...rec, events: rec.events.append(on) } else rec
      }),
      options' = if (on) Settled else Listing,
    },
    toggles' = toggles + 1,
    logs' = logs,
    listed' = listed,
  }

  action listKeys = all {
    options == Listing,
    options' = Removing,
    listed' = logs,
    settingsOn' = settingsOn, logs' = logs, recorders' = recorders, toggles' = toggles,
  }

  action removeKeys = all {
    options == Removing,
    options' = Settled,
    logs' = logs.exclude(listed),
    listed' = Set(),
    settingsOn' = settingsOn, recorders' = recorders, toggles' = toggles,
  }

  action step = any {
    toggleSettings,
    listKeys,
    removeKeys,
    nondet r = names.oneOf()
    any {
      start(r),
      readSettings(r),
      readResolved(r),
      receiveChange(r),
      record(r),
      startWrite(r),
      writeLanded(r),
      removeOwnLog(r),
    },
  }

  val quiescent: bool = and {
    options == Settled,
    names.forall(r => {
      val rec = recorders.get(r)
      rec.phase == Running and rec.events.length() == 0 and not(rec.writing) and not(rec.removing)
    }),
  }

  // Once everything has settled, every recorder follows the settings...
  val recordersFollowSettings: bool =
    quiescent implies names.forall(r => recorders.get(r).enabled == settingsOn)

  // ...and turning diagnostics off leaves no log behind.
  val noLogsWhileOff: bool =
    (quiescent and not(settingsOn)) implies logs == Set()

  val consistent: bool = recordersFollowSettings and noLogsWhileOff
}

module oneTab {
  import diagPurge(CONTENT = Set("tab"), MAX_TOGGLES = 3).*
}

module twoTabs {
  import diagPurge(CONTENT = Set("tab1", "tab2"), MAX_TOGGLES = 2).*
}
