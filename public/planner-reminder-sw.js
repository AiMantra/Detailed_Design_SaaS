/* Planner / worklog daily reminder — frontend only (no push server).
 *
 * Chrome kills long setTimeouts in sleeping SWs. We store an absolute fireAt
 * and re-arm with short wakeups so the OS notification can still appear while
 * the user is on another Chrome tab (as long as this SW stays registered and
 * the browser has not fully frozen the worker).
 */

const STATE_KEY = "plannerReminderState";
const SCHEDULE_KEY = "plannerReminderSchedule";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "SYNC_STATE") {
    event.waitUntil(saveState(STATE_KEY, data.payload));
    return;
  }
  if (data.type === "SCHEDULE") {
    event.waitUntil(scheduleFromPayload(data.payload));
    return;
  }
  if (data.type === "SHOW_NOW") {
    event.waitUntil(showReminderNotification(data.payload || {}));
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification?.data?.url || "/task-planner";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientsArr) => {
      for (const client of clientsArr) {
        if ("focus" in client) {
          client.navigate?.(url);
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(url);
      }
      return undefined;
    })
  );
});

let scheduleTimer = null;
const WAKE_MS = 45000;

async function scheduleFromPayload(payload = {}) {
  const delayMs = Number(payload.delayMs);
  const fireAt =
    Number(payload.fireAt) ||
    (Number.isFinite(delayMs) ? Date.now() + Math.max(0, delayMs) : NaN);
  if (!Number.isFinite(fireAt)) return;

  await saveState(SCHEDULE_KEY, {
    fireAt,
    today: payload.today || localYmd(),
    hasPlan: Boolean(payload.hasPlan),
    planUrl: payload.planUrl || "/task-planner",
    worklogUrl: payload.worklogUrl || "/task-planner",
    title: payload.title || "Time Sheet",
  });

  armWakeTimer();
}

function clearWakeTimer() {
  if (scheduleTimer) {
    clearTimeout(scheduleTimer);
    scheduleTimer = null;
  }
}

function armWakeTimer() {
  clearWakeTimer();
  eventWaitUntil(tickSchedule());
}

function eventWaitUntil(promise) {
  // Outside an extendable event, just run the promise.
  Promise.resolve(promise).catch((err) => {
    console.warn("[planner-reminder-sw] tick failed", err);
  });
}

async function tickSchedule() {
  const schedule = await loadState(SCHEDULE_KEY);
  if (!schedule?.fireAt) return;

  const remaining = Number(schedule.fireAt) - Date.now();
  if (remaining > WAKE_MS + 500) {
    clearWakeTimer();
    scheduleTimer = setTimeout(() => {
      scheduleTimer = null;
      eventWaitUntil(tickSchedule());
    }, WAKE_MS);
    return;
  }

  if (remaining > 0) {
    clearWakeTimer();
    scheduleTimer = setTimeout(() => {
      scheduleTimer = null;
      eventWaitUntil(fireFromSchedule());
    }, remaining);
    return;
  }

  await fireFromSchedule();
}

async function fireFromSchedule() {
  clearWakeTimer();
  const schedule = await loadState(SCHEDULE_KEY);
  if (!schedule?.fireAt) return;

  // Clear schedule first so we don't double-fire on wake races
  await saveState(SCHEDULE_KEY, null);

  const state = await loadState(STATE_KEY);
  const today = schedule.today || localYmd();
  const hasPlan =
    state?.date === today ? Boolean(state.hasPlan) : Boolean(schedule.hasPlan);
  const url = hasPlan
    ? schedule.planUrl || "/task-planner"
    : schedule.worklogUrl || "/task-planner";

  await showReminderNotification({
    hasPlan,
    url,
    title: schedule.title || "Time Sheet",
    tag: `planner-daily-reminder-${Date.now()}`,
  });

  const clientsArr = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  clientsArr.forEach((client) => {
    client.postMessage({ type: "REMINDER_FIRED", today, hasPlan });
  });
}

async function showReminderNotification(payload = {}) {
  const hasPlan = Boolean(payload.hasPlan);
  const title = payload.title || "Time Sheet";
  const body =
    payload.body ||
    (hasPlan
      ? "Please update today's planned tasks."
      : "No plan for today — please save your work log.");
  const targetUrl = payload.url || "/task-planner";
  const tag = payload.tag || `planner-daily-reminder-${Date.now()}`;

  await self.registration.showNotification(title, {
    body,
    tag,
    renotify: true,
    requireInteraction: true,
    silent: false,
    data: { url: targetUrl, hasPlan },
  });
}

function localYmd() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("planner-reminder-db", 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("kv")) {
        db.createObjectStore("kv");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveState(key, payload) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("kv", "readwrite");
    if (payload == null) tx.objectStore("kv").delete(key);
    else tx.objectStore("kv").put(payload, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function loadState(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("kv", "readonly");
    const req = tx.objectStore("kv").get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}
