declare namespace browser {
  namespace runtime {
    type MessageSender = {
      tab?: {
        id?: number;
        url?: string;
        title?: string;
        incognito?: boolean;
      };
      frameId?: number;
    };
    function sendMessage(message: unknown): Promise<unknown>;
    function getManifest(): { version: string };
    function getBrowserInfo(): Promise<{ name: string; version: string }>;
    function getPlatformInfo(): Promise<{ os: string; arch: string }>;
    namespace onMessage {
      function addListener(
        callback: (
          message: unknown,
          sender: MessageSender,
        ) => Promise<unknown> | undefined,
      ): void;
    }
    namespace onStartup {
      function addListener(callback: () => void): void;
    }
    namespace onInstalled {
      function addListener(
        callback: (details: { reason: string; temporary?: boolean }) => void,
      ): void;
    }
    namespace onSuspend {
      function addListener(callback: () => void): void;
    }
  }
  namespace extension {
    const inIncognitoContext: boolean;
  }
  namespace commands {
    namespace onCommand {
      function addListener(
        callback: (command: string, tab?: browser.tabs.Tab) => void,
      ): void;
    }
  }
  namespace permissions {
    function contains(permissions: { origins?: string[] }): Promise<boolean>;
  }
  namespace storage {
    namespace session {
      function get(keys: string | string[]): Promise<Record<string, unknown>>;
      function set(items: Record<string, unknown>): Promise<void>;
      function remove(keys: string | string[]): Promise<void>;
    }
    namespace local {
      function get(
        keys: string | string[] | null,
      ): Promise<Record<string, unknown>>;
      function set(items: Record<string, unknown>): Promise<void>;
      function remove(keys: string | string[]): Promise<void>;
    }
    namespace onChanged {
      function addListener(
        callback: (
          changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
          areaName: string,
        ) => void,
      ): void;
    }
  }
  namespace action {
    function setIcon(details: { path: string; tabId?: number }): Promise<void>;
    function setTitle(details: {
      title: string;
      tabId?: number;
    }): Promise<void>;
    function setBadgeText(details: {
      text: string | null;
      tabId?: number;
    }): Promise<void>;
    function setBadgeBackgroundColor(details: {
      color: string;
      tabId?: number;
    }): Promise<void>;
    namespace onClicked {
      function addListener(callback: (tab: browser.tabs.Tab) => void): void;
    }
  }
  namespace tabs {
    type Tab = {
      id?: number;
      title?: string;
      url?: string;
      active?: boolean;
      incognito?: boolean;
      status?: string;
      discarded?: boolean;
    };
    function get(tabId: number): Promise<Tab>;
    function query(queryInfo: Record<string, unknown>): Promise<Tab[]>;
    function update(tabId: number, props: { active: boolean }): Promise<Tab>;
    function create(props: { url: string; active?: boolean }): Promise<Tab>;
    function remove(tabId: number): Promise<void>;
    function sendMessage(
      tabId: number,
      message: unknown,
      options?: { frameId?: number },
    ): Promise<unknown>;
    namespace onRemoved {
      function addListener(callback: (tabId: number) => void): void;
    }
    namespace onActivated {
      function addListener(
        callback: (activeInfo: { tabId: number }) => void,
      ): void;
    }
  }
  namespace sessions {
    function restore(sessionId?: string): Promise<unknown>;
  }
  namespace bookmarks {
    type BookmarkTreeNode = {
      id: string;
      title: string;
      url?: string;
      type?: string;
    };
    function search(
      query: string | Record<string, unknown>,
    ): Promise<BookmarkTreeNode[]>;
    function create(bookmark: {
      title: string;
      url: string;
    }): Promise<BookmarkTreeNode>;
    function remove(id: string): Promise<void>;
  }
  namespace history {
    type HistoryItem = {
      id: string;
      title?: string;
      url?: string;
      lastVisitTime?: number;
    };
    function search(query: {
      text: string;
      maxResults?: number;
      startTime?: number;
    }): Promise<HistoryItem[]>;
  }
}
