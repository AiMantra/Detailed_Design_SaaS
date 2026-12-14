/**
 * Frontend-only daily reminder (page timer + optional Notification/SW).
 * - If today has planned tasks -> "update planned tasks"
 * - If not -> "save your work log"
 *
 * Multi-tab: focused/leader tab owns the timer.
 * Note: Chrome often suppresses OS notification banners while the tab is
 * focused; we always show a prominent in-app card + try desktop notif.
 */

import { taskPlannerService } from "../services/taskPlannerService";

/** Temporary test time -- change to 17:30 for production */
export const REMINDER_HOUR = 17;
export const REMINDER_MINUTE = 30;

const SW_URL = "/planner-reminder-sw.js?v=2";
const LS_KEY = "plannerReminderMeta";
const LEADER_KEY = "plannerReminderLeader";
const TIMER_KEY = "__plannerReminderTimerId";
const USER_KEY = "__plannerReminderUser";
const TAB_ID_KEY = "__plannerReminderTabId";
const HEARTBEAT_KEY = "__plannerReminderHeartbeat";
const SCHEDULE_VERSION = `v${REMINDER_HOUR}:${String(REMINDER_MINUTE).padStart(2, "0")}`;
const LEADER_STALE_MS = 12000;
const CHANNEL_NAME = "planner-reminder-channel";
const BANNER_ID = "planner-reminder-banner";

function pad2(n) {
  return String(n).padStart(2, "0");
}

function tabId() {
  if (!window[TAB_ID_KEY]) {
    window[TAB_ID_KEY] = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }
  return window[TAB_ID_KEY];
}

export function localYmd(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function msUntilNextReminder(now = new Date()) {
  const target = new Date(now);
  target.setHours(REMINDER_HOUR, REMINDER_MINUTE, 0, 0);
  if (now.getTime() >= target.getTime()) {
    target.setDate(target.getDate() + 1);
  }
  return Math.max(500, target.getTime() - now.getTime());
}

function readMeta() {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) || "{}");
  } catch {
    return {};
  }
}

function writeMeta(patch) {
  const next = { ...readMeta(), ...patch };
  localStorage.setItem(LS_KEY, JSON.stringify(next));
  return next;
}

function worklogPathForRole(role) {
  if (role === "USER") return "/my-projects";
  return "/all-projects";
}

function readLeader() {
  try {
    return JSON.parse(localStorage.getItem(LEADER_KEY) || "null");
  } catch {
    return null;
  }
}

function claimLeadership() {
  localStorage.setItem(LEADER_KEY, JSON.stringify({ id: tabId(), at: Date.now() }));
  return true;
}

function isLeader() {
  const leader = readLeader();
  if (!leader?.id || Date.now() - Number(leader.at || 0) > LEADER_STALE_MS) {
    claimLeadership();
    return true;
  }
  return leader.id === tabId();
}

function refreshLeadershipHeartbeat() {
  const leader = readLeader();
  if (leader?.id === tabId()) {
    claimLeadership();
  } else if (!leader?.id || Date.now() - Number(leader.at || 0) > LEADER_STALE_MS) {
    claimLeadership();
  }
}

function tryClaimFireSlot() {
  const today = localYmd();
  const meta = readMeta();
  if (meta.lastNotifiedDate === today && meta.scheduleVersion === SCHEDULE_VERSION) {
    return false;
  }
  writeMeta({
    lastNotifiedDate: today,
    scheduleVersion: SCHEDULE_VERSION,
    firedBy: tabId(),
  });
  return true;
}

function getChannel() {
  if (typeof BroadcastChannel === "undefined") return null;
  if (!window.__plannerReminderChannel) {
    window.__plannerReminderChannel = new BroadcastChannel(CHANNEL_NAME);
  }
  return window.__plannerReminderChannel;
}

export async function syncPlannerPlanFlag({ date, hasPlan }) {
  const day = date || localYmd();
  writeMeta({ planDate: day, hasPlan: Boolean(hasPlan) });
  try {
    const reg = await getRegistration();
    const worker = reg?.active || reg?.waiting || reg?.installing;
    worker?.postMessage({
      type: "SYNC_STATE",
      payload: { date: day, hasPlan: Boolean(hasPlan) },
    });
  } catch {
    /* optional */
  }
}

async function countTodayPlannedTasks(user) {
  if (!user?.emp_code) return 0;
  const today = localYmd();
  try {
    const response = await taskPlannerService.getTaskPlanners(user, "My Tasks", today);
    let employees = [];
    if (response?.results?.employees) employees = response.results.employees;
    else if (response?.employees) employees = response.employees;

    const my =
      employees.find(
        (e) => String(e.emp_code || "").toUpperCase() === String(user.emp_code).toUpperCase()
      ) || employees[0];

    const planners = my?.planners || [];
    return planners.filter((p) => {
      const d = String(p.date || p.start_time || "").split("T")[0];
      if (d && d !== today) return false;
      if (p.is_unplanned === true || p.is_unplanned === "true") return false;
      if (p.entry_type === "manual") return false;
      return true;
    }).length;
  } catch (err) {
    console.warn("[plannerReminder] could not fetch today's plan", err);
    const meta = readMeta();
    if (meta.planDate === today) return meta.hasPlan ? 1 : 0;
    return 0;
  }
}

async function getRegistration() {
  if (!("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register(SW_URL, { scope: "/" });
  } catch (err) {
    console.warn("[plannerReminder] SW register failed", err);
    return null;
  }
}

async function ensurePermission() {
  if (!("Notification" in window)) {
    console.warn("[plannerReminder] Notification API not available");
    return false;
  }
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") {
    console.warn("[plannerReminder] notifications blocked in browser settings");
    return false;
  }
  try {
    const result = await Notification.requestPermission();
    return result === "granted";
  } catch (err) {
    console.warn("[plannerReminder] permission request failed", err);
    return false;
  }
}

function playReminderChime() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.value = 880;
    g.gain.value = 0.0001;
    o.connect(g);
    g.connect(ctx.destination);
    const now = ctx.currentTime;
    g.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
    o.start(now);
    o.stop(now + 0.4);
    setTimeout(() => ctx.close().catch(() => { }), 600);
  } catch {
    /* ignore autoplay blocks */
  }
}

/** Prominent in-app card (Chrome hides OS banners while this tab is focused). */
function showInAppBanner(title, body, url) {
  document.getElementById(BANNER_ID)?.remove();

  const wrap = document.createElement("div");
  wrap.id = BANNER_ID;
  wrap.setAttribute("role", "alert");
  wrap.style.cssText = [
    "position:fixed",
    "right:20px",
    "bottom:20px",
    "z-index:2147483647",
    "width:min(380px,calc(100vw - 32px))",
    "background:#0f172a",
    "color:#f8fafc",
    "border-radius:14px",
    "box-shadow:0 18px 50px rgba(15,23,42,.45)",
    "padding:16px 16px 14px",
    "font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif",
    "animation:plannerReminderIn .25s ease-out",
  ].join(";");

  wrap.innerHTML = `
    <style>
      @keyframes plannerReminderIn {
        from { transform: translateY(12px); opacity: 0; }
        to { transform: translateY(0); opacity: 1; }
      }
    </style>
    <div style="display:flex;gap:12px;align-items:flex-start">
      <div style="width:40px;height:40px;border-radius:10px;background:#2563eb;display:flex;align-items:center;justify-content:center;flex-shrink:0;font-weight:700;font-size:18px">T</div>
      <div style="flex:1;min-width:0">
        <div style="font-weight:700;font-size:15px;margin-bottom:4px">${title}</div>
        <div style="font-size:13px;line-height:1.45;color:#cbd5e1">${body}</div>
        <div style="display:flex;gap:8px;margin-top:12px">
          <button data-action="open" style="border:0;background:#2563eb;color:#fff;font-weight:600;font-size:13px;padding:8px 12px;border-radius:8px;cursor:pointer">Open</button>
          <button data-action="dismiss" style="border:0;background:#1e293b;color:#e2e8f0;font-weight:600;font-size:13px;padding:8px 12px;border-radius:8px;cursor:pointer">Dismiss</button>
        </div>
      </div>
      <button data-action="dismiss" aria-label="Close" style="border:0;background:transparent;color:#94a3b8;font-size:18px;cursor:pointer;line-height:1">×</button>
    </div>
  `;

  wrap.addEventListener("click", (e) => {
    const action = e.target?.getAttribute?.("data-action");
    if (action === "open") {
      window.location.assign(url);
      wrap.remove();
    } else if (action === "dismiss") {
      wrap.remove();
    }
  });

  document.body.appendChild(wrap);
  playReminderChime();
}

function reminderCopy(user, hasPlan) {
  const url = hasPlan ? "/task-planner" : worklogPathForRole(user?.role);
  const body = hasPlan
    ? "Please update today's planned tasks."
    : "No plan for today — please save your work log.";
  return { url, body, title: "Time Sheet" };
}

async function showDesktopNotification(title, body, url, hasPlan) {
  const allowed = await ensurePermission();
  if (!allowed) {
    console.warn("[plannerReminder] desktop skipped — permission not granted");
    return false;
  }

  // Unique tag so Windows/Chrome treats it as a fresh banner
  const tag = `planner-daily-reminder-${Date.now()}`;
  const options = {
    body,
    tag,
    renotify: true,
    requireInteraction: true,
    silent: false,
    icon: "/vite.svg",
    badge: "/vite.svg",
    data: { url, hasPlan },
  };

  try {
    const reg = await getRegistration();
    if (reg) {
      await navigator.serviceWorker.ready;
      // Ask SW to show — more reliable than page Notification when tab is open
      const worker = reg.active || reg.waiting || reg.installing;
      if (worker) {
        worker.postMessage({
          type: "SHOW_NOW",
          payload: { hasPlan, url, title, body, tag },
        });
      }
      if (reg.showNotification) {
        await reg.showNotification(title, options);
        console.info("[plannerReminder] SW showNotification ok", { tag });
        return true;
      }
    }
  } catch (err) {
    console.warn("[plannerReminder] SW notification failed", err);
  }

  try {
    const n = new Notification(title, options);
    n.onclick = () => {
      window.focus();
      window.location.assign(url);
      n.close();
    };
    console.info("[plannerReminder] page Notification ok", { tag });
    return true;
  } catch (err) {
    console.warn("[plannerReminder] Notification() failed", err);
    return false;
  }
}

async function showReminder(user, hasPlan, { desktop = true, banner = true } = {}) {
  const { url, body, title } = reminderCopy(user, hasPlan);
  const hidden = typeof document !== "undefined" && document.visibilityState === "hidden";

  // OS notification is what other Chrome tabs / other apps can see.
  // Prefer desktop when this tab is in the background.
  let desktopShown = false;
  if (desktop || hidden) {
    desktopShown = await showDesktopNotification(title, body, url, hasPlan);
  }

  // In-app card only helps on this project tab
  if (banner && !hidden) {
    showInAppBanner(title, body, url);
  } else if (banner && hidden && !desktopShown) {
    // Fallback if permission blocked — banner waits until user returns
    showInAppBanner(title, body, url);
  }

  console.info("[plannerReminder] fired", {
    hasPlan,
    body,
    desktopShown,
    hidden,
    permission: typeof Notification !== "undefined" ? Notification.permission : "n/a",
    visibility: document.visibilityState,
    tab: tabId(),
  });
}

async function fireReminder(user) {
  const activeUser = user || window[USER_KEY];
  if (!activeUser?.emp_code) {
    console.warn("[plannerReminder] fire skipped — no user");
    return;
  }

  if (!tryClaimFireSlot()) {
    console.info("[plannerReminder] already fired today — skip");
    return;
  }

  const count = await countTodayPlannedTasks(activeUser);
  const hasPlan = count > 0;
  await syncPlannerPlanFlag({ hasPlan });
  await showReminder(activeUser, hasPlan, { desktop: true });

  getChannel()?.postMessage({
    type: "REMINDER_SHOWN",
    today: localYmd(),
    hasPlan,
  });
}

function clearPageTimer() {
  const id = window[TIMER_KEY];
  if (id) {
    clearTimeout(id);
    window[TIMER_KEY] = null;
  }
}


function postScheduleToSw(payload) {
  getRegistration()
    .then(async (reg) => {
      if (!reg) return;
      await navigator.serviceWorker.ready;
      const worker = reg.active || reg.waiting || reg.installing;
      worker?.postMessage({ type: "SCHEDULE", payload });
    })
    .catch(() => {});
}

function schedulePageAndSw(user) {
  clearPageTimer();
  window[USER_KEY] = user;

  if (!isLeader()) {
    console.info("[plannerReminder] follower tab — leader owns the timer");
    return;
  }

  const delayMs = msUntilNextReminder();
  const today = localYmd();
  const meta = readMeta();
  const hasPlan = meta.planDate === today ? Boolean(meta.hasPlan) : false;
  const fireAt = new Date(Date.now() + delayMs);

  window[TIMER_KEY] = setTimeout(() => {
    window[TIMER_KEY] = null;
    if (!isLeader()) {
      console.info("[plannerReminder] lost leadership before fire");
      return;
    }
    fireReminder(user)
      .catch((err) => console.warn("[plannerReminder] fire error", err))
      .finally(() => {
        if (window[USER_KEY]) schedulePageAndSw(window[USER_KEY]);
      });
  }, delayMs);

  postScheduleToSw({
    delayMs,
    fireAt: fireAt.getTime(),
    today,
    hasPlan,
    planUrl: "/task-planner",
    worklogUrl: worklogPathForRole(user?.role),
  });

  console.info(
    `[plannerReminder] scheduled for ${fireAt.toLocaleTimeString()} (in ${Math.round(delayMs / 1000)}s) ${SCHEDULE_VERSION} leader=${tabId()}`
  );
}

function armReminder(user) {
  window[USER_KEY] = user;
  claimLeadership();

  const now = new Date();
  const todayTarget = new Date();
  todayTarget.setHours(REMINDER_HOUR, REMINDER_MINUTE, 0, 0);
  const latest = readMeta();
  const alreadyFiredToday =
    latest.lastNotifiedDate === localYmd() &&
    latest.scheduleVersion === SCHEDULE_VERSION;

  if (now >= todayTarget && !alreadyFiredToday) {
    fireReminder(user)
      .catch((err) => console.warn("[plannerReminder] catch-up error", err))
      .finally(() => schedulePageAndSw(user));
  } else {
    schedulePageAndSw(user);
  }
}

function bindMultiTabHandlers() {
  if (window.__plannerReminderMultiBound) return;
  window.__plannerReminderMultiBound = true;

  const onBecomeActive = () => {
    const u = window[USER_KEY];
    if (!u?.emp_code) return;
    if (document.visibilityState && document.visibilityState !== "visible") return;
    claimLeadership();

    // Catch-up if reminder was missed while this tab was backgrounded
    const now = new Date();
    const todayTarget = new Date();
    todayTarget.setHours(REMINDER_HOUR, REMINDER_MINUTE, 0, 0);
    const latest = readMeta();
    const already =
      latest.lastNotifiedDate === localYmd() &&
      latest.scheduleVersion === SCHEDULE_VERSION;
    if (now >= todayTarget && !already) {
      fireReminder(u)
        .catch((err) => console.warn("[plannerReminder] catch-up on focus", err))
        .finally(() => schedulePageAndSw(u));
      return;
    }
    schedulePageAndSw(u);
  };

  const onGoBackground = () => {
    const u = window[USER_KEY];
    if (!u?.emp_code) return;
    // Re-arm SW immediately before Chrome freezes this tab's timers
    const delayMs = msUntilNextReminder();
    const meta = readMeta();
    const today = localYmd();
    postScheduleToSw({
      delayMs,
      fireAt: Date.now() + delayMs,
      today,
      hasPlan: meta.planDate === today ? Boolean(meta.hasPlan) : false,
      planUrl: "/task-planner",
      worklogUrl: worklogPathForRole(u?.role),
    });
    console.info("[plannerReminder] background — SW re-armed for OS notification");
  };

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") onBecomeActive();
    else onGoBackground();
  });
  window.addEventListener("focus", onBecomeActive);
  window.addEventListener("pagehide", onGoBackground);
  window.addEventListener("blur", () => {
    if (document.visibilityState === "hidden") onGoBackground();
  });

  window[HEARTBEAT_KEY] = setInterval(() => {
    if (!window[USER_KEY]) return;
    refreshLeadershipHeartbeat();
    if (isLeader() && !window[TIMER_KEY]) {
      schedulePageAndSw(window[USER_KEY]);
    }
  }, 5000);

  const channel = getChannel();
  if (channel) {
    channel.onmessage = (event) => {
      const data = event.data || {};
      if (data.type === "REMINDER_SHOWN") {
        writeMeta({
          lastNotifiedDate: data.today || localYmd(),
          scheduleVersion: SCHEDULE_VERSION,
        });
        const u = window[USER_KEY];
        if (u) {
          const { url, body, title } = reminderCopy(u, Boolean(data.hasPlan));
          showInAppBanner(title, body, url);
          clearPageTimer();
          schedulePageAndSw(u);
        }
      }
    };
  }

  if (navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener("message", (event) => {
      if (event.data?.type !== "REMINDER_FIRED") return;
      const today = event.data.today || localYmd();
      const u = window[USER_KEY];
      const already =
        readMeta().lastNotifiedDate === today &&
        readMeta().scheduleVersion === SCHEDULE_VERSION;

      if (!already && tryClaimFireSlot()) {
        const meta = readMeta();
        const hasPlan =
          event.data.hasPlan != null
            ? Boolean(event.data.hasPlan)
            : meta.planDate === today
              ? Boolean(meta.hasPlan)
              : false;
        // SW already showed the OS notification — banner only on open project tabs
        if (u) {
          showReminder(u, hasPlan, { desktop: false, banner: true }).catch(() => {});
        }
        getChannel()?.postMessage({ type: "REMINDER_SHOWN", today, hasPlan });
      } else if (already) {
        writeMeta({ lastNotifiedDate: today, scheduleVersion: SCHEDULE_VERSION });
      }

      if (u && isLeader()) schedulePageAndSw(u);
    });
  }

  window.addEventListener("storage", (event) => {
    if (event.key !== LEADER_KEY) return;
    const u = window[USER_KEY];
    if (!u) return;
    if (!isLeader()) {
      clearPageTimer();
      console.info("[plannerReminder] another tab is leader — timer released");
    }
  });
}

export async function initPlannerReminder(user) {
  if (!user?.emp_code) return;

  window[USER_KEY] = user;
  bindMultiTabHandlers();

  const meta = readMeta();
  if (meta.scheduleVersion !== SCHEDULE_VERSION) {
    writeMeta({
      scheduleVersion: SCHEDULE_VERSION,
      lastNotifiedDate: null,
    });
  }

  armReminder(user);

  ensurePermission().then((allowed) => {
    if (!allowed) {
      console.warn(
        "[plannerReminder] desktop notifications not granted — in-app card will still show"
      );
    }
  });
  getRegistration().catch(() => { });

  countTodayPlannedTasks(user)
    .then((count) => syncPlannerPlanFlag({ hasPlan: count > 0 }))
    .catch(() => { });
}

export function stopPlannerReminder() {
  clearPageTimer();
  window[USER_KEY] = null;
  document.getElementById(BANNER_ID)?.remove();
  const leader = readLeader();
  if (leader?.id === tabId()) {
    localStorage.removeItem(LEADER_KEY);
  }
}
