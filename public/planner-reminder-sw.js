/* Planner / worklog daily reminder — frontend only (no push server) */

const STATE_KEY = "plannerReminderState";

self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "SYNC_STATE") {
    event.waitUntil(saveState(data.payload));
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

async function scheduleFromPayload(payload = {}) {
  const delayMs = Number(payload.delayMs);
  if (!Number.isFinite(delayMs) || delayMs < 0) return;

  if (scheduleTimer) {
    clearTimeout(scheduleTimer);
    scheduleTimer = null;
  }

  scheduleTimer = setTimeout(async () => {
    scheduleTimer = null;
    const state = await loadState();
    const today = payload.today || localYmd();
    const hasPlan =
      state?.date === today ? Boolean(state.hasPlan) : Boolean(payload.hasPlan);
    await showReminderNotification({
      hasPlan,
      url: hasPlan
        ? payload.planUrl || "/task-planner"
        : payload.worklogUrl || "/task-planner",
    });
    const clientsArr = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    clientsArr.forEach((client) => {
      client.postMessage({ type: "REMINDER_FIRED", today });
    });
  }, delayMs);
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
    const req = indexedDB.open("planner-reminder-db", 1);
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

async function saveState(payload) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("kv", "readwrite");
    tx.objectStore("kv").put(payload || {}, STATE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function loadState() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("kv", "readonly");
    const req = tx.objectStore("kv").get(STATE_KEY);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}
