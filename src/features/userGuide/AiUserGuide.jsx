/**
 * REMOVABLE — aimantra agent
 * Delete <AiUserGuide /> from Layout.jsx + this folder to remove.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import { AnimatePresence, motion } from "framer-motion";
import {
  X,
  Loader2,
  Minimize2,
  Maximize2,
  Expand,
  Shrink,
  EyeOff,
  RotateCcw,
  FileBarChart2,
  History,
  Table2,
  UserRound,
  FolderKanban,
  CalendarRange,
  CalendarDays,
  MapPin,
  PanelRightOpen,
  ArrowUp,
  Sparkles,
  Command,
  Square,
} from "lucide-react";
import {
  GUIDE_STORAGE_DISABLED,
  resolvePageGuide,
} from "./pageGuides";
import {
  parseUserMessage,
  runAgent,
  rangeLastWeek,
  rangeThisWeek,
  rangeThisMonth,
  rangeLastMonth,
  rangeLast7Days,
  rangeOneDay,
  listRecentWeeks,
  toYmd,
} from "./guideAgent";
import ReportDoc from "./ReportDoc";
import "./aimantra.css";
import {
  PROJECT_TYPE_SOURCE_IDS,
  PROJECT_SOURCE_IDS,
  isAimantraOnlyUser,
  getDefaultProjectTypeFilter,
  getVisibleProjectTypeFilterOptions,
} from "../../constants/projectSources";

const LOADING_LINES = [
  "Thinking",
  "Reading project data",
  "Analyzing worklogs",
  "Drafting report",
  "Almost done",
];

function readDisabled() {
  try {
    return localStorage.getItem(GUIDE_STORAGE_DISABLED) === "1";
  } catch {
    return false;
  }
}

function TextBubble({ lines, large }) {
  return (
    <div className={`aimantra-assistant space-y-2 ${large ? "text-[15px]" : "text-[13.5px]"}`}>
      {(lines || []).map((line, i) => {
        if (!line) return <div key={i} className="h-2" />;
        const parts = String(line).split(/(\*\*[^*]+\*\*)/g);
        return (
          <p key={i} className="leading-[1.65] text-zinc-300">
            {parts.map((p, j) =>
              p.startsWith("**") && p.endsWith("**") ? (
                <strong key={j} className="font-semibold text-zinc-50">
                  {p.slice(2, -2)}
                </strong>
              ) : (
                <span key={j}>{p}</span>
              )
            )}
          </p>
        );
      })}
    </div>
  );
}

function AgentMark({ size = 36, spin = false }) {
  return (
    <span className="relative inline-flex" style={{ width: size, height: size }}>
      <span
        className={`absolute inset-0 rounded-full p-[1.5px] ${spin ? "aimantra-mark" : ""}`}
        style={
          spin
            ? undefined
            : {
                background: "linear-gradient(135deg, #2dd4bf, #38bdf8 50%, #818cf8)",
              }
        }
      >
        <span className="aimantra-mark-inner flex h-full w-full items-center justify-center rounded-full">
          <Sparkles size={size * 0.38} className="text-teal-300" strokeWidth={2.2} />
        </span>
      </span>
    </span>
  );
}

function IconBtn({ title, onClick, children, active }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`rounded-lg p-2 transition ${
        active ? "bg-white/10 text-white" : "text-zinc-500 hover:bg-white/5 hover:text-zinc-200"
      }`}
    >
      {children}
    </button>
  );
}

function buildActions(customRange, singleDayRange) {
  const fallback = customRange || rangeLastWeek();
  const dayRange = singleDayRange || rangeOneDay();
  return [
    {
      id: "weekly",
      label: "Weekly report",
      hint: "Pick a week, respects project-type filter",
      icon: FileBarChart2,
      group: "reports",
      pickWeek: true,
      userText: "Generate weekly report",
    },
    {
      id: "thisweek",
      label: "This week",
      hint: "All projects to date",
      icon: CalendarDays,
      group: "reports",
      intent: () => ({ type: "all_projects_report", dateRange: rangeThisWeek() }),
      userText: "Generate all-projects report for this week",
    },
    {
      id: "month",
      label: "This month",
      hint: "Month-to-date summary",
      icon: CalendarRange,
      group: "reports",
      intent: () => ({ type: "all_projects_report", dateRange: rangeThisMonth() }),
      userText: "Generate all-projects report for this month",
    },
    {
      id: "lastmonth",
      label: "Last month",
      hint: "Full previous month",
      icon: CalendarRange,
      group: "reports",
      intent: () => ({ type: "all_projects_report", dateRange: rangeLastMonth() }),
      userText: "Generate all-projects report for last month",
    },
    {
      id: "7days",
      label: "Last 7 days",
      hint: "Rolling window",
      icon: CalendarDays,
      group: "reports",
      intent: () => ({ type: "all_projects_report", dateRange: rangeLast7Days() }),
      userText: "Generate all-projects report for last 7 days",
    },
    {
      id: "custom",
      label: "Custom dates",
      hint: "Uses range below",
      icon: CalendarRange,
      group: "reports",
      intent: () => ({
        type: "all_projects_report",
        dateRange: {
          start_date: fallback.start_date,
          end_date: fallback.end_date,
          label: `${fallback.start_date} → ${fallback.end_date}`,
        },
      }),
      userText: `Generate all-projects report from ${fallback.start_date} to ${fallback.end_date}`,
    },
    {
      id: "history",
      label: "Employee history",
      hint: "Date, emp, project, hours",
      icon: History,
      group: "reports",
      intent: () => ({ type: "employee_history_report", dateRange: rangeLastWeek() }),
      userText: "Generate employee engagement history for last week",
    },
    {
      id: "historyday",
      label: "History (one day)",
      hint: dayRange.label,
      icon: History,
      group: "reports",
      intent: () => ({
        type: "employee_history_report",
        dateRange: dayRange,
      }),
      userText: `Generate employee engagement history for ${dayRange.start_date}`,
    },
    {
      id: "historycustom",
      label: "History (range)",
      hint: "Uses range below",
      icon: History,
      group: "reports",
      intent: () => ({
        type: "employee_history_report",
        dateRange: {
          start_date: fallback.start_date,
          end_date: fallback.end_date,
          label: `${fallback.start_date} → ${fallback.end_date}`,
        },
      }),
      userText: `Generate employee engagement history from ${fallback.start_date} to ${fallback.end_date}`,
    },
    {
      id: "roster",
      label: "Daily sheet",
      hint: "Date × employees like Excel",
      icon: Table2,
      group: "reports",
      intent: () => ({ type: "employee_roster_report", dateRange: rangeLastWeek() }),
      userText: "Generate daily engagement sheet for last week",
    },
    {
      id: "rosterday",
      label: "Sheet (one day)",
      hint: dayRange.label,
      icon: Table2,
      group: "reports",
      intent: () => ({
        type: "employee_roster_report",
        dateRange: dayRange,
      }),
      userText: `Generate daily engagement sheet for ${dayRange.start_date}`,
    },
    {
      id: "rostercustom",
      label: "Sheet (range)",
      hint: "Uses range below",
      icon: Table2,
      group: "reports",
      intent: () => ({
        type: "employee_roster_report",
        dateRange: {
          start_date: fallback.start_date,
          end_date: fallback.end_date,
          label: `${fallback.start_date} → ${fallback.end_date}`,
        },
      }),
      userText: `Generate daily engagement sheet from ${fallback.start_date} to ${fallback.end_date}`,
    },
    {
      id: "one",
      label: "One project",
      hint: "Needs project code",
      icon: FolderKanban,
      group: "lookup",
      ask: {
        type: "await_project_code",
        resume: "project_report",
        dateRange: fallback,
        prompt: `Type the project code (e.g. D1342). Period: ${fallback.start_date} → ${fallback.end_date}.`,
      },
      userText: "I want a single project report",
    },
    {
      id: "emp",
      label: "Employee log",
      hint: "Needs emp code",
      icon: UserRound,
      group: "lookup",
      ask: {
        type: "await_employee_code",
        resume: "employee",
        dateRange: fallback,
        prompt: `Type the employee code (e.g. EMP001), or say me. Period: ${fallback.start_date} → ${fallback.end_date}.`,
      },
      userText: "I want an employee worklog",
    },
  ];
}

export default function AiUserGuide() {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useSelector((state) => state.auth?.user);
  const pageGuide = resolvePageGuide(location.pathname, user?.role || "USER");

  const [disabled, setDisabled] = useState(readDisabled);
  const [open, setOpen] = useState(false);
  const [fullPage, setFullPage] = useState(false);
  const [tall, setTall] = useState(true);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [messages, setMessages] = useState([]);
  const [pending, setPending] = useState(null);
  const [activeDocId, setActiveDocId] = useState(null);
  const [customStart, setCustomStart] = useState(() => rangeLastWeek().start_date);
  const [customEnd, setCustomEnd] = useState(() => rangeLastWeek().end_date);
  const [singleDay, setSingleDay] = useState(() => toYmd(new Date()));
  const [filterProjectType, setFilterProjectType] = useState(() => getDefaultProjectTypeFilter());
  const [showTools, setShowTools] = useState(true);
  const [rangeError, setRangeError] = useState("");
  const [dayError, setDayError] = useState("");
  const [weekPickerOpen, setWeekPickerOpen] = useState(false);
  const [empReportDept, setEmpReportDept] = useState("all");
  const [empReportCode, setEmpReportCode] = useState("");
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const msgId = useRef(0);
  const runIdRef = useRef(0);
  const weekOptions = useMemo(() => listRecentWeeks(8), []);

  const todayYmd = toYmd(new Date());
  const customRangeValid = Boolean(
    customStart && customEnd && customStart <= customEnd && customEnd <= todayYmd
  );
  const singleDayValid = Boolean(singleDay && singleDay <= todayYmd);

  const onCustomStartChange = (value) => {
    setCustomStart(value);
    if (value && value > todayYmd) {
      setRangeError("Date cannot be after today.");
      return;
    }
    if (value && customEnd && value > customEnd) {
      setRangeError("From date must be on or before To date.");
      return;
    }
    setRangeError("");
  };

  const onCustomEndChange = (value) => {
    setCustomEnd(value);
    if (value && value > todayYmd) {
      setRangeError("Date cannot be after today.");
      return;
    }
    if (value && customStart && value < customStart) {
      setRangeError("To date must be on or after From date.");
      return;
    }
    setRangeError("");
  };

  const onSingleDayChange = (value) => {
    setSingleDay(value);
    if (value && value > todayYmd) {
      setDayError("Date cannot be after today.");
      return;
    }
    setDayError("");
    if (value && value <= todayYmd) {
      setCustomStart(value);
      setCustomEnd(value);
      setRangeError("");
    }
  };

  const applyDateRangeToPickers = (range) => {
    if (!range?.start_date || !range?.end_date) return;
    setCustomStart(range.start_date);
    setCustomEnd(range.end_date);
    if (range.start_date === range.end_date) setSingleDay(range.start_date);
    setRangeError("");
  };

  const pickedDayRange = () => ({
    start_date: singleDay,
    end_date: singleDay,
    label: singleDay,
  });

  const pickedCustomRange = () => ({
    start_date: customStart,
    end_date: customEnd,
    label: `${customStart} → ${customEnd}`,
  });

  const runPickedDay = (type, label) => {
    if (!singleDayValid) {
      setDayError("Choose a date up to today.");
      return;
    }
    const dateRange = pickedDayRange();
    onAction({
      intent: () => ({ type, dateRange }),
      userText: `${label} for ${dateRange.start_date}`,
    });
  };

  const runEmployeeReportFromPanel = () => {
    if (loading) return;
    if (!customRangeValid) {
      setRangeError("From date must be on or before To date.");
      return;
    }
    const dateRange = pickedCustomRange();
    const empCode = empReportCode.trim();
    const sourceId = empReportDept === "all" ? undefined : PROJECT_TYPE_SOURCE_IDS[empReportDept];
    const deptLabel =
      empReportDept === "all"
        ? "All departments"
        : getVisibleProjectTypeFilterOptions().find((o) => o.value === empReportDept)?.label || empReportDept;
    const who = empCode ? `employee ${empCode}` : "all employees";
    executeIntent(
      {
        type: "employee_history_report",
        dateRange,
        source_id: sourceId,
        sourceLocked: true,
        ...(empCode ? { emp_code: empCode } : {}),
      },
      `Employee report — ${who} · ${deptLabel} · ${dateRange.start_date} to ${dateRange.end_date}`
    );
  };

  const runPickedRange = (type, label) => {
    if (!customRangeValid) {
      setRangeError("From date must be on or before To date.");
      return;
    }
    const dateRange = pickedCustomRange();
    onAction({
      intent: () => ({ type, dateRange }),
      userText: `${label} from ${dateRange.start_date} to ${dateRange.end_date}`,
    });
  };

  const customRange = useMemo(
    () => ({
      start_date: customStart || todayYmd,
      end_date: customEnd || todayYmd,
      label: "Custom range",
    }),
    [customStart, customEnd, todayYmd]
  );

  const singleDayRange = useMemo(() => rangeOneDay(singleDay || todayYmd), [singleDay, todayYmd]);

  const selectedSourceId = PROJECT_TYPE_SOURCE_IDS[filterProjectType] || null;
  const withSource = useCallback(
    (intent) => {
      if (!intent) return intent;
      if (isAimantraOnlyUser()) {
        if (filterProjectType === "project coordination") {
          return { ...intent, source_id: PROJECT_SOURCE_IDS.PROJECT_COORDINATION };
        }
        if (filterProjectType === "all") return { ...intent, source_id: undefined };
        return { ...intent, source_id: PROJECT_SOURCE_IDS.AIMANTRA };
      }
      if (filterProjectType === "all" || !selectedSourceId) {
        const rest = { ...intent };
        delete rest.source_id;
        return rest;
      }
      return { ...intent, source_id: selectedSourceId };
    },
    [filterProjectType, selectedSourceId]
  );

  const applyReportSource = useCallback(
    (intent) => {
      if (intent?.sourceLocked) return intent;
      if (
        intent?.type === "all_projects_report" ||
        intent?.type === "employee_history_report" ||
        intent?.type === "employee_roster_report"
      ) {
        return withSource(intent);
      }
      return intent;
    },
    [withSource]
  );

  const ACTIONS = useMemo(
    () => buildActions(customRange, singleDayRange),
    [customRange, singleDayRange]
  );
  const firstName = user?.name ? String(user.name).split(" ")[0] : "";
  const isFresh = messages.length <= 1 && !loading;

  const docs = useMemo(
    () =>
      messages.filter(
        (m) =>
          m.role === "assistant" &&
          (m.kind === "weekly_timelog" ||
            m.kind === "employee_history" ||
            m.kind === "employee_roster" ||
            m.kind === "document")
      ),
    [messages]
  );

  const activeDoc = useMemo(() => {
    if (!docs.length) return null;
    if (activeDocId != null) {
      const hit = docs.find((d) => d.id === activeDocId);
      if (hit) return hit;
    }
    return docs[docs.length - 1];
  }, [docs, activeDocId]);

  const scrollBottom = () => {
    requestAnimationFrame(() => {
      if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
    });
  };

  const resetFilters = useCallback(() => {
    const last = rangeLastWeek();
    setFilterProjectType(getDefaultProjectTypeFilter());
    setCustomStart(last.start_date);
    setCustomEnd(last.end_date);
    setSingleDay(toYmd(new Date()));
    setRangeError("");
    setDayError("");
    setWeekPickerOpen(false);
    setEmpReportDept("all");
    setEmpReportCode("");
    setQuery("");
  }, []);

  const seedWelcome = useCallback(() => {
    setPending(null);
    setActiveDocId(null);
    setWeekPickerOpen(false);
    setMessages([
      {
        id: `m-${++msgId.current}`,
        role: "assistant",
        kind: "welcome",
        title: firstName ? `Hi ${firstName}` : "Hello",
        lines: [
          "I’m **aimantra** — an AI agent for project reports, worklogs, and planning.",
          "Ask anything, or start with a skill.",
        ],
        showActions: true,
      },
    ]);
  }, [firstName]);

  const newChat = useCallback(() => {
    runIdRef.current += 1;
    setLoading(false);
    resetFilters();
    seedWelcome();
  }, [resetFilters, seedWelcome]);

  const clearAllData = useCallback(() => {
    runIdRef.current += 1;
    setLoading(false);
    setPending(null);
    setActiveDocId(null);
    setWeekPickerOpen(false);
    setMessages([]);
    resetFilters();
  }, [resetFilters]);

  useEffect(() => {
    if (!disabled && messages.length === 0) seedWelcome();
  }, [disabled, messages.length, seedWelcome]);

  useEffect(() => {
    if (disabled) return undefined;
    const t = window.setTimeout(() => setOpen(true), 8000);
    return () => window.clearTimeout(t);
  }, [disabled]);

  useEffect(() => {
    scrollBottom();
  }, [messages, loading, open, fullPage, loadingStep]);

  useEffect(() => {
    if (!loading) {
      setLoadingStep(0);
      return undefined;
    }
    const t = window.setInterval(() => {
      setLoadingStep((s) => (s + 1) % LOADING_LINES.length);
    }, 1200);
    return () => window.clearInterval(t);
  }, [loading]);

  useEffect(() => {
    if (!open || disabled) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape" && fullPage) {
        e.preventDefault();
        setFullPage(false);
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "e") {
        e.preventDefault();
        setFullPage((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, disabled, fullPage]);

  useEffect(() => {
    if (!fullPage || !open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [fullPage, open]);

  const openPanel = () => {
    if (disabled) {
      try {
        localStorage.removeItem(GUIDE_STORAGE_DISABLED);
      } catch {
        /* ignore */
      }
      setDisabled(false);
      seedWelcome();
    }
    setOpen(true);
    setTimeout(() => inputRef.current?.focus(), 80);
  };

  const closePanel = () => {
    clearAllData();
    setOpen(false);
    setFullPage(false);
  };

  const disableForever = () => {
    try {
      localStorage.setItem(GUIDE_STORAGE_DISABLED, "1");
    } catch {
      /* ignore */
    }
    setDisabled(true);
    setOpen(false);
    setFullPage(false);
  };

  const stopGeneration = () => {
    runIdRef.current += 1;
    setLoading(false);
    setMessages((prev) => [
      ...prev,
      {
        id: `m-${++msgId.current}`,
        role: "assistant",
        kind: "text",
        title: "Stopped",
        lines: ["Report generation was stopped."],
        showActions: true,
      },
    ]);
  };

  const executeIntent = async (intent, userText) => {
    if (loading) return;
    setOpen(true);
    setWeekPickerOpen(false);
    const runId = ++runIdRef.current;
    setLoading(true);
    if (userText) {
      setMessages((prev) => [
        ...prev,
        { id: `m-${++msgId.current}`, role: "user", text: userText },
      ]);
    }

    try {
      const scoped = applyReportSource(intent);
      const result = await runAgent(user, scoped);
      if (runId !== runIdRef.current) return;
      if (result.navigateTo) navigate(result.navigateTo);
      if (result.pending) setPending(result.pending);
      else setPending(null);

      const entryId = `m-${++msgId.current}`;
      setMessages((prev) => [
        ...prev,
        {
          id: entryId,
          role: "assistant",
          ...result,
          showActions:
            result.kind === "text" &&
            /help|how can|welcome|hi /i.test(String(result.title || "")),
        },
      ]);

      if (
        result.kind === "weekly_timelog" ||
        result.kind === "employee_history" ||
        result.kind === "employee_roster" ||
        result.kind === "document"
      ) {
        setActiveDocId(entryId);
      }
    } catch (err) {
      if (runId !== runIdRef.current) return;
      const msg =
        err?.response?.data?.detail ||
        err?.message ||
        (typeof err === "string" ? err : "Something went wrong while fetching data.");
      setMessages((prev) => [
        ...prev,
        {
          id: `m-${++msgId.current}`,
          role: "assistant",
          kind: "text",
          title: "Couldn't complete that",
          lines: [String(msg), "Try again, or pick another skill."],
          showActions: true,
        },
      ]);
      setPending(null);
    } finally {
      if (runId === runIdRef.current) setLoading(false);
    }
  };

  const runWeeklyForWeek = (week) => {
    const dateRange = {
      start_date: week.start_date,
      end_date: week.end_date,
      label: week.label,
    };
    applyDateRangeToPickers(dateRange);
    const typeHint =
      filterProjectType !== "all"
        ? ` (${getVisibleProjectTypeFilterOptions().find((o) => o.value === filterProjectType)?.label || filterProjectType})`
        : "";
    executeIntent(
      applyReportSource({ type: "all_projects_report", dateRange }),
      `Generate weekly report for ${week.label}${typeHint}`
    );
  };

  const onAction = async (action) => {
    if (action.pickWeek) {
      setOpen(true);
      setWeekPickerOpen(true);
      setMessages((prev) => [
        ...prev,
        { id: `m-${++msgId.current}`, role: "user", text: action.userText || "Generate weekly report" },
        {
          id: `m-${++msgId.current}`,
          role: "assistant",
          kind: "text",
          title: "Select a week",
          lines: [
            filterProjectType !== "all"
              ? `Project type filter: **${getVisibleProjectTypeFilterOptions().find((o) => o.value === filterProjectType)?.label || filterProjectType}**. Pick a week below.`
              : "Pick a week below to generate the weekly report.",
          ],
        },
      ]);
      return;
    }
    if (action.ask) {
      setMessages((prev) => [
        ...prev,
        { id: `m-${++msgId.current}`, role: "user", text: action.userText },
        {
          id: `m-${++msgId.current}`,
          role: "assistant",
          kind: "text",
          title: "Need one more detail",
          lines: [action.ask.prompt],
        },
      ]);
      setPending({
        type: action.ask.type,
        resume: action.ask.resume,
        dateRange: action.ask.dateRange,
        source_id: selectedSourceId || undefined,
      });
      setOpen(true);
      setTimeout(() => inputRef.current?.focus(), 80);
      return;
    }
    const intent = action.intent();
    applyDateRangeToPickers(intent.dateRange);
    await executeIntent(applyReportSource(intent), action.userText);
  };

  const onSend = async (raw) => {
    const text = (raw ?? query).trim();
    if (!text || loading) return;
    setQuery("");
    if (inputRef.current) inputRef.current.style.height = "auto";
    const intent = parseUserMessage(text, user, pending);
    applyDateRangeToPickers(intent.dateRange);
    await executeIntent(applyReportSource(intent), text);
  };

  const goPage = (path) => {
    navigate(path);
    if (!fullPage) setOpen(false);
  };

  const SkillCard = ({ action }) => {
    const Icon = action.icon;
    return (
      <motion.button
        type="button"
        whileHover={{ y: -1 }}
        whileTap={{ scale: 0.985 }}
        disabled={loading}
        onClick={() => onAction(action)}
        className="aimantra-card group flex items-start gap-3 rounded-2xl px-3.5 py-3 text-left disabled:opacity-50"
      >
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-400/10 text-teal-300 ring-1 ring-teal-400/15 transition group-hover:bg-teal-400/15">
          <Icon size={16} />
        </span>
        <span className="min-w-0">
          <span className="block text-[13px] font-medium text-zinc-100">{action.label}</span>
          <span className="mt-0.5 block text-[11px] leading-snug text-zinc-500">{action.hint}</span>
        </span>
      </motion.button>
    );
  };

  const shellClass = `aimantra-shell ${
    fullPage
      ? "fixed inset-0 z-[80] flex flex-col overflow-hidden"
      : `fixed bottom-[5.25rem] right-5 z-[60] flex w-[min(96vw,440px)] flex-col overflow-hidden rounded-[1.5rem] border border-white/[0.08] shadow-[0_24px_80px_rgba(0,0,0,0.55)] ${
          tall ? "h-[min(86vh,740px)]" : "h-[min(70vh,540px)]"
        }`
  }`;

  const Header = (
    <header className={`relative shrink-0 ${fullPage ? "px-5 py-3.5" : "px-4 py-3"}`}>
      <div className="aimantra-noise" />
      <div className="absolute inset-x-0 bottom-0 h-px bg-white/[0.06]" />
      <div className="relative flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <AgentMark size={fullPage ? 38 : 34} spin={loading} />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="aimantra-brand truncate text-[15px] font-semibold text-white">
                aimantra
              </h2>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-zinc-400 ring-1 ring-white/[0.06]">
                <span className="aimantra-live-dot h-1.5 w-1.5 rounded-full bg-teal-400" />
                {loading ? "Thinking" : "Online"}
              </span>
            </div>
            <p className="truncate text-[11px] text-zinc-500">
              AI agent · {pageGuide.title}
            </p>
          </div>
        </div>
        <div className="flex items-center">
          <IconBtn title="New chat" onClick={newChat}>
            <RotateCcw size={15} />
          </IconBtn>
          {fullPage && (
            <IconBtn
              title={showTools ? "Hide tools" : "Show tools"}
              onClick={() => setShowTools((v) => !v)}
              active={showTools}
            >
              <PanelRightOpen size={15} />
            </IconBtn>
          )}
          {!fullPage && (
            <IconBtn title={tall ? "Compact" : "Taller"} onClick={() => setTall((v) => !v)}>
              {tall ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </IconBtn>
          )}
          <button
            type="button"
            onClick={() => setFullPage((v) => !v)}
            className="mx-1 inline-flex items-center gap-1.5 rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 ring-1 ring-white/[0.08] transition hover:bg-white/[0.07]"
            title={fullPage ? "Exit full page" : "Full page"}
          >
            {fullPage ? <Shrink size={13} /> : <Expand size={13} />}
            <span className="hidden sm:inline">{fullPage ? "Exit" : "Expand"}</span>
          </button>
          <IconBtn title="Close" onClick={closePanel}>
            <X size={15} />
          </IconBtn>
        </div>
      </div>
    </header>
  );

  const ToolsPanel = (
    <div className="flex flex-col gap-4 overflow-y-auto p-4">
      <div className="aimantra-card rounded-2xl p-3.5">
        <p className="mb-2.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
          Project type
        </p>
        <div className="flex flex-wrap gap-1.5">
          {getVisibleProjectTypeFilterOptions().map((opt) => {
            const active = filterProjectType === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setFilterProjectType(opt.value)}
                className={`rounded-full px-3 py-1.5 text-[11px] font-medium transition ${
                  active
                    ? "bg-teal-400 text-teal-950"
                    : "bg-white/[0.04] text-zinc-400 ring-1 ring-white/[0.08] hover:text-zinc-200"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="aimantra-card rounded-2xl p-3.5">
        <p className="mb-2.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
          Single day
        </p>
        <label className="block text-[11px] text-zinc-500">
          Date
          <input
            type="date"
            value={singleDay}
            max={todayYmd}
            onChange={(e) => onSingleDayChange(e.target.value)}
            className={`mt-1 w-full rounded-xl border bg-black/30 px-3 py-2 text-[12px] text-zinc-100 focus:outline-none [color-scheme:dark] ${
              dayError
                ? "border-rose-400/50 focus:border-rose-400/60"
                : "border-white/[0.08] focus:border-teal-400/40"
            }`}
          />
        </label>
        {dayError && (
          <p className="mt-2 text-[11px] font-medium text-rose-300">{dayError}</p>
        )}
        <button
          type="button"
          disabled={loading || !singleDayValid || Boolean(dayError)}
          onClick={() => runPickedDay("all_projects_report", "Generate all-projects report")}
          className="aimantra-send mt-3 w-full rounded-xl px-3 py-2.5 text-[12.5px] font-semibold disabled:opacity-40"
        >
          Run day report
        </button>
        <button
          type="button"
          disabled={loading || !singleDayValid || Boolean(dayError)}
          onClick={() => runPickedDay("employee_history_report", "Generate employee engagement history")}
          className="mt-2 w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-3 py-2.5 text-[12.5px] font-semibold text-zinc-100 disabled:opacity-40"
        >
          Run day history
        </button>
      </div>

      <div className="aimantra-card rounded-2xl p-3.5">
        <p className="mb-2.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
          Custom range
        </p>
        <div className="grid grid-cols-1 gap-2">
          <label className="block text-[11px] text-zinc-500">
            From
            <input
              type="date"
              value={customStart}
              max={todayYmd}
              onChange={(e) => onCustomStartChange(e.target.value)}
              className={`mt-1 w-full rounded-xl border bg-black/30 px-3 py-2 text-[12px] text-zinc-100 focus:outline-none [color-scheme:dark] ${
                rangeError
                  ? "border-rose-400/50 focus:border-rose-400/60"
                  : "border-white/[0.08] focus:border-teal-400/40"
              }`}
            />
          </label>
          <label className="block text-[11px] text-zinc-500">
            To
            <input
              type="date"
              value={customEnd}
              min={customStart || undefined}
              max={todayYmd}
              onChange={(e) => onCustomEndChange(e.target.value)}
              className={`mt-1 w-full rounded-xl border bg-black/30 px-3 py-2 text-[12px] text-zinc-100 focus:outline-none [color-scheme:dark] ${
                rangeError
                  ? "border-rose-400/50 focus:border-rose-400/60"
                  : "border-white/[0.08] focus:border-teal-400/40"
              }`}
            />
          </label>
        </div>
        {rangeError && (
          <p className="mt-2 text-[11px] font-medium text-rose-300">{rangeError}</p>
        )}
        <button
          type="button"
          disabled={loading || !customRangeValid || Boolean(rangeError)}
          onClick={() => runPickedRange("all_projects_report", "Generate all-projects report")}
          className="aimantra-send mt-3 w-full rounded-xl px-3 py-2.5 text-[12.5px] font-semibold disabled:opacity-40"
        >
          Run report
        </button>
      </div>

      <div className="aimantra-card rounded-2xl p-3.5">
        <p className="mb-2.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
          Employee report
        </p>
        <p className="mb-2 text-[10.5px] text-zinc-500">
          Uses the custom range above. Leave emp code empty for all employees.
        </p>
        <label className="block text-[11px] text-zinc-500">
          Department
          <select
            value={empReportDept}
            onChange={(e) => setEmpReportDept(e.target.value)}
            className="mt-1 w-full rounded-xl border border-white/[0.08] bg-black/30 px-3 py-2 text-[12px] text-zinc-100 focus:border-teal-400/40 focus:outline-none [color-scheme:dark]"
          >
            {getVisibleProjectTypeFilterOptions().map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.value === "all" ? "All departments" : opt.label}
              </option>
            ))}
          </select>
        </label>
        <label className="mt-2 block text-[11px] text-zinc-500">
          Emp code
          <input
            type="text"
            value={empReportCode}
            onChange={(e) => setEmpReportCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") runEmployeeReportFromPanel();
            }}
            placeholder="e.g. EMP001 (optional)"
            className="mt-1 w-full rounded-xl border border-white/[0.08] bg-black/30 px-3 py-2 text-[12px] text-zinc-100 placeholder:text-zinc-600 focus:border-teal-400/40 focus:outline-none"
          />
        </label>
        <button
          type="button"
          disabled={loading || !customRangeValid || Boolean(rangeError)}
          onClick={runEmployeeReportFromPanel}
          className="aimantra-send mt-3 w-full rounded-xl px-3 py-2.5 text-[12.5px] font-semibold disabled:opacity-40"
        >
          {empReportCode.trim() ? "Run employee report" : "Run all-employees report"}
        </button>
      </div>

      {weekPickerOpen && (
        <div className="aimantra-card rounded-2xl p-3.5 ring-1 ring-teal-400/30">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-teal-300">
              Select week
            </p>
            <button
              type="button"
              onClick={() => setWeekPickerOpen(false)}
              className="text-[11px] text-zinc-500 hover:text-zinc-200"
            >
              Cancel
            </button>
          </div>
          <div className="grid gap-1.5">
            {weekOptions.map((week) => (
              <button
                key={week.start_date}
                type="button"
                disabled={loading}
                onClick={() => runWeeklyForWeek(week)}
                className="rounded-xl bg-white/[0.04] px-3 py-2.5 text-left transition hover:bg-teal-400/10 disabled:opacity-40"
              >
                <span className="block text-[12.5px] font-medium text-zinc-100">{week.label}</span>
                <span className="mt-0.5 block text-[10px] text-zinc-500">{week.hint}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <p className="mb-2 px-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
          Skills
        </p>
        <div className="grid gap-2">
          {ACTIONS.filter(
            (a) =>
              a.id !== "custom" &&
              a.id !== "historyday" &&
              a.id !== "historycustom" &&
              a.id !== "rosterday" &&
              a.id !== "rostercustom"
          ).map((action) => (
            <SkillCard key={action.id} action={action} />
          ))}
        </div>
      </div>

      <div className="aimantra-card rounded-2xl p-3.5">
        <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
          <MapPin size={11} />
          Page context
        </p>
        <p className="text-[13px] font-medium text-zinc-100">{pageGuide.title}</p>
        <p className="mt-1 text-[12px] leading-relaxed text-zinc-500">{pageGuide.intro}</p>
        {(pageGuide.quickAsks || []).slice(0, 3).map((q) => (
          <button
            key={q.label}
            type="button"
            disabled={loading}
            onClick={() => onSend(q.query)}
            className="mt-2 block w-full rounded-xl bg-white/[0.03] px-3 py-2 text-left text-[12px] text-zinc-400 ring-1 ring-white/[0.05] transition hover:bg-white/[0.06] hover:text-zinc-200"
          >
            {q.label}
          </button>
        ))}
        {pageGuide.path && (
          <button
            type="button"
            onClick={() => goPage(pageGuide.path)}
            className="mt-2.5 text-[12px] font-medium text-teal-300 hover:underline"
          >
            Open {pageGuide.title} →
          </button>
        )}
      </div>
    </div>
  );

  const WelcomeHero = ({ message }) => (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className={`mx-auto flex w-full flex-col items-center text-center ${
        fullPage ? "max-w-xl py-10" : "py-6"
      }`}
    >
      <div className="aimantra-float mb-5">
        <AgentMark size={fullPage ? 72 : 56} spin />
      </div>
      <h3 className="aimantra-brand text-[22px] font-semibold tracking-tight text-white sm:text-[26px]">
        {message.title}
      </h3>
      <div className="mt-2 max-w-md">
        <TextBubble lines={message.lines} large={fullPage} />
      </div>
      <button
        type="button"
        onClick={() => setFullPage(true)}
        className="mt-5 inline-flex items-center gap-2 rounded-full bg-white/[0.04] px-4 py-2 text-[12px] font-medium text-zinc-300 ring-1 ring-white/[0.08] transition hover:bg-white/[0.07] hover:text-white"
      >
        <Expand size={13} />
        Open workspace
      </button>
      <div className={`mt-6 grid w-full gap-2 ${fullPage ? "grid-cols-2" : "grid-cols-1"}`}>
        {ACTIONS.filter(
          (a) =>
            a.group === "reports" &&
            a.id !== "custom" &&
            a.id !== "historyday" &&
            a.id !== "historycustom" &&
            a.id !== "rosterday" &&
            a.id !== "rostercustom"
        )
          .slice(0, fullPage ? 6 : 4)
          .map((action) => (
            <SkillCard key={action.id} action={action} />
          ))}
      </div>
    </motion.div>
  );

  const ChatStream = (
    <div
      ref={listRef}
      className={`relative flex-1 overflow-y-auto ${fullPage ? "px-6 py-4" : "px-3.5 py-3"}`}
    >
      <div className={`mx-auto space-y-5 ${fullPage ? "max-w-2xl" : ""}`}>
        {isFresh && messages[0]?.kind === "welcome" ? (
          <WelcomeHero message={messages[0]} />
        ) : (
          messages.map((m) =>
            m.role === "user" ? (
              <motion.div
                key={m.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex justify-end"
              >
                <div
                  className={`aimantra-user-bubble max-w-[88%] rounded-3xl rounded-br-lg px-4 py-2.5 text-zinc-100 ${
                    fullPage ? "text-[14.5px]" : "text-[13.5px]"
                  }`}
                >
                  {m.text}
                </div>
              </motion.div>
            ) : (
              <motion.div
                key={m.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex gap-3"
              >
                <div className="mt-1 shrink-0">
                  <AgentMark size={28} />
                </div>
                <div className="min-w-0 flex-1 space-y-3">
                  {m.kind === "weekly_timelog" ||
                  m.kind === "employee_history" ||
                  m.kind === "employee_roster" ||
                  m.kind === "document" ? (
                    fullPage ? (
                      <button
                        type="button"
                        onClick={() => setActiveDocId(m.id)}
                        className={`aimantra-card w-full rounded-2xl px-4 py-3.5 text-left ${
                          activeDoc?.id === m.id ? "border-teal-400/35 bg-teal-400/5" : ""
                        }`}
                      >
                        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-teal-300/90">
                          {m.kind === "document" ? "Document ready" : "Report ready"}
                        </p>
                        <p className="mt-1 text-[14px] font-medium text-white">{m.title}</p>
                        <p className="mt-0.5 text-[12px] text-zinc-500">
                          {m.periodLabel || m.subtitle || "Open in canvas →"}
                        </p>
                      </button>
                    ) : (
                      <div className="overflow-hidden rounded-2xl ring-1 ring-white/[0.08]">
                        <ReportDoc
                          doc={m}
                          compact
                          onOpenProject={(id) => {
                            navigate(`/projects/${id}`);
                            setOpen(false);
                          }}
                        />
                      </div>
                    )
                  ) : m.kind === "welcome" ? (
                    <div>
                      <p className="aimantra-brand mb-1 text-[15px] font-semibold text-white">
                        {m.title}
                      </p>
                      <TextBubble lines={m.lines} large={fullPage} />
                    </div>
                  ) : (
                    <div>
                      {m.title && (
                        <p className="mb-1.5 text-[12px] font-medium text-zinc-400">{m.title}</p>
                      )}
                      <TextBubble lines={m.lines} large={fullPage} />
                    </div>
                  )}

                  {m.showActions && !loading && m.kind !== "welcome" && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {ACTIONS.filter(
                        (a) =>
                          a.group === "reports" &&
                          a.id !== "custom" &&
                          a.id !== "historyday" &&
                          a.id !== "historycustom" &&
                          a.id !== "rosterday" &&
                          a.id !== "rostercustom"
                      )
                        .slice(0, 4)
                        .map((action) => (
                          <SkillCard key={`${m.id}-${action.id}`} action={action} />
                        ))}
                    </div>
                  )}
                </div>
              </motion.div>
            )
          )
        )}

        <AnimatePresence>
          {weekPickerOpen && !loading && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="aimantra-card rounded-2xl p-3.5 ring-1 ring-teal-400/30"
            >
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[12px] font-semibold text-teal-200">Select a week</p>
                <button
                  type="button"
                  onClick={() => setWeekPickerOpen(false)}
                  className="text-[11px] text-zinc-500 hover:text-zinc-200"
                >
                  Cancel
                </button>
              </div>
              <div className="grid max-h-56 gap-1.5 overflow-y-auto">
                {weekOptions.map((week) => (
                  <button
                    key={`chat-${week.start_date}`}
                    type="button"
                    onClick={() => runWeeklyForWeek(week)}
                    className="rounded-xl bg-white/[0.04] px-3 py-2 text-left transition hover:bg-teal-400/10"
                  >
                    <span className="block text-[12.5px] font-medium text-zinc-100">{week.label}</span>
                    <span className="mt-0.5 block text-[10px] text-zinc-500">{week.hint}</span>
                  </button>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {loading && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="flex gap-3"
            >
              <AgentMark size={28} spin />
              <div className="aimantra-thinking min-w-[220px] rounded-2xl px-4 py-3 ring-1 ring-white/[0.06]">
                <div className="flex items-center gap-2 text-[13px] text-zinc-300">
                  <Loader2 size={14} className="animate-spin text-teal-300" />
                  <AnimatePresence mode="wait">
                    <motion.span
                      key={loadingStep}
                      initial={{ opacity: 0, y: 3 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -3 }}
                      className="font-medium"
                    >
                      {LOADING_LINES[loadingStep]}
                    </motion.span>
                  </AnimatePresence>
                  <span className="text-zinc-500">…</span>
                </div>
                <button
                  type="button"
                  onClick={stopGeneration}
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-rose-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-rose-200 ring-1 ring-rose-400/25 transition hover:bg-rose-500/25"
                >
                  <Square size={10} fill="currentColor" />
                  Stop
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );

  const Composer = (
    <div className={`shrink-0 ${fullPage ? "px-6 pb-6 pt-2" : "px-3.5 pb-3.5 pt-1"}`}>
      <div className={`mx-auto ${fullPage ? "max-w-2xl" : ""}`}>
        {!fullPage && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {getVisibleProjectTypeFilterOptions().map((opt) => {
              const active = filterProjectType === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setFilterProjectType(opt.value)}
                  className={`rounded-full px-2.5 py-1 text-[10px] font-medium transition ${
                    active
                      ? "bg-teal-400 text-teal-950"
                      : "bg-white/[0.04] text-zinc-500 ring-1 ring-white/[0.08]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        )}

        {pending && (
          <p className="mb-2 rounded-xl bg-teal-400/10 px-3 py-2 text-[12px] text-teal-200 ring-1 ring-teal-400/20">
            Waiting for{" "}
            <strong>
              {pending.type === "await_employee_code" ? "employee code" : "project code"}
            </strong>
          </p>
        )}

        <form
          className="aimantra-composer flex items-end gap-2 rounded-[1.4rem] p-2 pl-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSend();
          }}
        >
          <textarea
            ref={inputRef}
            rows={1}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                onSend();
              }
            }}
            placeholder={
              pending?.type === "await_project_code"
                ? "Project code e.g. D1342"
                : pending?.type === "await_employee_code"
                  ? "Emp code or me"
                  : "Message aimantra…"
            }
            disabled={loading}
            className={`max-h-[120px] min-h-[44px] min-w-0 flex-1 resize-none bg-transparent py-2.5 text-zinc-100 placeholder:text-zinc-600 focus:outline-none ${
              fullPage ? "text-[15px]" : "text-[14px]"
            }`}
          />
          {loading ? (
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={stopGeneration}
              className="mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/20 text-rose-200 ring-1 ring-rose-400/30"
              aria-label="Stop"
              title="Stop generation"
            >
              <Square size={14} fill="currentColor" />
            </motion.button>
          ) : (
            <motion.button
              type="submit"
              whileTap={{ scale: 0.94 }}
              disabled={!query.trim()}
              className="aimantra-send mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl disabled:cursor-not-allowed"
              aria-label="Send"
            >
              <ArrowUp size={17} strokeWidth={2.4} />
            </motion.button>
          )}
        </form>

        <div className="mt-2.5 flex items-center justify-between px-1">
          <p className="inline-flex items-center gap-1 text-[10px] text-zinc-600">
            <Command size={10} />
            {fullPage ? "Esc to exit" : "Enter to send"}
          </p>
          <button
            type="button"
            onClick={disableForever}
            className="inline-flex items-center gap-1 text-[10px] text-zinc-600 hover:text-rose-300"
          >
            <EyeOff size={10} />
            Hide
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {(!open || fullPage) && (
        <motion.button
          type="button"
          onClick={openPanel}
          whileHover={{ scale: 1.03, y: -2 }}
          whileTap={{ scale: 0.97 }}
          className={`aimantra-fab fixed bottom-5 right-5 z-[60] flex items-center gap-2.5 rounded-full pl-2 pr-4 py-2 ${
            open && fullPage ? "pointer-events-none opacity-0" : ""
          }`}
          title={disabled ? "Re-enable aimantra" : "aimantra"}
        >
          <AgentMark size={32} spin={!disabled} />
          <span className="aimantra-brand text-sm font-semibold text-white">
            {disabled ? "AI off" : "aimantra"}
          </span>
        </motion.button>
      )}

      <AnimatePresence>
        {open && !disabled && (
          <>
            {fullPage && (
              <motion.div
                key="backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-[79] bg-black/60 backdrop-blur-sm"
                onClick={() => setFullPage(false)}
              />
            )}
            <motion.div
              key="shell"
              initial={fullPage ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={fullPage ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
              transition={{ type: "spring", stiffness: 340, damping: 32 }}
              className={shellClass}
              role="dialog"
              aria-modal={fullPage}
              aria-label="aimantra agent"
            >
              <div className="aimantra-noise" />
              {Header}

              {fullPage ? (
                <div className="flex min-h-0 flex-1">
                  {showTools && (
                    <aside className="flex w-[300px] shrink-0 flex-col border-r border-white/[0.06] bg-black/20">
                      <div className="border-b border-white/[0.06] px-4 py-3">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                          Tools
                        </p>
                      </div>
                      <div className="min-h-0 flex-1 overflow-y-auto">{ToolsPanel}</div>
                    </aside>
                  )}

                  <section className="flex min-w-0 flex-1 flex-col border-r border-white/[0.06]">
                    {ChatStream}
                    {Composer}
                  </section>

                  <section className="flex min-w-0 flex-[1.15] flex-col bg-black/30">
                    <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                        Canvas
                      </p>
                      {docs.length > 1 && (
                        <div className="flex max-w-[65%] gap-1.5 overflow-x-auto">
                          {docs.map((d) => (
                            <button
                              key={d.id}
                              type="button"
                              onClick={() => setActiveDocId(d.id)}
                              className={`shrink-0 rounded-full px-3 py-1 text-[10px] font-medium ${
                                activeDoc?.id === d.id
                                  ? "bg-teal-400 text-teal-950"
                                  : "bg-white/[0.05] text-zinc-400 hover:bg-white/[0.08]"
                              }`}
                            >
                              {(d.title || "Report").slice(0, 20)}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto p-5">
                      <AnimatePresence mode="wait">
                        {activeDoc ? (
                          <motion.div
                            key={activeDoc.id}
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0 }}
                            className="overflow-hidden rounded-2xl ring-1 ring-white/[0.08]"
                          >
                            <ReportDoc
                              doc={activeDoc}
                              fullPage
                              onOpenProject={(id) => {
                                navigate(`/projects/${id}`);
                                setFullPage(false);
                                setOpen(false);
                              }}
                            />
                          </motion.div>
                        ) : (
                          <div className="aimantra-card flex h-full min-h-[360px] flex-col items-center justify-center rounded-3xl px-8 text-center">
                            <AgentMark size={56} spin />
                            <p className="aimantra-brand mt-5 text-[18px] font-semibold text-white">
                              Report canvas
                            </p>
                            <p className="mt-2 max-w-sm text-[13px] leading-relaxed text-zinc-500">
                              Generated reports appear here so you can keep chatting while you
                              review.
                            </p>
                            <button
                              type="button"
                              disabled={loading}
                              onClick={() => onAction(ACTIONS[0])}
                              className="aimantra-send mt-5 rounded-xl px-5 py-2.5 text-[13px] font-semibold"
                            >
                              Generate weekly report
                            </button>
                          </div>
                        )}
                      </AnimatePresence>
                    </div>
                  </section>
                </div>
              ) : (
                <>
                  {ChatStream}
                  {Composer}
                </>
              )}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
