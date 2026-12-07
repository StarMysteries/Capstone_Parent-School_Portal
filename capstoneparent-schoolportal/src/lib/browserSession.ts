// The login cookie outlives the browser, so "no tab of this site is open" is detected here:
// every open tab keeps a heartbeat in localStorage and removes it when it unloads. A tab that
// starts without this tab's sessionStorage flag (not a reload) while no heartbeat is fresh is
// the first tab after the browser was closed.
const TABS_KEY = "portal-open-tabs";
const TAB_FLAG = "portal-tab-alive";
const HEARTBEAT_MS = 2000;
// Background tabs may be throttled to one timer tick a minute, so allow that much slack.
const STALE_MS = 90_000;

const readTabs = (): Record<string, number> => {
  try {
    return JSON.parse(window.localStorage.getItem(TABS_KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
};

const writeTabs = (tabs: Record<string, number>) => {
  try {
    window.localStorage.setItem(TABS_KEY, JSON.stringify(tabs));
  } catch {
    // storage unavailable: skip the heartbeat, never block the app
  }
};

let started = false;

/** Registers this tab; returns true when the browser was closed since the last session. */
export function registerTab(): boolean {
  if (started || typeof window === "undefined") return false;
  started = true;

  const id = Math.random().toString(36).slice(2);
  const now = Date.now();
  const anotherTabOpen = Object.values(readTabs()).some((ts) => now - ts < STALE_MS);
  const isReloadOrKnownTab = window.sessionStorage.getItem(TAB_FLAG) === "1";
  window.sessionStorage.setItem(TAB_FLAG, "1");

  const beat = () => {
    const tabs = readTabs();
    const cutoff = Date.now() - STALE_MS;
    for (const key of Object.keys(tabs)) if (tabs[key] < cutoff) delete tabs[key];
    tabs[id] = Date.now();
    writeTabs(tabs);
  };
  beat();
  window.setInterval(beat, HEARTBEAT_MS);
  window.addEventListener("pageshow", beat);
  window.addEventListener("pagehide", () => {
    const tabs = readTabs();
    delete tabs[id];
    writeTabs(tabs);
  });

  return !isReloadOrKnownTab && !anotherTabOpen;
}
