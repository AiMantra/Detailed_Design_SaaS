

import React, { useState, useMemo, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useDispatch, useSelector } from "react-redux";
import {
    Search, Calendar, Clock, FileText, FolderOpen, RefreshCw,
    Plus, Briefcase, Hourglass, AlignLeft, X, Edit,
    CheckCircle2, CircleDashed, UserCheck, ShieldAlert, Users,
    ChevronDown, ChevronRight, Sparkles, XCircle
} from "lucide-react";

import { fetchTaskPlanners, fetchProjectsListSimple } from "../api/apiSlice";
import LoadingModal from "../../components/modals/LoadingModal";
import MultiWorkLogModal from "./MultilogModal";
import UpdateGroupModal from "./UpdateGroupModal";
import { saveDailyWorkplan, updateDailyWorkplan, saveDailyWorkLogBulk } from "../tasks/taskSlice";
import { applyUserProjectVisibility } from "../../constants/projectSources";
import { syncPlannerPlanFlag, localYmd } from "../../utils/plannerReminder";

// ─── Helpers ─────────────────────────────────────────────────────────────────

const getTodayStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const formatTime = (t) => {
    if (!t) return "N/A";
    return new Date(t).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
};

const formatGroupDate = (dateStr) => {
    if (dateStr === "Unscheduled") return "Unscheduled Tasks";
    return new Date(dateStr).toLocaleDateString("en-IN", {
        weekday: "long", year: "numeric", month: "long", day: "numeric",
    });
};

const plannerRowType = (planner, date) => {
    const status = String(planner?.status || "").toLowerCase();
    if (status === "not_done" || status === "pending") {
        return date === getTodayStr() ? "pending" : "not_done";
    }
    return "completed";
};

const isUnplannedLog = (log) => log?.is_unplanned === true || log?.is_unplanned === "true";

const samePlannedWork = (planner, log) => {
    if (!planner || !log) return false;
    if (planner.subactivity_id && log.subactivity_id &&
        String(planner.subactivity_id) === String(log.subactivity_id)) return true;
    if (planner.id && log.subactivity_id && String(planner.id) === String(log.subactivity_id)) return true;
    const sameProject = planner.project_id && log.project_id &&
        String(planner.project_id) === String(log.project_id);
    const sameActivity = planner.activity_id && log.activity_id &&
        String(planner.activity_id) === String(log.activity_id);
    const sameStart = planner.start_time && log.start_time &&
        String(planner.start_time) === String(log.start_time);
    return Boolean(sameProject && sameActivity && sameStart);
};

const previewChars = (text, limit = 40, empty = "No description provided.") => {
    const value = String(text || "").trim();
    if (!value) return { preview: empty, truncated: false };
    if (value.length <= limit) return { preview: value, truncated: false };
    return { preview: `${value.slice(0, limit)}…`, truncated: true };
};

const TruncatedLabel = ({ text, empty = "—", className = "", limit = 40 }) => {
    const { preview, truncated } = previewChars(text, limit, empty);
    return (
        <span className={`${className} whitespace-normal break-words`} title={truncated ? String(text).trim() : undefined}>
            {preview}
        </span>
    );
};

const DescriptionNote = ({ text, className = "text-xs text-gray-600", limit = 40 }) => {
    const [open, setOpen] = useState(false);
    const body = String(text || "").trim();
    const { preview, truncated } = previewChars(body, limit);

    return (
        <>
            <div className="flex items-start gap-1.5 min-w-0 w-full">
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    className="shrink-0 mt-0.5 text-gray-400 hover:text-blue-600"
                    title="View full note"
                >
                    <FileText size={14} />
                </button>
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    className={`${className} text-left whitespace-normal break-words min-w-0 flex-1 ${truncated ? "cursor-pointer hover:text-blue-600" : ""}`}
                    title={truncated ? body : undefined}
                >
                    {preview}
                </button>
            </div>
            <AnimatePresence>
                {open && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
                        onClick={() => setOpen(false)}
                    >
                        <motion.div
                            initial={{ scale: 0.96, y: 16 }}
                            animate={{ scale: 1, y: 0 }}
                            exit={{ scale: 0.96, y: 16 }}
                            className="bg-white rounded-2xl p-5 max-w-lg w-full shadow-2xl border border-gray-100"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="text-base font-semibold text-gray-800 flex items-center gap-2">
                                    <FileText size={16} className="text-gray-400" />
                                    Description
                                </h3>
                                <button
                                    type="button"
                                    onClick={() => setOpen(false)}
                                    className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-500"
                                >
                                    <X size={16} />
                                </button>
                            </div>
                            <p className="text-sm text-gray-700 whitespace-pre-wrap leading-relaxed max-h-[60vh] overflow-y-auto">
                                {body || "No description provided."}
                            </p>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </>
    );
};

const collectUniqueLogs = (...lists) => {
    const seen = new Set();
    const logs = [];
    lists.flat().forEach((log) => {
        if (!log?.id || seen.has(log.id)) return;
        seen.add(log.id);
        logs.push(log);
    });
    return logs;
};

const buildComparisonRows = (planners = [], timeLogs = [], date = "", unplannedLogs = []) => {
    const logs = collectUniqueLogs(timeLogs, unplannedLogs);
    const matchedLogIds = new Set();

    const rows = planners.map((planner) => {
        const matchedLog = logs.find((log) => {
            if (matchedLogIds.has(log.id) || isUnplannedLog(log)) return false;
            return samePlannedWork(planner, log);
        }) || null;
        if (matchedLog) matchedLogIds.add(matchedLog.id);
        return {
            type: matchedLog ? "completed" : plannerRowType(planner, date),
            planner,
            worklog: matchedLog,
        };
    });

    logs.forEach((log) => {
        if (matchedLogIds.has(log.id)) return;
        rows.push({ type: "extra", planner: null, worklog: log });
    });
    return rows;
};

// ─── Status config ────────────────────────────────────────────────────────────
const STATUS = {
    completed: {
        label: "Completed",
        icon: <CheckCircle2 size={13} />,
        badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
        rowHover: "hover:bg-emerald-50/30",
        dot: "bg-emerald-500",
    },
    pending: {
        label: "Pending",
        icon: <CircleDashed size={13} />,
        badge: "bg-orange-50 text-orange-700 border-orange-200",
        rowHover: "hover:bg-orange-50/30",
        dot: "bg-orange-400",
    },
    not_done: {
        label: "Not Done",
        icon: <XCircle size={13} />,
        badge: "bg-red-50 text-red-700 border-red-200",
        rowHover: "hover:bg-red-50/30",
        dot: "bg-red-400",
    },
    extra: {
        label: "Unplanned",
        icon: <Sparkles size={13} />,
        badge: "bg-purple-50 text-purple-700 border-purple-200",
        rowHover: "hover:bg-purple-50/30",
        dot: "bg-purple-400",
    },
};
// ─── Summary bar (comparison view header) ─────────────────────────────────────
const SummaryBar = ({ summary }) => {
    const items = [
        { label: "Employees", value: summary?.total_employees, color: "text-blue-600", bg: "bg-blue-50" },
        { label: "Total planners", value: summary?.total_planners, color: "text-indigo-600", bg: "bg-indigo-50" },
        { label: "Completed", value: summary?.completed_planners, color: "text-emerald-600", bg: "bg-emerald-50" },
        { label: "Pending", value: summary?.pending_planners, color: "text-orange-600", bg: "bg-orange-50" },
        { label: "Work logs", value: summary?.total_time_logs, color: "text-teal-600", bg: "bg-teal-50" },
        { label: "Unplanned", value: summary?.unplanned_logs, color: "text-purple-600", bg: "bg-purple-50" },
    ];
    return (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-6">
            {items.map((item) => (
                <div key={item.label} className={`rounded-xl p-4 ${item.bg} border border-gray-100`}>
                    <p className={`text-2xl font-bold ${item.color}`}>{item.value ?? 0}</p>
                    <p className="text-xs text-gray-500 mt-0.5">{item.label}</p>
                </div>
            ))}
        </div>
    );
};

// ─── Employee comparison card ─────────────────────────────────────────────────
const EmployeeComparisonCard = ({ employee, date }) => {
    const [collapsed, setCollapsed] = useState(false);

    const rows = useMemo(
        () => buildComparisonRows(
            employee.planners || [],
            employee.time_logs || [],
            date,
            employee.unplanned_logs || [],
        ),
        [employee, date]
    );

    const counts = useMemo(() => ({
        completed: rows.filter((r) => r.type === "completed").length,
        pending: rows.filter((r) => r.type === "pending").length,
        extra: rows.filter((r) => r.type === "extra").length,
    }), [rows]);

    if (rows.length === 0) {
        return (
            <div className="bg-white rounded-2xl border border-gray-100 shadow p-5 flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 font-semibold text-sm shrink-0">
                    {employee.emp_name?.[0] || "?"}
                </div>
                <div>
                    <p className="font-semibold text-gray-800">{employee.emp_name}</p>
                    <p className="text-xs text-gray-400">{employee.emp_code} · No planners or logs</p>
                </div>
            </div>
        );
    }

    return (
        <motion.div layout initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
            className="bg-white rounded-2xl border-2 border-blue-100 shadow-xl overflow-hidden">

            {/* Employee header — click to collapse */}
            <button onClick={() => setCollapsed((c) => !c)}
                className="w-full px-3 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 bg-blue-50/40 border-b border-blue-100 hover:bg-blue-50/70 transition-colors">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-gradient-to-br from-blue-500 to-indigo-500 flex items-center justify-center text-white font-bold text-sm shrink-0">
                        {/* {employee.emp_name?.[0] || "?"} */}
                        <img src={employee?.profilepic} alt="employee profile picture" className="w-full h-full object-cover rounded-full" />
                    </div>
                    <div className="text-left min-w-0">
                        <p className="font-bold text-gray-800 truncate">{employee.emp_name}</p>
                        <p className="text-xs text-gray-400">{employee.emp_code}</p>
                    </div>
                </div>

                <div className="flex items-center gap-2 sm:gap-3 flex-wrap justify-end">
                    {counts.completed > 0 && (
                        <div className="flex flex-col items-center justify-center min-w-[3.25rem]">
                            <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700 border border-emerald-200 flex items-center gap-1 w-max">
                                <CheckCircle2 size={11} /> {counts.completed}
                            </span>
                            <span className="text-[10px] text-gray-500 font-medium mt-0.5 leading-none">Completed</span>
                        </div>
                    )}

                    {counts.pending > 0 && (
                        <div className="flex flex-col items-center justify-center min-w-[3.25rem]">
                            <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-orange-100 text-orange-700 border border-orange-200 flex items-center gap-1 w-max">
                                <CircleDashed size={11} /> {counts.pending}
                            </span>
                            <span className="text-[10px] text-gray-500 font-medium mt-0.5 leading-none">Pending</span>
                        </div>
                    )}

                    {counts.extra > 0 && (
                        <div className="flex flex-col items-center justify-center min-w-[3.25rem]">
                            <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-purple-100 text-purple-700 border border-purple-200 flex items-center gap-1 w-max">
                                <Sparkles size={11} /> {counts.extra}
                            </span>
                            <span className="text-[10px] text-gray-500 font-medium mt-0.5 leading-none">Unplanned</span>
                        </div>
                    )}

                    {collapsed
                        ? <ChevronRight size={18} className="text-gray-400 ml-1 shrink-0" />
                        : <ChevronDown size={18} className="text-gray-400 ml-1 shrink-0" />}
                </div>
            </button>

            {/* Comparison table */}
            <AnimatePresence initial={false}>
                {!collapsed && (
                    <motion.div key="body"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden">
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[860px] text-left border-collapse">
                                <thead>
                                    <tr className="bg-gray-50 text-gray-500 text-xs uppercase tracking-wider border-b border-gray-100">
                                        <th className="px-3 py-3 font-medium w-8" />
                                        <th className="px-3 py-3 font-medium whitespace-nowrap">Project</th>
                                        <th className="px-3 py-3 font-medium whitespace-nowrap">Activity / Subactivity</th>
                                        <th className="px-3 py-3 font-medium whitespace-nowrap">Planned</th>
                                        <th className="px-3 py-3 font-medium whitespace-nowrap">Actual log</th>
                                        <th className="px-3 py-3 font-medium text-center whitespace-nowrap">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {rows.map((row, idx) => {
                                        const cfg = STATUS[row.type];
                                        const p = row.planner;
                                        const w = row.worklog;
                                        const isExtra = row.type === "extra";

                                        return (
                                            <tr
                                                key={idx}
                                                className={`transition-colors ${cfg?.rowHover} ${isExtra ? "bg-purple-50/20" : ""}`}
                                            >
                                                {/* Status dot */}
                                                <td className="pl-4 pr-1 py-4 align-top">
                                                    <span className={`mt-1.5 inline-block w-2 h-2 rounded-full ${cfg?.dot}`} />
                                                </td>

                                                {/* Project */}
                                                <td className="px-3 py-4 align-top">
                                                    <div className="flex items-start gap-2 min-w-0">
                                                        <div className="mt-0.5 p-1.5 bg-gray-100 rounded-md shrink-0">
                                                            <Briefcase size={13} className="text-gray-500" />
                                                        </div>
                                                        <div className="min-w-0 flex-1">
                                                            <TruncatedLabel
                                                                className="text-sm font-semibold text-gray-700"
                                                                text={p?.project_name || w?.project_name}
                                                                empty="Unnamed project"
                                                                limit={36}
                                                            />
                                                            {(p?.project_code || w?.project_code) && (
                                                                <p className="text-[11px] text-gray-500 font-mono mt-0.5 truncate">
                                                                    {p?.project_code || w?.project_code}
                                                                </p>
                                                            )}
                                                        </div>
                                                    </div>
                                                </td>

                                                {/* Activity / Subactivity */}
                                                <td className="px-3 py-4 align-top">
                                                    <div className="min-w-0">
                                                        <TruncatedLabel
                                                            className="text-sm font-semibold text-gray-700"
                                                            text={p?.activity_name || w?.activity_name}
                                                            empty="—"
                                                            limit={32}
                                                        />
                                                        <p className="text-[11px] text-gray-500 mt-0.5 flex items-start gap-1 min-w-0">
                                                            <AlignLeft size={11} className="shrink-0 mt-0.5" />
                                                            <TruncatedLabel
                                                                className="text-[11px] text-gray-500"
                                                                text={p?.subactivity_name || w?.subactivity_name}
                                                                limit={32}
                                                            />
                                                        </p>
                                                    </div>
                                                </td>

                                                {/* Planned time */}
                                                <td className="px-3 py-4 align-top">
                                                    {p ? (
                                                        <div className="space-y-1.5 min-w-0">
                                                            <div className="flex items-center gap-1.5 text-xs text-gray-600 flex-wrap">
                                                                <Clock size={12} className="text-indigo-400 shrink-0" />
                                                                <span>
                                                                    {new Date(p.start_time).toLocaleTimeString(undefined, {
                                                                        timeZone: "UTC",
                                                                        hour: "numeric",
                                                                        minute: "2-digit",
                                                                        hour12: true,
                                                                    })}
                                                                    {" – "}
                                                                    {new Date(p.end_time).toLocaleTimeString(undefined, {
                                                                        timeZone: "UTC",
                                                                        hour: "numeric",
                                                                        minute: "2-digit",
                                                                        hour12: true,
                                                                    })}
                                                                </span>
                                                            </div>
                                                            <div className="flex items-center gap-1.5 text-xs text-gray-500">
                                                                <Hourglass size={11} className="text-purple-400 shrink-0" />
                                                                {p.duration || "—"}
                                                            </div>
                                                            <DescriptionNote text={p.note} limit={48} />
                                                        </div>
                                                    ) : (
                                                        <span className="inline-flex text-xs text-gray-400 italic bg-gray-50 border border-gray-100 rounded-lg px-2 py-1">
                                                            Not planned
                                                        </span>
                                                    )}
                                                </td>

                                                {/* Actual worklog */}
                                                <td className="px-3 py-4 align-top">
                                                    {w ? (
                                                        <div className="space-y-1.5 min-w-0">
                                                            <div className="flex items-center gap-1.5 text-xs text-gray-600 flex-wrap">
                                                                <Clock size={12} className="text-teal-400 shrink-0" />
                                                                <span>
                                                                    {new Date(w.start_time).toLocaleTimeString(undefined, {
                                                                        timeZone: "UTC",
                                                                        hour: "numeric",
                                                                        minute: "2-digit",
                                                                        hour12: true,
                                                                    })}
                                                                    {" – "}
                                                                    {new Date(w.end_time).toLocaleTimeString(undefined, {
                                                                        timeZone: "UTC",
                                                                        hour: "numeric",
                                                                        minute: "2-digit",
                                                                        hour12: true,
                                                                    })}
                                                                </span>
                                                            </div>
                                                            <div className="flex items-center gap-1.5 text-xs text-gray-500">
                                                                <Hourglass size={11} className="text-teal-400 shrink-0" />
                                                                {w.duration || "—"}
                                                            </div>
                                                            <DescriptionNote text={w.note} limit={56} />
                                                        </div>
                                                    ) : (
                                                        <span className="inline-flex text-xs text-gray-400 italic bg-gray-50 border border-gray-100 rounded-lg px-2 py-1">
                                                            No log
                                                        </span>
                                                    )}
                                                </td>

                                                {/* Status badge */}
                                                <td className="px-3 py-4 text-center align-top">
                                                    <span
                                                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold inline-flex items-center justify-center gap-1 border whitespace-nowrap ${cfg?.badge}`}
                                                    >
                                                        {cfg?.icon}
                                                        {cfg?.label}
                                                    </span>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>

                        {/* Legend */}

                    </motion.div>
                )}
            </AnimatePresence>
        </motion.div>
    );
};

//─── My Tasks table(standard single - user view) ───────────────────────────────
// const MyTasksTable = ({ group }) => {
//     const isUnscheduled = group.date === "Unscheduled";
//     return (
//         <div className="overflow-x-auto">
//             <table className="w-full text-left border-collapse whitespace-nowrap">
//                 <thead>
//                     <tr className="bg-gray-50/50 text-gray-500 text-xs uppercase tracking-wider border-b border-gray-100">
//                         <th className="px-4 py-4 font-medium">Task note</th>
//                         <th className="px-4 py-4 font-medium">Project</th>
//                         <th className="px-4 py-4 font-medium">Subactivity</th>
//                         <th className="px-4 py-4 font-medium">Schedule</th>
//                         <th className="px-4 py-4 font-medium text-center">Duration</th>
//                         <th className="px-4 py-4 font-medium text-center">Status</th>
//                     </tr>
//                 </thead>
//                 <tbody className="divide-y divide-gray-100">
//                     {group.tasks.map((task) => {
//                         const isCompleted = task.status !== "not_done";
//                         return (
//                             <tr key={task.id} className="hover:bg-gray-50/50 transition-colors">
//                                 <td className="px-4 py-4">
//                                     <div className="flex items-center gap-3">
//                                         <FileText size={18} className={isCompleted ? "text-emerald-500" : isUnscheduled ? "text-yellow-500" : "text-blue-500"} />
//                                         <span className="text-sm font-semibold text-gray-800">{task.note || "Untitled task"}</span>
//                                     </div>
//                                 </td>
//                                 <td className="px-4 py-4">
//                                     <div className="flex items-center gap-1.5">
//                                         <Briefcase size={14} className="text-gray-400" />
//                                         <span className="font-mono bg-gray-100 px-2 py-1 rounded text-xs text-gray-700">
//                                             {task?.project_detail?.project_name || task.project_name || "Unnamed project"}
//                                         </span>
//                                     </div>
//                                 </td>
//                                 <td className="px-4 py-4">
//                                     <div className="flex items-center gap-1.5">
//                                         <AlignLeft size={14} className="text-gray-400" />
//                                         <span className="font-mono bg-gray-100 px-2 py-1 rounded text-xs text-gray-700">
//                                             {task.subactivity_detail?.subactivity_name || task.subactivity_name || "Unnamed subactivity"}
//                                         </span>
//                                     </div>
//                                 </td>
//                                 <td className="px-4 py-4">
//                                     <div className="flex items-center gap-2 text-sm text-gray-700">
//                                         <Clock size={16} className="text-indigo-400" />
//                                         {formatTime(task.start_time)} <span className="text-gray-400 mx-0.5">–</span> {formatTime(task.end_time)}
//                                     </div>
//                                 </td>
//                                 <td className="px-4 py-4 text-center">
//                                     <span className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-700 bg-purple-50 px-2.5 py-1 rounded-md border border-purple-100">
//                                         <Hourglass size={14} className="text-purple-500" />
//                                         {task.duration || "00:00:00"}
//                                     </span>
//                                 </td>
//                                 <td className="px-4 py-4 text-center">
//                                     <span className={`px-2.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1.5 border w-max mx-auto ${isCompleted ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-orange-50 text-orange-700 border-orange-200"}`}>
//                                         {isCompleted ? <CheckCircle2 size={12} /> : <CircleDashed size={12} />}
//                                         {isCompleted ? "Completed" : "Pending"}
//                                     </span>
//                                 </td>
//                             </tr>
//                         );
//                     })}
//                 </tbody>
//             </table>
//         </div>
//     );
// };

// ─── My Tasks table (Clean, beautiful tabular layout for users) ───────────────
const MyTasksTable = ({ group }) => {
    const isUnscheduled = group.date === "Unscheduled";
    return (
        <div className="w-full overflow-x-auto -mx-0">
            <table className="w-full min-w-[920px] text-left border-collapse">
                <thead>
                    <tr className="bg-gray-50/80 text-gray-500 text-[11px] font-bold uppercase tracking-wider border-b border-gray-200">
                        <th className="px-4 sm:px-6 py-4 whitespace-nowrap">Task Note</th>
                        <th className="px-4 sm:px-6 py-4 whitespace-nowrap">Project Code</th>
                        <th className="px-4 sm:px-6 py-4 whitespace-nowrap">Project</th>
                        <th className="px-4 sm:px-6 py-4 whitespace-nowrap">Subactivity</th>
                        <th className="px-4 sm:px-6 py-4 whitespace-nowrap">Schedule</th>
                        <th className="px-4 sm:px-6 py-4 whitespace-nowrap text-center">Duration</th>
                        <th className="px-4 sm:px-6 py-4 whitespace-nowrap text-center">Status</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                    {group.tasks.map((task) => {
                        const isUnplanned = !!task.is_unplanned;
                        const isCompleted = !isUnplanned && task.status !== "not_done";
                        return (
                            <tr key={task.id} className={`hover:bg-blue-50/30 transition-all duration-200 group ${isUnplanned ? "bg-purple-50/20" : ""}`}>

                                {/* Task Note */}
                                <td className="px-6 py-4 max-w-[280px]">
                                    <DescriptionNote
                                        text={task.note}
                                        className="text-sm font-medium text-gray-800"
                                    />
                                </td>

                                {/* Project details stacked */}
                                <td className="px-6 py-4 whitespace-nowrap">
                                    <div className="flex items-center gap-3">
                                        <div className="p-1.5 bg-gray-100 rounded-md shrink-0">
                                            <Briefcase size={14} className="text-gray-500" />
                                        </div>
                                        <div className="flex flex-col">

                                            <span className="text-[11px] text-gray-400 font-mono mt-0.5">
                                                {task?.project_detail?.project_code || task.project_code || "No code available"}
                                            </span>
                                        </div>
                                    </div>
                                </td>
                                <td className="px-6 py-4">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div className="p-1.5 bg-gray-100 rounded-md shrink-0">
                                            <Briefcase size={14} className="text-gray-500" />
                                        </div>
                                        <div className="flex flex-col min-w-0">
                                            <TruncatedLabel
                                                className="text-sm font-semibold text-gray-700"
                                                text={task?.project_detail?.project_name || task.project_name}
                                                empty="Unnamed project"
                                            />
                                        </div>
                                    </div>
                                </td>

                                {/* Subactivity details stacked */}

                                <td className="px-6 py-4 max-w-[280px]">
                                    <div className="flex items-start gap-3">
                                        <div className="p-1.5 bg-gray-100 rounded-md shrink-0">
                                            <AlignLeft size={14} className="text-gray-500" />
                                        </div>
                                        <div className="flex flex-col min-w-0">
                                            <TruncatedLabel
                                                className="text-sm font-semibold text-gray-700"
                                                text={task.subactivity_detail?.subactivity_name || task.subactivity_name}
                                                empty="Unnamed subactivity"
                                            />
                                            <span className="text-[11px] text-gray-400 mt-0.5">
                                                {task.activity_detail?.activity_name || task.activity_name || "Unknown activity"}
                                            </span>
                                        </div>
                                    </div>
                                </td>

                                {/* Time Schedule */}
                                <td className="px-6 py-4 whitespace-nowrap">
                                    <div className="flex items-center gap-3">
                                        <div className="p-1.5 bg-indigo-50 rounded-md shrink-0">
                                            <Clock size={14} className="text-indigo-500" />
                                        </div>
                                        <div className="flex flex-col">
                                            <span className="text-sm font-bold text-gray-700">
                                                {(() => {
                                                    const utcDate = new Date(task.start_time);
                                                    const hours = utcDate.getUTCHours();
                                                    const minutes = utcDate.getUTCMinutes();
                                                    const ampm = hours >= 12 ? 'PM' : 'AM';
                                                    const displayHours = hours % 12 || 12;
                                                    return `${displayHours}:${minutes.toString().padStart(2, '0')} ${ampm}`;
                                                })()}
                                            </span>
                                            <span className="text-[11px] text-gray-400 font-medium">
                                                to {(() => {
                                                    const utcDate = new Date(task.end_time);
                                                    const hours = utcDate.getUTCHours();
                                                    const minutes = utcDate.getUTCMinutes();
                                                    const ampm = hours >= 12 ? 'PM' : 'AM';
                                                    const displayHours = hours % 12 || 12;
                                                    return `${displayHours}:${minutes.toString().padStart(2, '0')} ${ampm}`;
                                                })()}
                                            </span>
                                        </div>
                                    </div>
                                </td>

                                {/* Duration Pill */}
                                <td className="px-6 py-4 whitespace-nowrap text-center">
                                    <span className="inline-flex items-center justify-center gap-1.5 text-xs font-bold text-purple-700 bg-purple-50 px-3 py-1.5 rounded-lg border border-purple-100 min-w-[95px]">
                                        <Hourglass size={12} className="text-purple-500 shrink-0" />
                                        {task.duration || "00:00:00"}
                                    </span>
                                </td>

                                {/* Status Pill */}
                                <td className="px-6 py-4 whitespace-nowrap text-center">
                                    <span className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border min-w-[110px] ${
                                        isUnplanned
                                            ? "bg-purple-50 text-purple-700 border-purple-200"
                                            : isCompleted
                                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                : "bg-orange-50 text-orange-700 border-orange-200"
                                    }`}>
                                        {isUnplanned ? <Sparkles size={14} className="shrink-0" /> : isCompleted ? <CheckCircle2 size={14} className="shrink-0" /> : <CircleDashed size={14} className="shrink-0" />}
                                        {isUnplanned ? "Unplanned" : isCompleted ? "Completed" : "Pending"}
                                    </span>
                                </td>

                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
};


// ─── Main component ───────────────────────────────────────────────────────────
const TaskPlanner = () => {
    const dispatch = useDispatch();
    const { user } = useSelector((state) => state.auth || {});

    // Read both flat planners (My Tasks) and full data (comparison view)
    const {
        taskPlanners = [],       // flat array — used for My Tasks
        taskPlannersData = null, // { employees[], summary } — used for comparison
        projectsListAll = [],
    } = useSelector((state) => state.api || {});

    const [searchTerm, setSearchTerm] = useState("");
    const [refreshing, setRefreshing] = useState(false);
    const [startDate, setStartDate] = useState("");
    const [endDate, setEndDate] = useState("");
    const [showMultiLog, setShowMultiLog] = useState(false);
    const [updateModalData, setUpdateModalData] = useState({ isOpen: false, date: "", tasks: [] });
    const fetchGenRef = useRef(0);

    // ── Tabs ──────────────────────────────────────────────────────────────────
    const availableTabs = useMemo(() => {
        const role = user?.role;
        if (role === "ACCOUNT" || role === "ADMIN" || role === "TL") {
            return ["My Tasks", "User Tasks"];
        }
        return [];
    }, [user]);

    const [activeTab, setActiveTab] = useState("My Tasks");
    const isComparisonTab = activeTab === "TL Tasks" || activeTab === "User Tasks";

    // ── Load data ─────────────────────────────────────────────────────────────
    useEffect(() => {
        const gen = ++fetchGenRef.current;
        const load = async () => {
            setRefreshing(true);
            try {
                await Promise.all([
                    dispatch(fetchTaskPlanners({ user, activeTab, date: startDate || getTodayStr() })).unwrap(),
                    dispatch(fetchProjectsListSimple()).unwrap(),
                ]);
            } catch (e) {
            } finally {
                if (gen === fetchGenRef.current) setRefreshing(false);
            }
        };
        load();
    }, [dispatch, user, activeTab, startDate]);

    const reloadPlanners = async ({ showSpinner = false, date, retries = 0 } = {}) => {
        const fetchDate = date || startDate || getTodayStr();
        const gen = ++fetchGenRef.current;
        if (showSpinner) setRefreshing(true);
        try {
            let result = await dispatch(
                fetchTaskPlanners({ user, activeTab, date: fetchDate })
            ).unwrap();

            // Report API can lag right after POST/PUT — retry until data appears
            for (let i = 0; i < retries; i++) {
                if ((result?.planners || []).length > 0) break;
                await new Promise((resolve) => setTimeout(resolve, 500));
                if (gen !== fetchGenRef.current) return result;
                result = await dispatch(
                    fetchTaskPlanners({ user, activeTab, date: fetchDate })
                ).unwrap();
            }
            return result;
        } catch (e) {
        } finally {
            if (showSpinner && gen === fetchGenRef.current) setRefreshing(false);
        }
    };

    const handleRefresh = async () => {
        setSearchTerm("");
        setStartDate("");
        setEndDate("");
        await reloadPlanners({ showSpinner: true, date: getTodayStr() });
    };

    const reloadAfterSave = async (date) => {
        const fetchDate = date || startDate || getTodayStr();
        const gen = ++fetchGenRef.current;
        setRefreshing(true);
        try {
            // Let the write commit, then always hit GET (and retry if still empty)
            await new Promise((resolve) => setTimeout(resolve, 400));
            if (gen !== fetchGenRef.current) return;

            let result = await dispatch(
                fetchTaskPlanners({ user, activeTab, date: fetchDate })
            ).unwrap();

            await new Promise((resolve) => setTimeout(resolve, 500));
            if (gen !== fetchGenRef.current) return result;

            result = await dispatch(
                fetchTaskPlanners({ user, activeTab, date: fetchDate })
            ).unwrap();

            for (let i = 0; i < 3 && !(result?.planners || []).length; i++) {
                await new Promise((resolve) => setTimeout(resolve, 600));
                if (gen !== fetchGenRef.current) return result;
                result = await dispatch(
                    fetchTaskPlanners({ user, activeTab, date: fetchDate })
                ).unwrap();
            }
            return result;
        } catch (e) {
        } finally {
            if (gen === fetchGenRef.current) setRefreshing(false);
        }
    };

    // ── My Tasks: filter + group by date ──────────────────────────────────────
    const filteredPlanners = useMemo(() => {
        const arr = Array.isArray(taskPlanners) ? taskPlanners : [];
        return arr.filter((p) => {
            if (searchTerm) {
                const q = searchTerm.toLowerCase();
                if (!(p.note || "").toLowerCase().includes(q) &&
                    !(p.project_name || "").toLowerCase().includes(q) &&
                    !(p.subactivity_name || "").toLowerCase().includes(q)) return false;
            }
            if (startDate || endDate) {
                if (!p.date) return false;
                const d = new Date(p.date); d.setHours(0, 0, 0, 0);
                if (startDate) { const s = new Date(startDate); s.setHours(0, 0, 0, 0); if (d < s) return false; }
                if (endDate) { const e = new Date(endDate); e.setHours(0, 0, 0, 0); if (d > e) return false; }
            }
            return true;
        });
    }, [taskPlanners, searchTerm, startDate, endDate]);

    const groupedPlanners = useMemo(() => {
        const groups = {};
        filteredPlanners.forEach((p) => {
            const key = p.date ? p.date.split("T")[0] : "Unscheduled";
            if (!groups[key]) groups[key] = [];
            groups[key].push(p);
        });
        return Object.keys(groups)
            .sort((a, b) => {
                if (a === "Unscheduled") return 1;
                if (b === "Unscheduled") return -1;
                return new Date(b) - new Date(a);
            })
            .map((key) => ({
                date: key,
                tasks: groups[key].sort((a, b) => {
                    if (!a.start_time) return 1;
                    if (!b.start_time) return -1;
                    return a.start_time.localeCompare(b.start_time);
                }),
            }));
    }, [filteredPlanners]);

    // ── Comparison view: employees from taskPlannersData ──────────────────────
    const comparisonEmployees = useMemo(() => {
        if (!isComparisonTab) return [];
        return taskPlannersData?.employees || [];
    }, [isComparisonTab, taskPlannersData]);

    const filteredEmployees = useMemo(() => {
        if (!searchTerm) return comparisonEmployees;
        const q = searchTerm.toLowerCase();
        return comparisonEmployees.filter((emp) =>
            (emp.emp_name || "").toLowerCase().includes(q) ||
            (emp.emp_code || "").toLowerCase().includes(q)
        );
    }, [comparisonEmployees, searchTerm]);

    const comparisonSummary = taskPlannersData?.summary || null;

    // ── Today's group (for header button) ────────────────────────────────────
    const todayStr = getTodayStr();
    const todaysGroup = groupedPlanners.find((g) => g.date === todayStr);
    const todaysPlannedTasks = (todaysGroup?.tasks || []).filter(
        (t) => !t.is_unplanned && t.entry_type !== "manual"
    );

    useEffect(() => {
        if (!user?.emp_code) return;
        syncPlannerPlanFlag({
            date: localYmd(),
            hasPlan: todaysPlannedTasks.length > 0,
        });
    }, [user?.emp_code, todaysPlannedTasks.length]);

    const isEdit = (() => {
        if (!todaysPlannedTasks.length) return false;
        const first = [...todaysPlannedTasks].sort((a, b) => new Date(a.created_at) - new Date(b.created_at))[0];
        if (!first?.created_at) return false;
        return (new Date() - new Date(first.created_at)) / 60000 <= 60;
    })();

    const isLoading = refreshing;
    const visibleProjects = useMemo(
        () => applyUserProjectVisibility(projectsListAll),
        [projectsListAll]
    );

    const tabIcon = (tab) => {
        if (tab === "My Tasks") return <UserCheck size={15} />;
        if (tab === "TL Tasks") return <ShieldAlert size={15} />;
        return <Users size={15} />;
    };

    const itemVariants = {
        hidden: { y: 16, opacity: 0 },
        visible: { y: 0, opacity: 1, transition: { type: "spring", damping: 15, stiffness: 100 } },
    };

    return (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="max-w-7xl mx-auto px-3 sm:px-4 py-6 sm:py-8 relative overflow-x-hidden">
            <LoadingModal isVisible={isLoading} />

            {/* ── Header ── */}
            <div className="mb-6 sm:mb-8 flex flex-col md:flex-row md:justify-between md:items-start gap-4">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-3 mb-2">
                        <motion.h1
                            initial={{ x: -20, opacity: 0 }} animate={{ x: 0, opacity: 1 }}
                            className="text-2xl sm:text-3xl font-bold bg-gradient-to-r from-blue-600 via-purple-600 to-pink-600 bg-clip-text text-transparent uppercase">
                            Task Planner
                        </motion.h1>
                        <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }}
                            className="px-3 py-1 rounded-full text-xs font-semibold flex items-center gap-1 bg-indigo-100 text-indigo-600">
                            <Calendar size={14} />
                            {isComparisonTab
                                ? `${filteredEmployees.length} employees`
                                : `${filteredPlanners.length} tasks`}
                        </motion.div>
                    </div>
                    <motion.p initial={{ x: -20, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: 0.1 }}
                        className="text-gray-500 text-sm sm:text-lg">
                        {isComparisonTab
                            ? "Planner vs worklog — see what was planned and what was actually done"
                            : "Manage and schedule your upcoming project sub-activities"}
                    </motion.p>
                </div>

                <div className="flex gap-2 sm:gap-3 shrink-0">
                    <motion.button initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }}
                        onClick={handleRefresh} disabled={isLoading}
                        className="p-3 bg-white rounded-xl shadow-lg hover:shadow-xl transition-all border border-gray-200 flex items-center gap-2">
                        <RefreshCw size={20} className={`text-blue-600 ${refreshing ? "animate-spin" : ""}`} />
                        <span className="text-sm font-medium text-gray-700 hidden sm:inline">Refresh</span>
                    </motion.button>

                    {!isComparisonTab && (
                        todaysPlannedTasks.length ? (
                            <motion.button initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }}
                                onClick={() => setUpdateModalData({ isOpen: true, date: todaysGroup.date, tasks: todaysPlannedTasks })}
                                className="p-3 bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-xl shadow-lg hover:shadow-xl transition-all flex items-center gap-2">
                                <Edit size={20} />
                                <span className="text-sm font-medium hidden sm:inline">Update today's plan</span>
                            </motion.button>
                        ) : (
                            <motion.button initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }}
                                onClick={() => setShowMultiLog(true)}
                                className="p-3 bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-xl shadow-lg hover:shadow-xl transition-all flex items-center gap-2">
                                <Plus size={20} />
                                <span className="text-sm font-medium hidden sm:inline">Plan task</span>
                            </motion.button>
                        )
                    )}
                </div>
            </div>

            {/* ── Tabs ── */}
            {availableTabs.length > 0 && (
                <motion.div initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
                    className="flex space-x-2 bg-gray-100/80 p-1.5 rounded-2xl w-full sm:w-fit mb-6 border border-gray-200/50 overflow-x-auto">
                    {availableTabs.map((tab) => (
                        <button key={tab} onClick={() => setActiveTab(tab)}
                            className={`flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-200 whitespace-nowrap ${activeTab === tab
                                ? "bg-white text-blue-600 shadow-sm border border-gray-200"
                                : "text-gray-500 hover:text-gray-700 hover:bg-gray-200/50"
                                }`}>
                            {tabIcon(tab)} {tab}
                        </button>
                    ))}
                </motion.div>
            )}

            {/* ── Search + date filter ── */}
            {!isLoading && (
                <>
                    <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.2 }}
                        className="bg-white rounded-2xl shadow-xl p-4 sm:p-6 mb-6 sm:mb-8 border border-gray-100">
                        <div className="flex flex-col lg:flex-row gap-3 sm:gap-4">
                            <div className="flex-1 relative min-w-0">
                                <Search className="absolute left-3 top-3 text-gray-400" size={20} />
                                <input type="text"
                                    placeholder={isComparisonTab ? "Search by employee name or code..." : "Search by note or project..."}
                                    value={searchTerm}
                                    onChange={(e) => setSearchTerm(e.target.value)}
                                    className="w-full pl-10 pr-4 py-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none" />
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <div className="relative flex-1 min-w-[150px]">
                                    <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)}
                                        className="appearance-none w-full pl-10 pr-4 py-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none bg-white text-sm text-gray-600" />
                                    <Calendar className="absolute left-3 top-3.5 text-gray-400 pointer-events-none" size={16} />
                                </div>
                                {startDate && (
                                    <button onClick={() => { setStartDate(""); setEndDate(""); }}
                                        className="p-3 text-red-500 bg-red-50 hover:bg-red-100 rounded-xl transition-colors shrink-0" title="Clear date filter">
                                        <X size={18} />
                                    </button>
                                )}
                            </div>
                        </div>
                    </motion.div>
                    {['ACCOUNT', 'ADMIN', 'TL'].includes(user?.role) && (
                        <div className="px-5 py-3 bg-gray-50/60 border-t border-gray-100 flex flex-wrap gap-x-5 gap-y-1 text-xs text-gray-500">
                            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" /> Completed — planned &amp; logged</span>
                            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-orange-400 inline-block" /> Pending — planned, not logged</span>
                            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-purple-400 inline-block" /> Extra work — logged without a plan</span>
                        </div>
                    )}
                    {/* ── Comparison view ── */}
                    {isComparisonTab ? (
                        <AnimatePresence>
                            {filteredEmployees.length === 0 ? (
                                <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                                    className="text-center py-20 bg-white rounded-3xl shadow-xl border border-gray-100">
                                    <FolderOpen size={64} className="mx-auto mb-4 text-gray-300" />
                                    <p className="text-2xl font-semibold text-gray-700 mb-2">No data found</p>
                                    <p className="text-gray-400">No employees with plans for the selected date.</p>
                                </motion.div>
                            ) : (
                                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                                    {comparisonSummary && <SummaryBar summary={comparisonSummary} />}
                                    <div className="flex flex-col gap-4">
                                        {filteredEmployees.map((emp) => (
                                            <EmployeeComparisonCard key={emp.emp_code} employee={emp} date={startDate || getTodayStr()} />
                                        ))}
                                    </div>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    ) : (
                        /* ── My Tasks view ── */
                        <AnimatePresence>
                            {groupedPlanners.length === 0 ? (
                                <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                                    className="text-center py-20 bg-white rounded-3xl shadow-xl border border-gray-100">
                                    <FolderOpen size={64} className="mx-auto mb-4 text-gray-300" />
                                    <p className="text-2xl font-semibold text-gray-700 mb-2">No tasks found</p>
                                    <p className="text-gray-400">Try adjusting your search or date filter.</p>
                                </motion.div>
                            ) : (
                                <motion.div
                                    initial="hidden" animate="visible"
                                    variants={{ hidden: { opacity: 0 }, visible: { opacity: 1, transition: { staggerChildren: 0.08 } } }}
                                    className="grid gap-8">
                                    {groupedPlanners.map((group) => {
                                        const isUnscheduled = group.date === "Unscheduled";
                                        return (
                                            <motion.div key={group.date} variants={itemVariants} layout
                                                className={`bg-white rounded-3xl shadow-xl border-2 overflow-hidden ${isUnscheduled ? "border-yellow-200" : "border-blue-100"}`}>
                                                <div className={`px-3 sm:px-6 py-4 sm:py-5 flex items-center justify-between flex-wrap gap-3 sm:gap-4 ${isUnscheduled ? "bg-yellow-50/50 border-b border-yellow-100" : "bg-blue-50/30 border-b border-blue-100"}`}>
                                                    <div className="flex items-center gap-3 min-w-0">
                                                        <div className={`p-2.5 rounded-xl shrink-0 ${isUnscheduled ? "bg-yellow-100 text-yellow-600" : "bg-blue-100 text-blue-600"}`}>
                                                            <Calendar size={20} />
                                                        </div>
                                                        <h2 className="text-base sm:text-xl font-bold text-gray-800 truncate">{formatGroupDate(group.date)}</h2>
                                                    </div>
                                                    <span className={`px-3 py-1 rounded-full text-sm font-semibold border ${isUnscheduled ? "bg-yellow-100 text-yellow-700 border-yellow-200" : "bg-blue-100 text-blue-700 border-blue-200"}`}>
                                                        {group.tasks.length} {group.tasks.length === 1 ? "task" : "tasks"}
                                                    </span>
                                                </div>
                                                <MyTasksTable group={group} />
                                            </motion.div>
                                        );
                                    })}
                                </motion.div>
                            )}
                        </AnimatePresence>
                    )}
                </>
            )}

            {/* ── Modals ── */}
            <MultiWorkLogModal
                isOpen={showMultiLog}
                onClose={() => setShowMultiLog(false)}
                projects={visibleProjects}
                onSave={async (date, rows) => {
                    const payload = rows.map((r) => ({ ...r, date, status: r.status || "WORKED" }));
                    await dispatch(saveDailyWorkplan(payload)).unwrap();
                    setShowMultiLog(false);
                    await reloadAfterSave(date);
                }}
            />

            <UpdateGroupModal
                isOpen={updateModalData.isOpen}
                onClose={() => setUpdateModalData({ ...updateModalData, isOpen: false })}
                projects={visibleProjects}
                isEdit={isEdit}
                initialData={updateModalData}
                onSave={async (date, rows) => {
                    const payload = rows.map((r) => ({ ...r, date, status: r.status || "WORKED" }));
                    await dispatch(updateDailyWorkplan(payload)).unwrap();
                    setUpdateModalData((prev) => ({ ...prev, isOpen: false }));
                    await reloadAfterSave(date);
                }}
                onSaveWorklog={async (date, rows) => {
                    const payload = rows.map((r) => ({ ...r, date, status: r.status || "WORKED" }));
                    await dispatch(saveDailyWorkLogBulk(payload)).unwrap();
                    setUpdateModalData((prev) => ({ ...prev, isOpen: false }));
                    await reloadAfterSave(date);
                }}
            />
        </motion.div>
    );
};

export default TaskPlanner;
