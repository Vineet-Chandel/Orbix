// Frontend/src/app/Club/TeamWorkspace/Dashboard/WorkspaceOverviewView.tsx
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
    Users,
    FolderKanban,
    CheckCircle2,
    Clock,
    AlertCircle,
    ListTodo,
    Activity,
    ArrowRight,
    RefreshCw,
    AlertTriangle,
    FileText,
    MessageSquare,
    ChevronRight,
    Megaphone,
} from "lucide-react";
import { workspaceApi } from "../../../../api/workspaceApi";
import { useToast } from "../../../../context/ToastContext";
import type {
    WorkspaceOverviewMetrics,
    WorkspaceDepartmentInsight,
    WorkspaceDepartment,
    WorkspaceActivityEvent,
    MemberCapabilityResolution,
} from "../../../../types/workspace";
import { resolveAccessibleTaskSection } from "../utils/workspaceHelpers";

interface WorkspaceOverviewViewProps {
    clubId: string;
    departments: WorkspaceDepartment[];
    isAdmin: boolean;
    isClubContext?: boolean;
    capabilities?: MemberCapabilityResolution | null;
    onNavigateToSection: (section: "announcements" | "overview" | "departments" | "roster" | "invitations" | "channels" | "all-tasks" | "my-tasks" | "history") => void;
    onSelectDepartment?: (departmentId: string) => void;
}

export const WorkspaceOverviewView: React.FC<WorkspaceOverviewViewProps> = ({
    clubId,
    departments,
    isAdmin,
    isClubContext = false,
    capabilities,
    onNavigateToSection,
    onSelectDepartment,
}) => {
    const toast = useToast();
    const toastRef = useRef(toast);
    useEffect(() => {
        toastRef.current = toast;
    }, [toast]);

    const requestSeqRef = useRef(0);
    const [metrics, setMetrics] = useState<WorkspaceOverviewMetrics | null>(null);
    const [deptInsights, setDeptInsights] = useState<Record<string, WorkspaceDepartmentInsight>>({});
    const [loading, setLoading] = useState<boolean>(true);
    const [refreshing, setRefreshing] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);

    // Filter active departments strictly authorized to this user (prevents leaking restricted departments)
    const isGlobalManager = isAdmin || Boolean(capabilities?.capabilities.departments.viewAll);
    const authorizedDepartments = useMemo(() => {
        return departments.filter((d) => {
            if (d.status === "archived") return false;
            if (isGlobalManager) return true;
            const assignedIds = [
                ...(capabilities?.capabilities.departments.memberDepartmentIds || []),
                ...(capabilities?.leadDepartmentIds || []),
            ];
            return assignedIds.includes(d.id);
        });
    }, [departments, isGlobalManager, capabilities]);

    // Stable serialized department key for dependencies
    const authorizedDeptIdsKey = useMemo(() => {
        return authorizedDepartments.slice(0, 8).map((d) => d.id).sort().join(",");
    }, [authorizedDepartments]);

    const loadData = useCallback(async (isRefresh = false) => {
        if (!clubId) return;
        const reqSeq = ++requestSeqRef.current;

        try {
            if (isRefresh) setRefreshing(true);
            else if (!metrics) setLoading(true);
            setError(null);

            const overviewRes = await workspaceApi.getWorkspaceOverview(clubId);
            if (reqSeq !== requestSeqRef.current) return;

            if (overviewRes?.data) {
                setMetrics(overviewRes.data);
            }

            // Fetch insights only for authorized active departments (up to 8)
            const targetDepts = authorizedDepartments.slice(0, 8);
            if (targetDepts.length > 0) {
                const insightsMap: Record<string, WorkspaceDepartmentInsight> = {};

                await Promise.all(
                    targetDepts.map(async (dept) => {
                        try {
                            const insightRes = await workspaceApi.getDepartmentInsight(dept.id, clubId);
                            if (insightRes?.data) {
                                insightsMap[dept.id] = insightRes.data;
                            }
                        } catch {
                            // Suppress individual department permission errors
                        }
                    })
                );

                if (reqSeq !== requestSeqRef.current) return;
                setDeptInsights(insightsMap);
            } else {
                setDeptInsights({});
            }
        } catch (err: any) {
            if (reqSeq !== requestSeqRef.current) return;
            const msg = err?.message || "Failed to load workspace metrics.";
            console.error("Failed to load workspace overview metrics:", err);
            setError(msg);
            toastRef.current.error(msg);
        } finally {
            if (reqSeq === requestSeqRef.current) {
                setLoading(false);
                setRefreshing(false);
            }
        }
    }, [clubId, authorizedDeptIdsKey, authorizedDepartments]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const formatEventDescription = (evt: WorkspaceActivityEvent) => {
        const actorName = evt.actor ? `${evt.actor.firstName} ${evt.actor.lastName}` : "System";
        const meta = evt.metadata || evt.payload || {};
        switch (evt.eventType) {
            case "task:created":
                return `${actorName} created task "${evt.title || meta.title || "Untitled"}"`;
            case "task:submitted":
                return `${actorName} submitted work for "${evt.title || meta.title || "a task"}"`;
            case "task:approved":
                return `${actorName} approved task "${evt.title || meta.title || "a task"}"`;
            case "task:changes_requested":
                return `${actorName} requested revisions on "${evt.title || meta.title || "a task"}"`;
            case "member:joined":
                return `${actorName} joined the workspace`;
            case "member:role_updated":
                return `${actorName} updated member role`;
            case "department:created":
                return `${actorName} created department "${evt.title || meta.name || ""}"`;
            case "channel:created":
                return `${actorName} created channel #${evt.title || meta.name || ""}`;
            case "document:uploaded":
                return `${actorName} shared file "${evt.title || meta.filename || "document"}"`;
            default:
                return `${actorName} performed action ${evt.eventType.replace(/_/g, " ")}`;
        }
    };

    const getEventIcon = (eventType: string) => {
        if (eventType.startsWith("task:")) {
            return <ListTodo className="w-4 h-4 text-indigo-500" />;
        }
        if (eventType.startsWith("member:")) {
            return <Users className="w-4 h-4 text-emerald-500" />;
        }
        if (eventType.startsWith("channel:")) {
            return <MessageSquare className="w-4 h-4 text-cyan-500" />;
        }
        if (eventType.startsWith("document:")) {
            return <FileText className="w-4 h-4 text-amber-500" />;
        }
        return <Activity className="w-4 h-4 text-slate-500" />;
    };

    const taskSectionTarget = resolveAccessibleTaskSection({
        isClubContext,
        capabilities,
        isAdmin,
    });

    const handleTaskTileClick = () => {
        if (taskSectionTarget) {
            onNavigateToSection(taskSectionTarget);
        }
    };

    if (loading && !metrics) {
        return (
            <div className="space-y-6 animate-pulse">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
                    {[1, 2, 3, 4, 5, 6].map((i) => (
                        <div key={i} className="h-24 bg-slate-100 rounded-xl border-2 border-black" />
                    ))}
                </div>
                <div className="h-56 bg-slate-100 rounded-xl border-2 border-black" />
            </div>
        );
    }

    if (error && !metrics) {
        return (
            <div className="bg-white border-2 border-black rounded-2xl p-8 text-center shadow-neo max-w-md mx-auto my-8 space-y-3">
                <AlertTriangle className="w-8 h-8 text-rose-600 mx-auto" />
                <h3 className="text-base font-semibold text-black">Unable to load workspace overview</h3>
                <p className="text-xs font-semibold text-neutral-600">{error}</p>
                <button
                    onClick={() => loadData(true)}
                    className="px-4 py-2 text-xs font-black bg-[#FFE566] hover:bg-[#fbd83a] border-2 border-black rounded-xl shadow-neo-xs transition"
                >
                    Retry
                </button>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            {/* Compact Header Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="text-lg font-semibold text-black tracking-tight">
                        Workspace Overview
                    </h2>
                    <span className="px-2.5 py-0.5 text-[10px] font-black border border-black rounded-full bg-[#FFE566] text-black">
                        {isGlobalManager
                            ? "Chapter-Wide"
                            : (capabilities?.leadDepartmentIds?.length || 0) > 0
                            ? `Dept Scope (${authorizedDepartments.length})`
                            : "Team Scope"}
                    </span>
                </div>

                <button
                    onClick={() => loadData(true)}
                    disabled={refreshing}
                    className="px-3 py-1.5 text-xs font-black bg-white hover:bg-neutral-100 border-2 border-black rounded-xl shadow-neo-xs flex items-center gap-1.5 transition disabled:opacity-50"
                >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
                    <span>Refresh</span>
                </button>
            </div>

            {/* Latest Announcement Strip */}
            {metrics?.recentAnnouncements && metrics.recentAnnouncements.length > 0 && (
                <div className="bg-[#FFE566] border-2 border-black rounded-xl p-4 shadow-neo-sm space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <Megaphone className="w-4 h-4 text-black shrink-0" />
                            <h4 className="text-xs font-semibold uppercase text-black tracking-wide">
                                Latest Announcement
                            </h4>
                            <span className="text-[10px] font-bold text-neutral-700">
                                #{metrics.recentAnnouncements[0].channelName || "announcements"}
                            </span>
                        </div>
                        <button
                            onClick={() => onNavigateToSection("announcements")}
                            className="text-[11px] font-black text-black hover:underline flex items-center gap-0.5"
                        >
                            <span>View all</span>
                            <ChevronRight className="w-3 h-3" />
                        </button>
                    </div>
                    <p className="text-xs font-bold text-neutral-900 leading-relaxed">
                        {metrics.recentAnnouncements[0].content}
                    </p>
                    <div className="text-[10px] font-semibold text-neutral-700 flex items-center justify-between pt-1 border-t border-black/10">
                        <span>
                            {metrics.recentAnnouncements[0].sender?.firstName ||
                                metrics.recentAnnouncements[0].sender?.username ||
                                "Lead"}
                        </span>
                        <span>
                            {new Date(metrics.recentAnnouncements[0].createdAt).toLocaleDateString([], {
                                month: "short",
                                day: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                            })}
                        </span>
                    </div>
                </div>
            )}

            {/* Metrics Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <button
                    type="button"
                    onClick={() => onNavigateToSection("roster")}
                    className="text-left bg-white border-2 border-black rounded-xl p-3.5 shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] cursor-pointer transition"
                >
                    <div className="flex items-center justify-between text-neutral-500 text-[10px] font-black uppercase">
                        <span>Members</span>
                        <Users className="w-3.5 h-3.5 text-black" />
                    </div>
                    <div className="mt-1.5 text-2xl font-black text-black">
                        {metrics?.totalMembers ?? 0}
                    </div>
                    <p className="mt-0.5 text-[11px] text-emerald-700 font-bold truncate">
                        {metrics?.activeMembers ?? 0} active
                    </p>
                </button>

                <button
                    type="button"
                    onClick={() => onNavigateToSection("departments")}
                    className="text-left bg-white border-2 border-black rounded-xl p-3.5 shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] cursor-pointer transition"
                >
                    <div className="flex items-center justify-between text-neutral-500 text-[10px] font-black uppercase">
                        <span>Departments</span>
                        <FolderKanban className="w-3.5 h-3.5 text-purple-600" />
                    </div>
                    <div className="mt-1.5 text-2xl font-black text-black">
                        {metrics?.totalDepartments ?? authorizedDepartments.length}
                    </div>
                    <p className="mt-0.5 text-[11px] text-neutral-500 font-semibold">
                        Active units
                    </p>
                </button>

                <button
                    type="button"
                    onClick={handleTaskTileClick}
                    className="text-left bg-white border-2 border-black rounded-xl p-3.5 shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] cursor-pointer transition"
                >
                    <div className="flex items-center justify-between text-neutral-500 text-[10px] font-black uppercase">
                        <span>Active Tasks</span>
                        <ListTodo className="w-3.5 h-3.5 text-indigo-600" />
                    </div>
                    <div className="mt-1.5 text-2xl font-black text-black">
                        {metrics?.activeTasks ?? 0}
                    </div>
                    <p className="mt-0.5 text-[11px] text-indigo-600 font-bold truncate">
                        In progress
                    </p>
                </button>

                <button
                    type="button"
                    onClick={handleTaskTileClick}
                    className="text-left bg-white border-2 border-black rounded-xl p-3.5 shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] cursor-pointer transition"
                >
                    <div className="flex items-center justify-between text-neutral-500 text-[10px] font-black uppercase">
                        <span>Completed</span>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    </div>
                    <div className="mt-1.5 text-2xl font-black text-black">
                        {metrics?.completedTasks ?? 0}
                    </div>
                    <p className="mt-0.5 text-[11px] text-emerald-700 font-bold truncate">
                        Approved
                    </p>
                </button>

                <button
                    type="button"
                    onClick={handleTaskTileClick}
                    className={`text-left border-2 border-black rounded-xl p-3.5 shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] cursor-pointer transition ${
                        (metrics?.overdueTasks ?? 0) > 0 ? "bg-red-50" : "bg-white"
                    }`}
                >
                    <div className="flex items-center justify-between text-neutral-500 text-[10px] font-black uppercase">
                        <span>Overdue</span>
                        <AlertCircle className={`w-3.5 h-3.5 ${(metrics?.overdueTasks ?? 0) > 0 ? "text-red-600" : "text-neutral-400"}`} />
                    </div>
                    <div className={`mt-1.5 text-2xl font-black ${(metrics?.overdueTasks ?? 0) > 0 ? "text-red-600" : "text-black"}`}>
                        {metrics?.overdueTasks ?? 0}
                    </div>
                    <p className="mt-0.5 text-[11px] text-neutral-600 font-semibold">
                        {(metrics?.overdueTasks ?? 0) > 0 ? "Needs attention" : "On track"}
                    </p>
                </button>

                <button
                    type="button"
                    onClick={handleTaskTileClick}
                    className={`text-left border-2 border-black rounded-xl p-3.5 shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] cursor-pointer transition ${
                        (metrics?.tasksAwaitingReview ?? 0) > 0 ? "bg-amber-50" : "bg-white"
                    }`}
                >
                    <div className="flex items-center justify-between text-neutral-500 text-[10px] font-black uppercase">
                        <span>Submitted</span>
                        <Clock className={`w-3.5 h-3.5 ${(metrics?.tasksAwaitingReview ?? 0) > 0 ? "text-amber-600" : "text-neutral-400"}`} />
                    </div>
                    <div className={`mt-1.5 text-2xl font-black ${(metrics?.tasksAwaitingReview ?? 0) > 0 ? "text-amber-600" : "text-black"}`}>
                        {metrics?.tasksAwaitingReview ?? 0}
                    </div>
                    <p className="mt-0.5 text-[11px] text-neutral-600 font-semibold">
                        {(metrics?.tasksAwaitingReview ?? 0) > 0 ? "Awaiting review" : "Queue clear"}
                    </p>
                </button>
            </div>

            {/* Department Health Grid */}
            <div className="space-y-3">
                <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-black">
                        Department Health
                    </h3>
                    <button
                        onClick={() => onNavigateToSection("departments")}
                        className="text-xs font-black text-neutral-800 hover:text-black hover:underline flex items-center gap-1"
                    >
                        <span>Manage Departments</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                </div>

                {authorizedDepartments.length === 0 ? (
                    <div className="bg-white border-2 border-black rounded-xl p-6 text-center shadow-neo-sm">
                        <FolderKanban className="w-8 h-8 text-neutral-400 mx-auto mb-2" />
                        <p className="text-xs font-bold text-neutral-700">No departments configured or assigned yet.</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {authorizedDepartments.map((dept) => {
                            const insight = deptInsights[dept.id];
                            const totalSub = insight?.submissionProgress?.total || 0;
                            const approvedSub = insight?.submissionProgress?.approved || 0;
                            const approvalPercent = totalSub > 0 ? Math.round((approvedSub / totalSub) * 100) : 0;

                            return (
                                <div
                                    key={dept.id}
                                    onClick={() => onSelectDepartment?.(dept.id)}
                                    className="bg-white border-2 border-black rounded-xl p-4 shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] transition cursor-pointer flex flex-col justify-between gap-3"
                                >
                                    <div className="space-y-2.5">
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-2 min-w-0">
                                                <div
                                                    className="w-3 h-3 rounded-sm border border-black shrink-0"
                                                    style={{ backgroundColor: dept.color || "#4F46E5" }}
                                                />
                                                <span className="font-black text-sm text-black truncate">
                                                    {dept.name}
                                                </span>
                                            </div>
                                            <span className="text-[10px] font-black px-2 py-0.5 bg-neutral-100 border border-black rounded-md shrink-0">
                                                {insight?.memberCount ?? dept.memberCount ?? 0} members
                                            </span>
                                        </div>

                                        <div className="grid grid-cols-3 gap-2 py-2 border-y border-neutral-200 text-center">
                                            <div>
                                                <div className="text-xs font-black text-neutral-900">
                                                    {insight?.activeTasks ?? 0}
                                                </div>
                                                <div className="text-[10px] text-neutral-500 font-bold uppercase">
                                                    Active
                                                </div>
                                            </div>
                                            <div>
                                                <div className="text-xs font-black text-emerald-700">
                                                    {insight?.completedTasks ?? 0}
                                                </div>
                                                <div className="text-[10px] text-neutral-500 font-bold uppercase">
                                                    Done
                                                </div>
                                            </div>
                                            <div>
                                                <div className={`text-xs font-black ${(insight?.overdueTasks ?? 0) > 0 ? "text-red-600" : "text-neutral-900"}`}>
                                                    {insight?.overdueTasks ?? 0}
                                                </div>
                                                <div className="text-[10px] text-neutral-500 font-bold uppercase">
                                                    Overdue
                                                </div>
                                            </div>
                                        </div>

                                        <div className="space-y-1">
                                            <div className="flex items-center justify-between text-[11px] font-bold text-neutral-600">
                                                <span>Approval Rate ({totalSub} submissions)</span>
                                                <span className="font-black text-black">{approvalPercent}%</span>
                                            </div>
                                            <div className="w-full h-2 bg-neutral-100 border border-black rounded-full overflow-hidden">
                                                <div
                                                    className="h-full bg-[#A6FF70] transition-all duration-300"
                                                    style={{ width: `${approvalPercent}%` }}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Recent Activity Stream */}
            <div className="bg-white border-2 border-black rounded-xl p-5 shadow-neo-sm space-y-3">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <Activity className="w-4 h-4 text-black" />
                        <h3 className="text-sm font-semibold uppercase tracking-wide text-black">
                            Recent Activity
                        </h3>
                    </div>
                    <button
                        onClick={() => onNavigateToSection("history")}
                        className="text-xs font-black text-neutral-800 hover:text-black hover:underline flex items-center gap-1 group"
                    >
                        <span>Full History</span>
                        <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition" />
                    </button>
                </div>

                {(!metrics?.recentActivity || metrics.recentActivity.length === 0) ? (
                    <div className="py-6 text-center text-xs font-semibold text-neutral-500">
                        No recent activity recorded yet in this workspace.
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3 pt-1">
                        {metrics.recentActivity.slice(0, 6).map((evt) => (
                            <div key={evt.id} className="flex items-start gap-2.5 py-2 border-b border-neutral-100">
                                <div className="p-1.5 bg-neutral-100 border border-black rounded-lg shrink-0 mt-0.5">
                                    {getEventIcon(evt.eventType)}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <p className="text-xs font-semibold text-neutral-900 leading-snug">
                                        {formatEventDescription(evt)}
                                    </p>
                                    <div className="flex items-center gap-2 text-[10px] text-neutral-500 mt-0.5">
                                        <span>
                                            {new Date(evt.createdAt).toLocaleDateString([], {
                                                month: "short",
                                                day: "numeric",
                                                hour: "2-digit",
                                                minute: "2-digit",
                                            })}
                                        </span>
                                        {evt.departmentId && (
                                            <span className="font-bold text-neutral-700 bg-neutral-100 px-1.5 py-0.2 rounded border border-neutral-300">
                                                Department
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};
