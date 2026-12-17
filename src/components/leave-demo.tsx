"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";

import { approvalBalanceCoverage, approvalRequestHours } from "@/lib/leave-priority";

import { ModalBackdrop } from "@/components/ui/modal-backdrop";

import {
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ChevronDown,
  ClipboardList,
  Clock3,
  Eye,
  LayoutDashboard,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  LogOut,
  ScanQrCode,
  Upload,
  UsersRound,
  X,
  XCircle,
} from "lucide-react";
import { FormEvent, type CSSProperties, type ReactNode, type RefObject, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { BrandMark } from "@/components/brand-mark";
import { AppsLanding } from "@/components/apps-landing";
import { SubscriptionRequestTasks } from "@/components/subscription-request-tasks";
import { getPortalRoleCapabilities } from "@/app/roles/actions";
import { ROLE_CAPABILITY_ERROR, type PortalRole, type PortalRoleCapabilities } from "@/lib/portal-role-capabilities";
import registerToolbar from "@/components/people-toolbar.module.css";
import { ApprovalBalancePill, ApprovalLeaveBalances, LeavePriorityControls, SickEvidenceNotice } from "@/components/leave-priority-controls";
import { BALANCE_PENDING_STATUS, melbourneToday, type LeaveDecision, type LeavePriorityWorkspace } from "@/lib/leave-priority";
import {
  getCurrentEmployeeSelfProfile,
  getSelectedEmployeeProfile,
  updateCurrentEmployeeSelfProfile,
  updateSelectedEmployeeProfile,
  type CurrentEmployeeSelfProfile,
  type SelectedEmployeeProfile,
} from "@/app/profile/actions";
import {
  createPortalAccount,
  listPortalAccounts,
  resetPortalPassword,
  togglePortalAccount,
  updatePortalLogin,
} from "@/app/accounts/actions";
import {
  listItAssetsForEmployeePreview,
  listMyItAssets,
} from "@/app/assets/employee-actions";
import {
  listEmployeeSubscriptionsForPreview,
  listMySubscriptions,
} from "@/app/subscriptions/employee-actions";
import {
  cancelMyLeaveRequest,
  cancelSelectedEmployeeLeaveRequest,
  decideLeaveRequest,
  deleteLeaveRequestAttachment,
  getLeaveWorkspaceData,
  getLeaveWorkspacePriority,
  submitLeaveRequest,
  submitLeaveRequestForSelectedEmployee,
  type BirthdayCalendarEntry,
  type CheckInCalendarEntry,
  type LeaveAttachment,
  type LeaveCalendarEntry,
  type LeaveWorkspaceData,
  type LeaveWorkspaceRequest,
  type PayrollBalanceReminderCalendarEntry,
  type SubscriptionReviewCalendarEntry,
} from "@/app/leave/actions";
import { signOut } from "@/app/login/actions";
import {
  loadEmployeeWorkScheduleWorkspace,
  requestEmployeeWorkScheduleChange,
  reviewEmployeeWorkScheduleChange,
} from "@/app/work-schedule/actions";
import type { AccountDto } from "@/components/account-management";
import { getOrganisationPersonWorkEmail } from "@/app/people/actions";
import { CheckInRegister } from "@/components/check-in-register";
import { CheckInWorkspace } from "@/components/check-in-workspace";
import { CheckInTasks } from "@/components/check-in-tasks";
import {
  WorkScheduleHome,
  WorkScheduleTasks,
} from "@/components/work-schedule-workflow";
import { useDialogFocus } from "@/components/ui/use-dialog-focus";
import {
  SelfProfileMenu,
  type SelfProfileChanges,
  type SelfProfileData,
} from "@/components/self-profile-menu";
import styles from "@/components/leave-demo.module.css";
import { AttachmentList } from "@/components/leave-attachment-list";
import { uploadLeaveAttachments } from "@/components/leave-attachment-upload";
import { LeaveRequestDialog } from "@/components/leave-request-dialog";
import { LEAVE_ATTACHMENT_ACCEPT, MAX_LEAVE_ATTACHMENTS, validateLeaveAttachmentFiles } from "@/lib/leave-attachments";
import { formatClockTime, TIME_VALUES } from "@/lib/leave-request-options";
import type {
  OrganisationCompany,
  OrganisationPerson,
  OrganisationPersonDraft,
} from "@/components/organisation-tree";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { CheckInResourceLinks } from "@/lib/check-in-register-types";
import type {
  EmployeeWorkingDayTime,
  EmployeeWorkingWeekday,
} from "@/lib/employee-directory-types";
import type {
  WorkScheduleMutationResult,
  WorkScheduleWorkspace,
} from "@/lib/work-schedule-types";

type AppView = "home" | "leave" | "calendar" | "people";
type LeaveSection = "requests" | "approvals" | "balance";

// These capability-gated panels mount only when opened. Keep their calendar,
// spreadsheet and device tooling outside the home route's synchronous bundle.
function PanelLoading() {
  return <p role="status" aria-live="polite" aria-busy="true">Loading workspace…</p>;
}
const AccountManagement = dynamic(() => import("@/components/account-management").then((module) => module.AccountManagement), { loading: PanelLoading });
const AccountsReport = dynamic(() => import("@/components/accounts-report").then((module) => module.AccountsReport), { loading: PanelLoading });
const AssetRegister = dynamic(() => import("@/components/asset-register").then((module) => module.AssetRegister), { loading: PanelLoading });
const CompanyDirectoryReadOnly = dynamic(() => import("@/components/people-company-readonly").then((module) => module.CompanyDirectoryReadOnly), { loading: PanelLoading });
const CompanyAssetsReadOnly = dynamic(() => import("@/components/people-company-readonly").then((module) => module.CompanyAssetsReadOnly), { loading: PanelLoading });
const AnalyticsApiManagement = dynamic(() => import("@/components/analytics-api-management").then((module) => module.AnalyticsApiManagement), { loading: PanelLoading });
const EmployeeDirectory = dynamic(() => import("@/components/employee-directory").then((module) => module.EmployeeDirectory), { loading: PanelLoading });
const EmployeeTeamDirectory = dynamic(() => import("@/components/employee-team-directory").then((module) => module.EmployeeTeamDirectory), { loading: PanelLoading });
const ManagerEmployeeDirectory = dynamic(() => import("@/components/manager-employee-directory").then((module) => module.ManagerEmployeeDirectory), { loading: PanelLoading });
const PayrollBalanceImporter = dynamic(() => import("@/components/payroll-balance-importer").then((module) => module.PayrollBalanceImporter), { loading: PanelLoading });
const SubscriptionCredentialVault = dynamic(() => import("@/components/subscription-credential-vault").then((module) => module.SubscriptionCredentialVault), { loading: PanelLoading });
const SubscriptionRegister = dynamic(() => import("@/components/subscription-register").then((module) => module.SubscriptionRegister), { loading: PanelLoading });
const TeamCalendar = dynamic(() => import("@/components/team-calendar").then((module) => module.TeamCalendar), { loading: PanelLoading });
const PeopleOperationsDemo = dynamic(() => import("@/components/people-operations-demo").then((module) => module.PeopleOperationsDemo), { loading: PanelLoading });
const PerformanceReviewWorkspace = dynamic(() => import("@/components/performance-review-workspace"), { loading: PanelLoading });

function resolveAuthorisedLeaveSection(
  section: LeaveSection,
  canReview: boolean,
  canAccessBalance: boolean,
): LeaveSection {
  if (section === "approvals" && !canReview) return "requests";
  if (section === "balance" && !canAccessBalance) return "requests";
  return section;
}

function revealSelectedLeaveTab(node: HTMLButtonElement | null) {
  if (!node || typeof window === "undefined") return;
  window.requestAnimationFrame(() => {
    if (!node.isConnected) return;
    node.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "nearest",
      inline: "nearest",
    });
  });
}

type RequestStatus = "Pending" | "Approved" | "Declined" | "Cancelled" | typeof BALANCE_PENDING_STATUS;
type LeaveRegisterFilter = "All" | RequestStatus | "Completed";
type AccessRole = PortalRole;

type LeaveRequest = {
  id: string;
  personId?: string;
  employee: string;
  initials: string;
  team: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  dateLabel: string;
  days: number;
  hours?: number;
  fullDayHours?: number;
  startTime?: string;
  endTime?: string;
  approvalRequired: boolean;
  status: RequestStatus;
  submittedAt: string;
  requestedAt?: string;
  approvedBy?: string;
  documentCount?: number;
  assignedReviewerLabel?: string;
  canDecide: boolean;
  /** Server-derived only. A missing capability intentionally fails closed. */
  canCancel: boolean;
  /** Server-derived only. Missing support fails closed. */
  canAttach: boolean;
  employeeNote?: string;
  managerNote?: string;
  evidenceDueDate?: string;
};

// Register-only date classification. Approval, reservations and Calendar keep
// the original status; a past end date does not prove attendance or settlement.
function getLeaveRegisterStatus(request: Pick<LeaveRequest, "status" | "endDate">, today: string): RequestStatus | "Completed" {
  return request.status === "Approved" && request.endDate < today ? "Completed" : request.status;
}

type Profile = {
  id: string;
  name: string;
  initials: string;
  accessRole: AccessRole;
  roleLabel: string;
  team: string;
  manager: string;
  company: OrganisationCompany;
};

type InternalOrgRow = {
  id: string;
  node_kind: "person" | "org_unit" | "vacancy";
  company_key: OrganisationCompany;
  full_name: string | null;
  position_title: string;
  parent_id: string | null;
  sort_order: number;
  is_active: boolean;
  updated_at: string;
  version: number;
};

// The current HR reference charts (PDF and SVG) contain people and reporting
// lines only. These legacy placeholder org-unit cards are not present in
// either reference, so keep them out of the chart without deleting the
// underlying records. Their children are reattached to the nearest real
// person below when the chart DTO is built.
const legacyReferenceOrgUnitLabels = new Set([
  "scheduling team",
  "estimating team",
  "trades team",
  "admin team",
  "cso team",
]);

function isLegacyReferenceOrgUnit(row: InternalOrgRow) {
  return row.node_kind === "org_unit"
    && legacyReferenceOrgUnitLabels.has(row.position_title.trim().toLocaleLowerCase());
}

type HiddenOrganisationParent = { visibleParentId: string | null; parentId: string };

// The org chart skips hidden structural parents (legacy reference units and
// vacancies), so a draft's reportsTo is only the nearest *visible* parent. An
// unchanged visible manager keeps the real parent, and moving someone back to
// the visible manager they left (including Undo) restores their hidden parent.
function resolveOrganisationParent(
  currentParentId: string | null,
  visibleParentId: string | null,
  reportsTo: string | null,
  movedFromHiddenParent?: HiddenOrganisationParent,
) {
  if (reportsTo === visibleParentId) return currentParentId;
  return movedFromHiddenParent?.visibleParentId === reportsTo ? movedFromHiddenParent.parentId : reportsTo;
}

function nextHiddenOrganisationParent(
  currentParentId: string | null,
  visibleParentId: string | null,
  savedParentId: string | null,
  movedFromHiddenParent?: HiddenOrganisationParent,
): HiddenOrganisationParent | undefined {
  if (currentParentId && currentParentId !== visibleParentId && savedParentId !== currentParentId) {
    return { visibleParentId, parentId: currentParentId };
  }
  return movedFromHiddenParent && savedParentId === movedFromHiddenParent.parentId ? undefined : movedFromHiddenParent;
}

type DirectoryState = "connecting" | "live" | "error";

type InitialNavigation = {
  view: AppView;
  section: LeaveSection;
  requestId?: string;
  peopleSection?: "assets" | "accounts" | "accounts-report" | "subscriptions" | "tasks" | "performance";
};

function businessDaysBetween(start: string, end: string) {
  const first = new Date(`${start}T12:00:00`);
  const last = new Date(`${end}T12:00:00`);
  let days = 0;
  for (const current = new Date(first); current <= last; current.setDate(current.getDate() + 1)) {
    if (current.getDay() !== 0 && current.getDay() !== 6) days += 1;
  }
  return days;
}

function isWeekday(date: string) {
  const day = new Date(`${date}T12:00:00`).getDay();
  return day !== 0 && day !== 6;
}

function minutesFromTime(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return (hours * 60) + minutes;
}

function workingHoursBetween(startDate: string, endDate: string, startTime: string, endTime: string) {
  const first = new Date(`${startDate}T12:00:00`);
  const last = new Date(`${endDate}T12:00:00`);
  const selectedStart = minutesFromTime(startTime);
  const selectedEnd = minutesFromTime(endTime);
  let minutes = 0;

  for (const current = new Date(first); current <= last; current.setDate(current.getDate() + 1)) {
    if (current.getDay() === 0 || current.getDay() === 6) continue;
    const currentDate = toIsoDate(current);
    const dayStart = currentDate === startDate ? selectedStart : 6 * 60;
    const dayEnd = currentDate === endDate ? selectedEnd : 18 * 60;
    minutes += Math.max(0, dayEnd - dayStart);
  }

  return Math.round((minutes / 60) * 100) / 100;
}

function formatDuration(request: LeaveRequest) {
  if (request.hours) return `${request.hours} ${request.hours === 1 ? "hour" : "hours"}`;
  return `${request.days} ${request.days === 1 ? "day" : "days"}`;
}


function formatTimeRange(request: LeaveRequest) {
  if (!request.startTime || !request.endTime) return "";
  if (request.startDate !== request.endDate) {
    return `First day from ${formatClockTime(request.startTime)} · last day until ${formatClockTime(request.endTime)}`;
  }
  return `${formatClockTime(request.startTime)}–${formatClockTime(request.endTime)}`;
}

function formatDurationWithTime(request: LeaveRequest) {
  const timeRange = formatTimeRange(request);
  return timeRange ? `${formatDuration(request)} · ${timeRange}` : formatDuration(request);
}


function cancelLeaveTriggerId(requestId: string) {
  return `cancel-leave-${requestId.replace(/[^A-Za-z0-9_-]/g, "-")}`;
}


function formatDateRange(start: string, end: string) {
  const date = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short" });
  const year = new Intl.DateTimeFormat("en-AU", { year: "numeric" });
  const first = new Date(`${start}T12:00:00`);
  const last = new Date(`${end}T12:00:00`);
  if (start === end) return `${date.format(first)} ${year.format(last)}`;
  if (first.getMonth() === last.getMonth()) return `${first.getDate()}–${date.format(last)} ${year.format(last)}`;
  return `${date.format(first)}–${date.format(last)} ${year.format(last)}`;
}

function formatSubmissionDate(value: string) {
  if (!value) return "";
  const submittedAt = new Date(value);
  if (Number.isNaN(submittedAt.valueOf())) return "";
  return new Intl.DateTimeFormat("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Australia/Melbourne",
  }).format(submittedAt);
}

function toIsoDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function nextAvailableLeaveDate() {
  const date = new Date();
  while (date.getDay() === 0 || date.getDay() === 6) date.setDate(date.getDate() + 1);
  return toIsoDate(date);
}

function scrollPageToTop() {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
}

function getApprovalCalendarDays(request: LeaveRequest, expanded = false) {
  const shortMonths = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const first = new Date(`${request.startDate}T12:00:00`);
  const last = new Date(`${request.endDate}T12:00:00`);

  if (expanded) {
    first.setDate(first.getDate() - 21);
    last.setDate(last.getDate() + 21);
  }

  const firstWeekday = first.getDay();
  first.setDate(first.getDate() - (firstWeekday === 0 ? 6 : firstWeekday - 1));
  const lastWeekday = last.getDay();
  last.setDate(last.getDate() + (lastWeekday === 0 ? 0 : 7 - lastWeekday));

  const dayCount = Math.round((last.getTime() - first.getTime()) / 86_400_000) + 1;
  return Array.from({ length: dayCount }, (_, index) => {
    const current = new Date(first);
    current.setDate(first.getDate() + index);
    return {
      iso: toIsoDate(current),
      day: current.getDate(),
      month: shortMonths[current.getMonth()],
      isWeekend: current.getDay() === 0 || current.getDay() === 6,
    };
  });
}

function checkInMilestoneLabel(milestone: CheckInCalendarEntry["milestone"]) {
  if (milestone === "2_week") return "2-week check-in";
  if (milestone === "1_month") return "1-month check-in";
  if (milestone === "2_month") return "2-month stay interview";
  if (milestone === "3_month") return "3-month check-in";
  if (milestone === "6_month_casual") return "6-month casual check-in";
  if (milestone === "6_month") return "6-month check-in";
  return "5-Month No-Surprises Review";
}

function getEmployeePreviewRequests(
  requests: LeaveRequest[],
  profile: Profile,
  organisationRows: InternalOrgRow[],
  canViewReportingSubtree: boolean,
) {
  // Change profile is a Super Admin-only projection. An employee preview is
  // limited to that person's own register, while a manager preview mirrors
  // the manager's approval workspace: their own requests plus every active
  // person beneath them in the reporting tree. Walk through org-unit nodes as
  // well, since a department grouping can sit between a manager and a person.
  const visiblePersonIds = new Set<string>([profile.id]);
  if (canViewReportingSubtree) {
    const childrenByParent = new Map<string, InternalOrgRow[]>();
    organisationRows.forEach((row) => {
      if (!row.is_active || !row.parent_id) return;
      const children = childrenByParent.get(row.parent_id) ?? [];
      children.push(row);
      childrenByParent.set(row.parent_id, children);
    });

    const pendingParents = [profile.id];
    const visited = new Set<string>();
    while (pendingParents.length > 0) {
      const parentId = pendingParents.shift();
      if (!parentId || visited.has(parentId)) continue;
      visited.add(parentId);
      for (const child of childrenByParent.get(parentId) ?? []) {
        pendingParents.push(child.id);
        if (child.node_kind === "person") visiblePersonIds.add(child.id);
      }
    }
  }

  return requests.filter((request) => Boolean(request.personId && visiblePersonIds.has(request.personId)));
}

function initialsForName(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function toLeaveRequest(record: LeaveWorkspaceRequest): LeaveRequest {
  return {
    id: record.id,
    personId: record.personId,
    employee: record.employee,
    initials: initialsForName(record.employee),
    team: record.company === "mam" ? "MAM" : "Equipsy",
    leaveType: record.leaveType,
    startDate: record.startDate,
    endDate: record.endDate,
    dateLabel: formatDateRange(record.startDate, record.endDate),
    days: record.days,
    hours: record.hours,
    fullDayHours: record.fullDayHours,
    startTime: record.startTime,
    endTime: record.endTime,
    approvalRequired: record.approvalRequired,
    status: record.status,
    submittedAt: record.submittedAt,
    assignedReviewerLabel: record.assignedReviewerLabel,
    canDecide: record.canDecide,
    canCancel: record.canCancel === true,
    canAttach: record.canAttach === true,
    employeeNote: record.employeeNote,
    managerNote: record.managerNote,
    evidenceDueDate: record.evidenceDueDate,
  };
}

function toCalendarLeaveRequest(record: LeaveCalendarEntry): LeaveRequest {
  return {
    id: record.id,
    personId: record.personId,
    employee: record.employee,
    initials: initialsForName(record.employee),
    team: `${record.company === "mam" ? "MAM" : "Equipsy"} · ${record.teamName}`,
    leaveType: record.leaveType,
    startDate: record.startDate,
    endDate: record.endDate,
    dateLabel: formatDateRange(record.startDate, record.endDate),
    days: record.days,
    hours: record.hours,
    startTime: record.startTime,
    endTime: record.endTime,
    approvalRequired: true,
    status: record.status,
    submittedAt: "",
    requestedAt: record.requestedAt,
    approvedBy: record.approvedBy,
    documentCount: record.documentCount,
    canDecide: false,
    canCancel: false,
    canAttach: false,
  };
}

export function LeaveDemo({
  initialNavigation,
  isAdmin = false,
  currentPersonId,
  isNonRosterSystemAdmin = false,

  canChangeEmployeeView = false,
  canViewSubscriptions = false,

  canAccessOwnSubscriptions = false,

  canViewTeamCalendar = false,
  canViewSubscriptionReviewCalendar = false,
  canViewAccountsReport = false,
  checkInResources,
  actorCapabilities,
  authActorId,
  performanceReviewEnabled = false,
}: {
  actorCapabilities?: PortalRoleCapabilities;
  authActorId?: string;
  performanceReviewEnabled?: boolean;
  initialNavigation?: InitialNavigation;
  isAdmin?: boolean;
  currentPersonId?: string;
  /**
   * A narrowly authorised platform administrator may operate HR tools without
   * becoming a synthetic employee in the authoritative roster. It has no
   * self-service profile or own-leave workspace.
   */
  isNonRosterSystemAdmin?: boolean;
  /** Server-issued manager/System Admin capability for the safe directory projection. */
  canViewEmployeeDirectory?: boolean;
  /** Server-issued manager/HR/System Admin capability for the complete organisation chart. */
  canViewOrganisation?: boolean;
  canChangeEmployeeView?: boolean;
  /** System-derived manager/HR/System Admin access to the credential-free subscription register. */
  canViewSubscriptions?: boolean;
  canManageSubscriptions?: boolean;
  /** Server-issued access to the encrypted subscription-service credential vault. */
  canManageSubscriptionCredentials?: boolean;
  /** System Admin-only capability to select named credential delegates. */
  canManageSubscriptionCredentialGrants?: boolean;
  /** System Admin-only capability to generate, rotate and revoke analytics keys. */
  canManageAnalyticsApi?: boolean;
  /** System-derived self-service access to the current employee's own subscriptions. */
  canAccessOwnSubscriptions?: boolean;
  /** An active employee can see the self-only Tasks tab even without manager scope. */
  canViewOwnTasks?: boolean;
  /** Server-issued active-employee/System Admin capability for Calendar. */
  canViewTeamCalendar?: boolean;
  /** Server-issued capability for an employee's own subscription review dates. */
  canViewSubscriptionReviewCalendar?: boolean;
  canViewAccountsReport?: boolean;
  checkInResources?: CheckInResourceLinks;
}) {
  const [ownCapabilities, setOwnCapabilities] = useState<PortalRoleCapabilities | null>(actorCapabilities ?? null);
  isAdmin = ownCapabilities?.can_manage_employee_directory === true;
  canChangeEmployeeView = ownCapabilities?.can_change_employee_view === true;

  canViewSubscriptions = ownCapabilities?.can_view_subscription_register === true;

  const directorySupabase = isSupabaseConfigured() ? createClient() : null;
  const isNonRosterSystemAdminWorkspace = isNonRosterSystemAdmin && !currentPersonId;
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [performanceAuthScope, setPerformanceAuthScope] = useState({ actorId: authActorId, active: true });
  const initialView: AppView = initialNavigation?.view === "calendar" && !(canViewTeamCalendar || canViewSubscriptionReviewCalendar)
    ? "home"
    : initialNavigation?.view ?? "home";
  const [activeView, setActiveView] = useState<AppView>(initialView);
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [leaveAttachments, setLeaveAttachments] = useState<LeaveAttachment[]>([]);
  const [calendarEntries, setCalendarEntries] = useState<LeaveRequest[]>([]);
  const [calendarBirthdays, setCalendarBirthdays] = useState<BirthdayCalendarEntry[]>([]);
  const [checkInCalendarEntries, setCheckInCalendarEntries] = useState<CheckInCalendarEntry[]>([]);
  const [subscriptionReviewCalendarEntries, setSubscriptionReviewCalendarEntries] = useState<SubscriptionReviewCalendarEntry[]>([]);
  const [payrollBalanceReminderEntries, setPayrollBalanceReminderEntries] = useState<PayrollBalanceReminderCalendarEntry[]>([]);
  const [canViewSubscriptionReviewCalendarForProfile, setCanViewSubscriptionReviewCalendarForProfile] = useState(canViewSubscriptionReviewCalendar);
  const [canViewPayrollBalanceReminderCalendar, setCanViewPayrollBalanceReminderCalendar] = useState(false);
  const [canImportPayrollBalances, setCanImportPayrollBalances] = useState(false);
  const [canReviewLeaveWorkspace, setCanReviewLeaveWorkspace] = useState(false);
  const [canViewAllLeave, setCanViewAllLeave] = useState(false);
  const [leavePriority, setLeavePriority] = useState<LeavePriorityWorkspace>();
  const [requestForPersonId, setRequestForPersonId] = useState("");
  const [formLeaveType, setFormLeaveType] = useState("");
  const [formStartDate, setFormStartDate] = useState(() => nextAvailableLeaveDate());
  const [formEndDate, setFormEndDate] = useState(() => nextAvailableLeaveDate());
  const [employmentType, setEmploymentType] = useState<LeaveWorkspaceData["employmentType"]>(null);
  const [hasPaidLeaveEntitlement, setHasPaidLeaveEntitlement] = useState(false);
  const [availableLeaveTypes, setAvailableLeaveTypes] = useState<LeaveWorkspaceData["availableLeaveTypes"]>([]);
  const [leaveWorkspaceUsesProfileScope, setLeaveWorkspaceUsesProfileScope] = useState(false);
  const [leaveDataLoading, setLeaveDataLoading] = useState(true);
  const [leaveDataError, setLeaveDataError] = useState("");
  const [workScheduleWorkspace, setWorkScheduleWorkspace] = useState<WorkScheduleWorkspace | null>(null);
  const [workScheduleLoading, setWorkScheduleLoading] = useState(true);
  const [workScheduleError, setWorkScheduleError] = useState("");
  const [selectedRequestId, setSelectedRequestId] = useState(initialNavigation?.requestId ?? "");
  const [mobileRequestDetailOpen, setMobileRequestDetailOpen] = useState(Boolean(initialNavigation?.requestId));
  const [leaveSection, setLeaveSection] = useState<LeaveSection>(initialNavigation?.section ?? "requests");
  const [statusFilter, setStatusFilter] = useState<LeaveRegisterFilter>(initialNavigation?.requestId ? "All" : "Pending");
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [managerNote, setManagerNote] = useState("");
  const [formError, setFormError] = useState("");
  const [cancellationRequestId, setCancellationRequestId] = useState<string | null>(null);
  const [cancellationFocusRequestId, setCancellationFocusRequestId] = useState<string | null>(null);
  const [cancellationError, setCancellationError] = useState("");
  const [cancelledRequestId, setCancelledRequestId] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [isMutating, setIsMutating] = useState(false);
  const [organisationRows, setOrganisationRows] = useState<InternalOrgRow[]>([]);
  const [canEditOrganisation, setCanEditOrganisation] = useState(false);
  const [canManageEmployeeDirectory, setCanManageEmployeeDirectory] = useState(false);
  const [employeeDirectoryRefreshKey, setEmployeeDirectoryRefreshKey] = useState(0);
  const [employeeDirectorySelectedPersonId, setEmployeeDirectorySelectedPersonId] = useState<string | null>(null);
  const [organisationState, setOrganisationState] = useState<DirectoryState>("connecting");
  const [organisationAccessError, setOrganisationAccessError] = useState("");
  const [accounts, setAccounts] = useState<AccountDto[]>([]);
  const [accountsError, setAccountsError] = useState("");
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [selfProfile, setSelfProfile] = useState<CurrentEmployeeSelfProfile | null>(null);
  const [selfProfileLoading, setSelfProfileLoading] = useState(Boolean(currentPersonId));
  const [selfProfileError, setSelfProfileError] = useState("");
  // Private selected-employee details are never derived from the organisation
  // tree. This state is populated only by the HR-authorised server action.
  const [selectedEmployeeProfile, setSelectedEmployeeProfile] = useState<SelectedEmployeeProfile | null>(null);
  const [selectedEmployeeProfileErrorState, setSelectedEmployeeProfileErrorState] = useState<{
    personId: string;
    message: string;
  } | null>(null);
  const [selectedEmployeeProfileReloadKey, setSelectedEmployeeProfileReloadKey] = useState(0);
  const [selectedRoleState, setSelectedRoleState] = useState<{ personId: string; capabilities: PortalRoleCapabilities | null; error: string } | null>(null);
  const [selectedRoleReloadKey, setSelectedRoleReloadKey] = useState(0);
  // This is intentionally UI-only. It never changes the authenticated user or
  // the capability checks that protect HR records and organisation writes.
  const [previewPersonId, setPreviewPersonId] = useState("");
  const [contactScopeEpoch, setContactScopeEpoch] = useState(0);
  // The preview loader is a stable no-argument callback for the employee
  // directory component. It carries only the selected preview id; the server
  // action rechecks the real System Admin capability and active target.
  const loadPreviewEmployeeDevices = useCallback(
    () => listItAssetsForEmployeePreview(previewPersonId),
    [previewPersonId],
  );
  const loadPreviewEmployeeSubscriptions = useCallback(
    () => listEmployeeSubscriptionsForPreview(previewPersonId),
    [previewPersonId],
  );
  const [profilePickerOpen, setProfilePickerOpen] = useState(false);
  const [profilePickerQuery, setProfilePickerQuery] = useState("");
  const leaveRefreshSequence = useRef(0);
  const leaveSubmission = useRef<{ fingerprint: string; key: string } | null>(null);
  const workScheduleRefreshSequence = useRef(0);
  const profileScopeEpoch = useRef(0);
  const workScheduleWorkspaceRef = useRef<WorkScheduleWorkspace | null>(null);
  const profilePickerDialogRef = useRef<HTMLElement>(null);
  const profilePickerSearchRef = useRef<HTMLInputElement>(null);
  const closeProfilePicker = useCallback(() => setProfilePickerOpen(false), []);
  const closeLeaveRequestForm = useCallback(() => setShowRequestForm(false), []);
  const closeMobileRequestDetail = useCallback(() => setMobileRequestDetailOpen(false), []);

  // Initial self capabilities were parsed on the server. Every later scope
  // must complete its own capability load before protected reads can start.
  const dataRoleCapabilities = previewPersonId || contactScopeEpoch !== 0 || selectedRoleReloadKey !== 0
    ? selectedRoleState?.personId === previewPersonId && selectedRoleState.error === ""
      ? selectedRoleState.capabilities
      : null
    : ownCapabilities;

  useEffect(() => {
    if (!performanceReviewEnabled || !authActorId || !directorySupabase) return;
    const { data: { subscription } } = directorySupabase.auth.onAuthStateChange((event: AuthChangeEvent, session: Session | null) => {
      if (event === "SIGNED_OUT" || !session?.user || session.user.id !== authActorId) {
        setPerformanceAuthScope((scope) => ({ ...scope, active: false }));
      }
    });
    return () => subscription.unsubscribe();
  }, [authActorId, directorySupabase, performanceReviewEnabled]);

  useDialogFocus(
    profilePickerOpen,
    profilePickerDialogRef,
    profilePickerSearchRef,
    closeProfilePicker,
  );

  const handleSignOut = useCallback(async () => {
    if (isSigningOut) return;

    setIsSigningOut(true);
    try {
      await Promise.allSettled([
        signOut(),
        directorySupabase?.auth.signOut({ scope: "local" }) ?? Promise.resolve(),
      ]);
    } finally {
      // Use a document navigation instead of relying on the current React tree
      // to render the Server Action redirect. This guarantees a fresh unauthenticated
      // request after the Supabase cookies have been cleared.
      window.setTimeout(() => window.location.replace("/login"), 150);
    }
  }, [directorySupabase, isSigningOut]);

  const refreshLeaveWorkspace = useCallback(async () => {
    if (contactScopeEpoch !== profileScopeEpoch.current || dataRoleCapabilities?.account_status !== "active") return;
    const requestSequence = leaveRefreshSequence.current + 1;
    const requestEpoch = contactScopeEpoch;
    leaveRefreshSequence.current = requestSequence;
    const isCurrent = () => requestSequence === leaveRefreshSequence.current
      && requestEpoch === profileScopeEpoch.current;
    setLeaveDataLoading(true);
    try {
      const data = await getLeaveWorkspaceData(previewPersonId || undefined, "register");
      // A save, a safe Realtime invalidation and an initial load can overlap.
      // Only the newest role-scoped response may update calendar data.
      if (!isCurrent()) return;
      setRequests(data.requests.map(toLeaveRequest));
      setLeavePriority(data.priority);
      setLeaveAttachments(data.attachments);
      setCalendarEntries(data.calendarEntries.map(toCalendarLeaveRequest));
      setCalendarBirthdays(data.birthdayEntries);
      setCheckInCalendarEntries(data.checkInEntries);
      setSubscriptionReviewCalendarEntries(data.subscriptionReviewEntries);
      setPayrollBalanceReminderEntries(data.payrollBalanceReminderEntries);
      setCanViewSubscriptionReviewCalendarForProfile(data.canViewSubscriptionReviewCalendar);
      setCanViewPayrollBalanceReminderCalendar(data.canViewPayrollBalanceReminderCalendar);
      setCanImportPayrollBalances(data.canImportPayrollBalances);
      setCanReviewLeaveWorkspace(data.canReviewLeave);
      setCanViewAllLeave(data.canViewAllLeave);
      setEmploymentType(data.employmentType);
      setHasPaidLeaveEntitlement(data.hasPaidLeaveEntitlement);
      setAvailableLeaveTypes(data.availableLeaveTypes);
      setLeaveWorkspaceUsesProfileScope(data.isProfilePreview);
      setLeaveDataError(data.warning ?? "");
      if (!data.priority) {
        void Promise.resolve().then(() => getLeaveWorkspacePriority(previewPersonId || undefined)).then((result) => {
          if (!isCurrent()) return;
          setLeavePriority(result.priority);
          setAvailableLeaveTypes(result.availableLeaveTypes);
          setLeaveDataError([data.warning, result.warning].filter(Boolean).join(" "));
          if (result.priority) {
            const metadata = new Map(result.priority.requests.map((request) => [request.id, request]));
            setRequests(data.requests.map((request) => toLeaveRequest({
              ...request,
              canAttach: metadata.get(request.id)?.canAttach === true,
              evidenceDueDate: metadata.get(request.id)?.evidenceDueDate ?? undefined,
              fullDayHours: metadata.get(request.id)?.fullDayHours,
            })));
          }
        }).catch(() => {
          if (isCurrent()) setLeaveDataError([data.warning, "Leave balances and team requests are temporarily unavailable."].filter(Boolean).join(" "));
        });
      }
    } catch {
      if (!isCurrent()) return;
      // Do not leave a previously authorised calendar visible after a session,
      // access, or projection failure. The next successful role-scoped load
      // repopulates it.
      setRequests([]);
      setLeaveAttachments([]);
      setCalendarEntries([]);
      setCalendarBirthdays([]);
      setCheckInCalendarEntries([]);
      setSubscriptionReviewCalendarEntries([]);
      setPayrollBalanceReminderEntries([]);
      setCanViewSubscriptionReviewCalendarForProfile(false);
      setCanViewPayrollBalanceReminderCalendar(false);
      setCanImportPayrollBalances(false);
      setSelectedRequestId("");
      setCancellationRequestId(null);
      setCancellationFocusRequestId(null);
      setCancellationError("");
      setCanReviewLeaveWorkspace(false);
      setCanViewAllLeave(false);
      setEmploymentType(null);
      setHasPaidLeaveEntitlement(false);
      setAvailableLeaveTypes([]);
      setLeavePriority(undefined);
      setLeaveWorkspaceUsesProfileScope(false);
      setLeaveDataError("Leave records could not be loaded. Refresh and try again.");
    } finally {
      if (isCurrent()) setLeaveDataLoading(false);
    }
  }, [contactScopeEpoch, dataRoleCapabilities, previewPersonId]);

  const refreshWorkScheduleWorkspace = useCallback(async () => {
    if (contactScopeEpoch !== profileScopeEpoch.current || dataRoleCapabilities?.account_status !== "active") return;
    const requestSequence = workScheduleRefreshSequence.current + 1;
    const requestEpoch = contactScopeEpoch;
    const hadWorkspace = workScheduleWorkspaceRef.current !== null;
    workScheduleRefreshSequence.current = requestSequence;
    if (!hadWorkspace) setWorkScheduleLoading(true);
    setWorkScheduleError("");

    try {
      const result = await loadEmployeeWorkScheduleWorkspace(previewPersonId || undefined);
      if (
        requestSequence !== workScheduleRefreshSequence.current
        || requestEpoch !== profileScopeEpoch.current
      ) return;

      if (!result.ok) {
        // Authorization, target and data-shape failures fail closed. A narrowly
        // classified transient upstream failure may retain the already scoped
        // workspace so background refresh cannot destroy an in-progress form.
        if (result.kind !== "transient") {
          workScheduleWorkspaceRef.current = null;
          setWorkScheduleWorkspace(null);
        }
        setWorkScheduleError(result.message);
        return;
      }

      workScheduleWorkspaceRef.current = result.workspace;
      setWorkScheduleWorkspace(result.workspace);
    } catch {
      if (
        requestSequence !== workScheduleRefreshSequence.current
        || requestEpoch !== profileScopeEpoch.current
      ) return;
      if (!hadWorkspace) {
        workScheduleWorkspaceRef.current = null;
        setWorkScheduleWorkspace(null);
      }
      setWorkScheduleError("Work schedule details could not be loaded. Refresh and try again.");
    } finally {
      if (
        requestSequence === workScheduleRefreshSequence.current
        && requestEpoch === profileScopeEpoch.current
      ) setWorkScheduleLoading(false);
    }
  }, [contactScopeEpoch, dataRoleCapabilities, previewPersonId]);

  const submitWorkScheduleRequest = useCallback(async (
    workingWeekdays: EmployeeWorkingWeekday[],
    workingDayTimes: EmployeeWorkingDayTime[],
    reason: string,
  ): Promise<WorkScheduleMutationResult> => {
    const actionEpoch = contactScopeEpoch;
    if (actionEpoch !== profileScopeEpoch.current) return { ok: false, message: "The active profile changed. Open the schedule again." };
    const result = await requestEmployeeWorkScheduleChange({
      workingWeekdays,
      workingDayTimes,
      reason,
      previewPersonId: previewPersonId || undefined,
    });
    if (actionEpoch !== profileScopeEpoch.current) {
      return { ok: false, message: "The active profile changed. Open the schedule again." };
    }
    if (result.ok) void refreshWorkScheduleWorkspace();
    return result;
  }, [contactScopeEpoch, previewPersonId, refreshWorkScheduleWorkspace]);

  const loadAccounts = useCallback(async () => {
    const epoch = contactScopeEpoch;
    if (epoch !== profileScopeEpoch.current) return;
    if (dataRoleCapabilities?.can_manage_accounts !== true) {
      setAccounts([]);
      setAccountsError("");
      setAccountsLoading(false);
      return;
    }
    setAccountsLoading(true);
    try {
      const nextAccounts = await listPortalAccounts();
      if (epoch !== profileScopeEpoch.current) return;
      setAccounts(nextAccounts);
      setAccountsError("");
    } catch (error) {
      if (epoch === profileScopeEpoch.current) setAccountsError(error instanceof Error ? error.message : "Accounts could not be loaded.");
    } finally {
      if (epoch === profileScopeEpoch.current) setAccountsLoading(false);
    }
  }, [contactScopeEpoch, dataRoleCapabilities]);

  const loadOrganisation = useCallback(async () => {
    if (!directorySupabase) return;
    const epoch = profileScopeEpoch.current;
    const [
      { data: rows, error },
      { data: canEdit, error: canEditError },
      { data: canManageEmployeeDirectory, error: canManageEmployeeDirectoryError },
    ] = await Promise.all([
      directorySupabase
        .from("internal_org_people")
        .select("id,node_kind,company_key,full_name,position_title,parent_id,sort_order,is_active,updated_at,version")
        .order("sort_order", { ascending: true })
        .order("position_title", { ascending: true }),
      directorySupabase.rpc("can_edit_internal_org"),
      directorySupabase.rpc("can_manage_employee_directory"),
    ]);

    if (epoch !== profileScopeEpoch.current) return;

    if (error) {
      setOrganisationState("error");
      setOrganisationAccessError("");
      return;
    }
    setOrganisationRows((rows ?? []) as InternalOrgRow[]);
    setCanEditOrganisation(canEdit === true);
    setCanManageEmployeeDirectory(canManageEmployeeDirectory === true);
    setOrganisationAccessError(canEditError || canManageEmployeeDirectoryError
      ? "Some People permissions could not be loaded. Retry before making changes."
      : "");
    setOrganisationState("live");
  }, [directorySupabase]);

  const reviewWorkScheduleRequest = useCallback(async (
    requestId: string,
    decision: "approved" | "declined",
    reason: string,
  ): Promise<WorkScheduleMutationResult> => {
    const actionEpoch = contactScopeEpoch;
    if (actionEpoch !== profileScopeEpoch.current) return { ok: false, message: "The active profile changed. Open the request again." };
    const result = await reviewEmployeeWorkScheduleChange({ requestId, decision, reason });
    if (actionEpoch !== profileScopeEpoch.current) {
      return { ok: false, message: "The active profile changed. Open the request again." };
    }
    if (result.ok) {
      void Promise.allSettled([
        refreshWorkScheduleWorkspace(),
        loadOrganisation(),
      ]);
    }
    return result;
  }, [contactScopeEpoch, loadOrganisation, refreshWorkScheduleWorkspace]);

  const loadSelfProfile = useCallback(async () => {
    if (!currentPersonId) {
      setSelfProfile(null);
      setSelfProfileLoading(false);
      setSelfProfileError("");
      return;
    }

    setSelfProfileLoading(true);
    try {
      setSelfProfile(await getCurrentEmployeeSelfProfile());
      setSelfProfileError("");
    } catch (error) {
      // Do not substitute organisation-tree fields for the private profile
      // DTO. A failed self-only lookup must not accidentally display or save
      // another person's contact data.
      setSelfProfile(null);
      setSelfProfileError(error instanceof Error
        ? error.message
        : "Your profile could not be loaded. Retry before editing it.");
    } finally {
      setSelfProfileLoading(false);
    }
  }, [currentPersonId]);

  useEffect(() => {
    if (!directorySupabase) return;
    let mounted = true;
    let refreshTimer: number | undefined;
    refreshTimer = window.setTimeout(() => void loadOrganisation(), 0);
    const channel = directorySupabase
      .channel("internal:organisation")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "internal_org_people",
          select: ["id", "version"],
        },
        () => {
          if (!mounted) return;
          setEmployeeDirectoryRefreshKey((current) => current + 1);
          // HR contact edits deliberately touch only the person's safe public
          // org row. Refresh the authenticated person's self-only DTO too so
          // their top-right card stays current without publishing any private
          // fields through Realtime.
          void loadSelfProfile();
          void refreshWorkScheduleWorkspace();
          // Date-of-birth updates also touch this safe public organisation row.
          // Treat that event only as an invalidation signal: the calendar
          // re-reads its narrow birthday DTO and never receives private values
          // from the Realtime payload.
          void refreshLeaveWorkspace();
          window.clearTimeout(refreshTimer);
          refreshTimer = window.setTimeout(() => void loadOrganisation(), 120);
        },
      )
      .subscribe();

    return () => {
      mounted = false;
      window.clearTimeout(refreshTimer);
      void directorySupabase.removeChannel(channel);
    };
  }, [directorySupabase, loadOrganisation, loadSelfProfile, refreshLeaveWorkspace, refreshWorkScheduleWorkspace]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadAccounts(), 0);
    return () => window.clearTimeout(timer);
  }, [loadAccounts]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadSelfProfile(), 0);
    return () => window.clearTimeout(timer);
  }, [loadSelfProfile]);

  useEffect(() => {
    const timer = window.setTimeout(() => void refreshLeaveWorkspace(), 0);
    return () => window.clearTimeout(timer);
  }, [refreshLeaveWorkspace]);

  useEffect(() => {
    const timer = window.setTimeout(() => void refreshWorkScheduleWorkspace(), 0);
    return () => window.clearTimeout(timer);
  }, [refreshWorkScheduleWorkspace]);

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refreshWorkScheduleWorkspace();
    };
    const interval = window.setInterval(refreshWhenVisible, 30_000);
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [refreshWorkScheduleWorkspace]);

  useEffect(() => {
    if (!directorySupabase) return;
    let refreshTimer: number | undefined;
    const channel = directorySupabase
      .channel("internal:leave-refresh")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "leave_requests",
        },
        () => {
          // Never use a Realtime payload as UI data: it may contain private
          // leave notes. Treat the event only as a signal to reload the
          // role-scoped server DTOs.
          window.clearTimeout(refreshTimer);
          refreshTimer = window.setTimeout(() => void refreshLeaveWorkspace(), 160);
        },
      )
      .subscribe();

    return () => {
      window.clearTimeout(refreshTimer);
      void directorySupabase.removeChannel(channel);
    };
  }, [directorySupabase, refreshLeaveWorkspace]);

  const organisationPeople = useMemo<OrganisationPerson[]>(() => {
    const rowsById = new Map(organisationRows.map((row) => [row.id, row]));
    const visibleRows = organisationRows.filter(
      (row) => row.node_kind !== "vacancy" && !isLegacyReferenceOrgUnit(row),
    );
    const visibleIds = new Set(visibleRows.map((row) => row.id));
    const nearestVisibleParentId = (row: InternalOrgRow) => {
      const seen = new Set<string>();
      let parentId = row.parent_id;
      while (parentId && !seen.has(parentId)) {
        seen.add(parentId);
        if (visibleIds.has(parentId)) return parentId;
        parentId = rowsById.get(parentId)?.parent_id ?? null;
      }
      return null;
    };

    return visibleRows.map((row) => ({
      id: row.id,
      name: row.node_kind === "org_unit" ? row.position_title : row.full_name ?? "Unnamed person",
      position: row.node_kind === "org_unit" ? "" : row.position_title,
      company: row.company_key,
      reportsTo: nearestVisibleParentId(row),
      kind: row.node_kind === "org_unit" ? "org_unit" : "person",
      sortOrder: row.sort_order,
      isActive: row.is_active,
      version: row.version,
    }));
  }, [organisationRows]);
  const hiddenOrganisationParentsRef = useRef(new Map<string, HiddenOrganisationParent>());
  const directoryProfiles = useMemo<Profile[]>(() => {
    const rowsById = new Map(organisationRows.map((row) => [row.id, row]));
    const managerFor = (row: InternalOrgRow) => {
      const visited = new Set<string>();
      let parentId = row.parent_id;
      while (parentId && !visited.has(parentId)) {
        visited.add(parentId);
        const parent = rowsById.get(parentId);
        if (!parent) return "";
        if (parent.node_kind === "person" && parent.is_active) return parent.full_name ?? "";
        parentId = parent.parent_id;
      }
      return "";
    };
    return organisationRows
      .filter((row) => row.node_kind === "person" && row.is_active && row.full_name)
      .map((row) => {
        return {
          id: row.id,
          name: row.full_name ?? "Unnamed person",
          initials: initialsForName(row.full_name ?? ""),
          // Organisation structure is a reporting relationship, not an
          // authority grant. Keep every directory candidate fail-closed until
          // the server-projected capability for the active/previewed profile
          // is available below. In particular, a title containing “HR” or a
          // person with direct reports must never create UI authority.
          accessRole: "employee",
          roleLabel: row.position_title,
          team: row.company_key === "mam" ? "MAM" : "Equipsy",
          manager: managerFor(row),
          company: row.company_key,
        };
      });
  }, [organisationRows]);
  const canPreviewEmployeeAccess = isAdmin && canChangeEmployeeView && canManageEmployeeDirectory;
  const selectedPreviewCandidate = canPreviewEmployeeAccess && previewPersonId
    ? directoryProfiles.find((profile) => profile.id === previewPersonId)
    : undefined;
  const selectedPreviewPersonId = selectedPreviewCandidate?.id ?? "";
  // Check the actual target's Accounts Report grant: System Admin preview must
  // mirror Jackie's tabs, not grant the report to every previewed account.
  const [previewAccountsReportAccess, setPreviewAccountsReportAccess] = useState<{personId: string; allowed: boolean} | null>(null);
  useEffect(() => {
    if (!selectedPreviewPersonId || !directorySupabase) return;
    let cancelled = false;
    void directorySupabase.rpc("can_view_accounts_employee_report_for_preview", { p_person_id: selectedPreviewPersonId })
      .then(({data, error}: { data: boolean | null; error: { message?: string } | null }) => {
        if (!cancelled) setPreviewAccountsReportAccess({
          personId: selectedPreviewPersonId,
          allowed: !error && data === true,
        });
      }).catch(() => {
        if (!cancelled) setPreviewAccountsReportAccess({personId: selectedPreviewPersonId, allowed: false});
      });
    return () => { cancelled = true; };
  }, [selectedPreviewPersonId, directorySupabase]);
  const selectedEmployeeProfileError = selectedEmployeeProfileErrorState?.personId === selectedPreviewPersonId
    ? selectedEmployeeProfileErrorState.message
    : "";
  const profilePickerResults = useMemo(() => {
    const search = profilePickerQuery.trim().toLocaleLowerCase();
    const candidates = search
      ? directoryProfiles.filter((profile) => [profile.name, profile.roleLabel, profile.team, profile.manager].join(" ").toLocaleLowerCase().includes(search))
      : directoryProfiles;
    return candidates.slice(0, 80);
  }, [directoryProfiles, profilePickerQuery]);

  useEffect(() => {
    let cancelled = false;
    if (!selectedPreviewPersonId) return;

    void getSelectedEmployeeProfile(selectedPreviewPersonId)
      .then((profile) => {
        if (!cancelled && profile.personId === selectedPreviewPersonId) {
          setSelectedEmployeeProfile(profile);
          setSelectedEmployeeProfileErrorState(null);
        }
      })
      .catch((error) => {
        // The org-tree fallback below has no private contact fields and stays
        // disabled. The server action independently re-checks HR authority.
        if (!cancelled) {
          setSelectedEmployeeProfileErrorState({
            personId: selectedPreviewPersonId,
            message: error instanceof Error
              ? error.message
              : "This employee profile could not be loaded. Retry before editing it.",
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [employeeDirectoryRefreshKey, selectedEmployeeProfileReloadKey, selectedPreviewPersonId]);

  useEffect(() => {
    if (!selectedPreviewPersonId && contactScopeEpoch === 0 && selectedRoleReloadKey === 0) return;
    let cancelled = false;
    const epoch = profileScopeEpoch.current;
    void getPortalRoleCapabilities(selectedPreviewPersonId || undefined).then((result) => {
      if (cancelled || epoch !== profileScopeEpoch.current) return;
      if (!selectedPreviewPersonId) setOwnCapabilities(result.ok ? result.capabilities : null);
      setSelectedRoleState({ personId: selectedPreviewPersonId ?? "", capabilities: result.ok ? result.capabilities : null, error: result.ok ? "" : ROLE_CAPABILITY_ERROR });
    }).catch(() => {
      if (!cancelled && epoch === profileScopeEpoch.current) {
        if (!selectedPreviewPersonId) setOwnCapabilities(null);
        setSelectedRoleState({ personId: selectedPreviewPersonId ?? "", capabilities: null, error: ROLE_CAPABILITY_ERROR });
      }
    });
    return () => { cancelled = true; };
  }, [contactScopeEpoch, employeeDirectoryRefreshKey, selectedRoleReloadKey, selectedPreviewPersonId]);

  useEffect(() => {
    if (organisationState !== "live" || !previewPersonId || selectedPreviewCandidate) return;
    const timer = window.setTimeout(() => {
      profileScopeEpoch.current += 1;
      setContactScopeEpoch(profileScopeEpoch.current);
      workScheduleRefreshSequence.current += 1;
      setIsMutating(false);
      setSelectedRoleState(null);
      leaveRefreshSequence.current += 1;
      setPreviewPersonId("");
      setSelectedEmployeeProfile(null);
      setSelectedEmployeeProfileErrorState(null);
      workScheduleWorkspaceRef.current = null;
      setWorkScheduleWorkspace(null);
      setWorkScheduleError("");
      setWorkScheduleLoading(true);
      setRequests([]);
      setLeaveAttachments([]);
      setCalendarEntries([]);
      setCalendarBirthdays([]);
      setCheckInCalendarEntries([]);
      setSubscriptionReviewCalendarEntries([]);
      setCanViewSubscriptionReviewCalendarForProfile(false);
      setCanReviewLeaveWorkspace(false);
      setCanViewAllLeave(false);
      setEmploymentType(null);
      setHasPaidLeaveEntitlement(false);
      setAvailableLeaveTypes([]);
      setLeavePriority(undefined);
      setLeaveWorkspaceUsesProfileScope(false);
      setLeaveDataError("");
      setLeaveDataLoading(true);
      setActiveView("home");
      setToast("That employee profile is no longer available. Returned to Super Admin.");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [organisationState, previewPersonId, selectedPreviewCandidate]);

  useEffect(() => {
    if (!cancellationRequestId || isMutating) return;

    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const requestId = cancellationRequestId;
      setCancellationRequestId(null);
      setCancellationFocusRequestId(requestId);
      setCancellationError("");
    };

    window.addEventListener("keydown", handleKeydown);
    return () => window.removeEventListener("keydown", handleKeydown);
  }, [cancellationRequestId, isMutating]);

  useLayoutEffect(() => {
    if (!cancellationFocusRequestId || cancellationRequestId) return;
    const trigger = document.getElementById(cancelLeaveTriggerId(cancellationFocusRequestId));
    if (!(trigger instanceof HTMLButtonElement)) return;
    trigger.focus({ preventScroll: true });
  }, [cancellationFocusRequestId, cancellationRequestId]);

  const signedInProfile = directoryProfiles.find((profile) => profile.id === currentPersonId)
    ?? (isNonRosterSystemAdminWorkspace ? {
      id: "platform-system-administrator",
      name: "System administrator",
      initials: "SA",
      accessRole: "system_admin" as const,
      roleLabel: "Platform administrator",
      team: "Platform administration",
      manager: "",
      company: "mam" as const,
    } : undefined);
  if (!signedInProfile) {
    return <DirectoryLoading
      state={organisationState === "live" ? "unlinked" : organisationState}
      onRetry={() => void loadOrganisation()}
      onSignOut={() => void handleSignOut()}
      signingOut={isSigningOut}
    />;
  }
  // These are server-projected capabilities for the real signed-in session,
  // not guesses from the employee's title or position in the organisation
  // tree. The visible People sections are selected from this role matrix.
  // `can_view_employee_directory` is the role capability, rather than a
  // data-dependent Check-in scope. A valid manager with no current reports
  // must still receive the manager workspace (with empty Check-ins/Tasks),
  // instead of being presented as an employee.
  const controlledAccessRole: AccessRole = ownCapabilities?.app_role ?? "employee";
  const adminProfile: Profile = { ...signedInProfile, accessRole: controlledAccessRole };

  const activeCapabilities = previewPersonId && !selectedPreviewCandidate ? null : dataRoleCapabilities;
  const selectedCapabilities = selectedPreviewCandidate ? activeCapabilities : null;
  const rolePermissionsError = selectedRoleState?.personId === (selectedPreviewPersonId ?? "") ? selectedRoleState.error : "";
  const scopeIsCurrent = () => contactScopeEpoch === profileScopeEpoch.current;
  const scopedCheckInResources = checkInResources ? { ...checkInResources, canApproveEmploymentDecisions: activeCapabilities?.can_approve_employment_decisions === true } : undefined;
  const previewProfile: Profile | undefined = selectedPreviewCandidate
    ? {
        ...selectedPreviewCandidate,
        accessRole: selectedCapabilities?.app_role ?? "employee",
      }
    : undefined;
  const isPreviewingEmployeeAccess = Boolean(previewProfile);
  const activeProfile = previewProfile ?? adminProfile;
  // Real employees use the no-argument self-service action, which derives the
  // owner from auth.uid(). A Super Admin preview uses a separate read-only
  // target action that checks the Change profile capability and returns the
  // same safe DTO the selected employee would see.
  const hasSelfResourceDirectory = activeProfile.accessRole === "employee"
    || activeProfile.accessRole === "manager" || activeProfile.accessRole === "account";
  const canLoadOwnDevices = !isPreviewingEmployeeAccess
    && hasSelfResourceDirectory
    && Boolean(currentPersonId && activeProfile.id === currentPersonId);
  const employeeDirectoryDeviceLoader = hasSelfResourceDirectory
    ? isPreviewingEmployeeAccess && selectedPreviewPersonId
      ? loadPreviewEmployeeDevices
      : canLoadOwnDevices
        ? listMyItAssets
        : undefined
    : undefined;
  const employeeDirectorySubscriptionLoader = hasSelfResourceDirectory
    ? isPreviewingEmployeeAccess && selectedPreviewPersonId
      ? canViewSubscriptions
        ? loadPreviewEmployeeSubscriptions
        : undefined
      : canAccessOwnSubscriptions
        ? listMySubscriptions
        : undefined
    : undefined;
  // Every active profile receives Calendar. The server projections scope an
  // employee preview to that person's leave and Check-ins plus birthdays;
  // browser role labels never decide which events are returned.
  const canViewTeamCalendarForActiveProfile = canViewTeamCalendar;
  const canViewPayrollBalanceReminderForActiveProfile = canViewPayrollBalanceReminderCalendar
    && !isPreviewingEmployeeAccess;
  const canViewActiveWorkspaceCalendar = Boolean(activeCapabilities) && (canViewTeamCalendarForActiveProfile
    || canViewSubscriptionReviewCalendarForProfile
    || canViewPayrollBalanceReminderForActiveProfile);
  const calendarHidesTeamEvents = !canViewTeamCalendarForActiveProfile
    && (canViewSubscriptionReviewCalendarForProfile || canViewPayrollBalanceReminderForActiveProfile);
  // Change profile changes what the System Admin sees, not their real server
  // authority. Returning to their own profile restores the complete admin
  // workspace. Server Actions and RPCs still re-authorise the real session.
  const showHrWorkspace = activeCapabilities?.can_manage_employee_directory === true;
  const canEditActiveOrganisation = canEditOrganisation && activeCapabilities?.can_edit_organisation_chart === true;
  const hasManagerPeopleWorkspace = activeCapabilities?.can_view_employee_directory === true;
  const showManagerDirectory = activeProfile.accessRole === "manager"
    && hasManagerPeopleWorkspace;
  // Separate Account viewing grants do not confer HR, asset or review management.
  const showCompanyReadOnly = activeProfile.accessRole === "account"
    && activeCapabilities?.can_view_employee_directory === true;
  const showManagerCheckIns = activeProfile.accessRole === "manager"
    && activeCapabilities?.can_view_check_in_workspace === true;

  // Change profile mirrors the selected employee's role-level tabs. The real
  // session still authorises every RPC, but an employee preview must not show
  // Organisation or the company-wide subscription register merely because
  // the signed-in System Admin can access them. Explicit credential delegates
  // retain their deliberately smaller vault surface in their own workspace.
  const showOrganisationChart = activeCapabilities?.can_view_organisation_chart === true;
  const showSubscriptionRegister = activeCapabilities?.can_view_subscription_register === true
    || activeCapabilities?.can_manage_subscription_credentials === true;
  const previewScopedManagerPersonId = isPreviewingEmployeeAccess
    && activeProfile.accessRole === "manager"
    ? previewProfile?.id
    : undefined;
  const topbarSelfProfile: SelfProfileData = selfProfile ?? {
    name: signedInProfile.name,
    title: signedInProfile.roleLabel,
    company: signedInProfile.company,
    team: signedInProfile.team,
    manager: signedInProfile.manager,
  };
  const topbarPreviewFallback: SelfProfileData | null = previewProfile ? {
    name: previewProfile.name,
    title: previewProfile.roleLabel,
    company: previewProfile.company,
    team: previewProfile.team,
    manager: previewProfile.manager,
  } : null;
  const authorisedPreviewProfile = selectedEmployeeProfile && selectedEmployeeProfile.personId === previewProfile?.id
    ? selectedEmployeeProfile
    : null;
  // The top-right card changes with the employee view. Until the dedicated
  // HR-only profile request completes, it shows only public organisation data
  // and remains non-editable rather than exposing stale private contact data.
  const topbarProfile: SelfProfileData = isPreviewingEmployeeAccess
    ? authorisedPreviewProfile
      ? authorisedPreviewProfile
      : topbarPreviewFallback ?? topbarSelfProfile
    : topbarSelfProfile;
  const topbarProfileLoading = isPreviewingEmployeeAccess
    ? !authorisedPreviewProfile && !selectedEmployeeProfileError
    : !isNonRosterSystemAdminWorkspace && (!selfProfile || selfProfileLoading);
  const isNonRosterAdminHrWorkspace = isNonRosterSystemAdminWorkspace && !isPreviewingEmployeeAccess;
  const expectedWorkSchedulePersonId = selectedPreviewPersonId || currentPersonId || null;
  const visibleWorkScheduleWorkspace = workScheduleWorkspace
    && workScheduleWorkspace.isProfilePreview === Boolean(selectedPreviewPersonId)
    && workScheduleWorkspace.activePersonId === expectedWorkSchedulePersonId
    ? workScheduleWorkspace
    : null;
  // The capability is issued by the server-side leave policy. Change profile
  // only narrows the displayed employee; it never changes the Super Admin's
  // reviewer authority.
  const canReviewLeave = Boolean(activeCapabilities?.can_review_leave_workspace && canReviewLeaveWorkspace);
  // Super Admin keeps full operational access while Change Profile is active.
  // The selected target is passed only to the guarded Server Action; auth and
  // audit authority remain with the real Super Admin account.
  const canApplyForLeave = Boolean(activeCapabilities) && availableLeaveTypes.length > 0
    && (!isNonRosterSystemAdminWorkspace || isPreviewingEmployeeAccess);
  const teamRequestPeople = leavePriority?.people.filter((person) => person.canSubmit) ?? [];
  const requestedTeamMember = requestForPersonId
    ? teamRequestPeople.find((person) => person.personId === requestForPersonId)
    : undefined;
  // Use the same target for form policy and dispatch, retaining a stale team
  // selection so the server rejects it instead of silently submitting for self.
  const leaveRequestTargetPersonId = requestForPersonId
    || (isPreviewingEmployeeAccess ? previewProfile?.id : undefined);
  const leaveRequestOnBehalfOf = Boolean(leaveRequestTargetPersonId && leaveRequestTargetPersonId !== currentPersonId
    && (requestedTeamMember || (!requestForPersonId && isPreviewingEmployeeAccess)));
  const leaveRequestPersonName = requestedTeamMember?.name ?? activeProfile.name;
  const leaveRequestPersonInitials = requestedTeamMember
    ? initialsForName(requestedTeamMember.name)
    : activeProfile.initials;
  // The server-projected per-request capability remains the source of truth.
  // This only prevents a Change profile or non-roster platform workspace from
  // presenting an impossible cancellation control.
  const canCancelOwnLeave = !isNonRosterSystemAdminWorkspace
    || isPreviewingEmployeeAccess;
  // Change Profile's leave data is already projected by the guarded server
  // action. Do not narrow it again in the browser: that used to hide a
  // manager's team queue when testing Luke or Todd from Super Admin.
  const visibleRequests = isPreviewingEmployeeAccess
    ? leaveWorkspaceUsesProfileScope
      ? requests
      : getEmployeePreviewRequests(requests, activeProfile, organisationRows, false)
    : requests;
  const calendarRequests = isPreviewingEmployeeAccess
    ? leaveWorkspaceUsesProfileScope
      ? calendarEntries
      : getEmployeePreviewRequests(calendarEntries, activeProfile, organisationRows, false)
    : calendarEntries;
  // Check-in Calendar rows are owner-scoped by the server in employee and
  // Change Profile modes; System Admin's own workspace retains global scope.
  const calendarCheckIns = checkInCalendarEntries;
  const calendarSubscriptionReviews = subscriptionReviewCalendarEntries;
  const calendarPayrollBalanceReminders = isPreviewingEmployeeAccess ? [] : payrollBalanceReminderEntries;
  const approvalQueue = canReviewLeave
    ? visibleRequests.filter((request) => request.canDecide)
    : [];
  const canAccessBalance = Boolean(activeCapabilities?.can_import_payroll_balances && canImportPayrollBalances)
    || Boolean(activeCapabilities?.can_manage_leave_balances && leavePriority?.canManageBalances === true);
  const myRequests = requests.filter((request) => request.personId === activeProfile.id);
  const leaveRegisterToday = melbourneToday();
  const filteredRequests = visibleRequests.filter((request) => {
    return statusFilter === "All" || getLeaveRegisterStatus(request, leaveRegisterToday) === statusFilter;
  });
  const selectedRegisterRequest = selectedRequestId
    ? filteredRequests.find((request) => request.id === selectedRequestId)
    : filteredRequests[0];
  const selectedApprovalRequest = selectedRequestId
    ? approvalQueue.find((request) => request.id === selectedRequestId)
    : approvalQueue[0];
  const authorisedLeaveSection = resolveAuthorisedLeaveSection(
    leaveSection,
    canReviewLeave,
    canAccessBalance,
  );
  const selectedRequest = authorisedLeaveSection === "approvals" ? selectedApprovalRequest : selectedRegisterRequest;
  const attachmentsByRequestId = new Map<string, LeaveAttachment[]>();
  leaveAttachments.forEach((attachment) => {
    const current = attachmentsByRequestId.get(attachment.leaveRequestId) ?? [];
    current.push(attachment);
    attachmentsByRequestId.set(attachment.leaveRequestId, current);
  });

  async function createOrganisationPerson(person: OrganisationPersonDraft) {
    if (!scopeIsCurrent()) throw new Error("The active profile changed. Refresh before editing.");
    if (!canEditActiveOrganisation) throw new Error("You do not have permission to edit the organisation.");
    const epoch = contactScopeEpoch;
    if (!directorySupabase) throw new Error("The directory is not connected.");
    const { error } = await directorySupabase.rpc("create_internal_org_node", {
      p_company_key: person.company,
      p_node_kind: "person",
      p_position_title: person.position,
      p_full_name: person.name,
      p_parent_id: person.reportsTo,
      p_started_date: null,
      p_sort_order: organisationRows.length + 1,
    });
    if (epoch !== profileScopeEpoch.current) return;
    if (error) throw new Error(error.message);
    await Promise.all([loadOrganisation(), loadAccounts()]);
    if (epoch !== profileScopeEpoch.current) return;
    announce(`${person.name} added to the organisation.`);
  }

  async function updateOrganisationPerson(id: string, person: OrganisationPersonDraft) {
    if (!scopeIsCurrent()) throw new Error("The active profile changed. Refresh before editing.");
    if (!canEditActiveOrganisation) throw new Error("You do not have permission to edit the organisation.");
    const epoch = contactScopeEpoch;
    if (!directorySupabase) throw new Error("The directory is not connected.");
    const current = organisationRows.find((row) => row.id === id);
    if (!current) throw new Error("This person is no longer in the directory.");
    const visibleParentId = organisationPeople.find((profile) => profile.id === id)?.reportsTo ?? null;
    const movedFromHiddenParent = hiddenOrganisationParentsRef.current.get(id);
    const parentId = resolveOrganisationParent(current.parent_id, visibleParentId, person.reportsTo, movedFromHiddenParent);
    const { error } = await directorySupabase.rpc("update_internal_org_node", {
      p_node_id: id,
      p_company_key: person.company,
      p_node_kind: "person",
      p_position_title: person.position,
      p_full_name: person.name,
      p_parent_id: parentId,
      // Start date is HR-only and is deliberately absent from the public org
      // projection. A null value tells the hardened RPC to preserve it.
      p_started_date: null,
      p_sort_order: current.sort_order,
      p_is_active: true,
      p_expected_version: person.expectedVersion ?? current.version,
    });
    if (epoch !== profileScopeEpoch.current) return;
    if (error) throw new Error(error.message);
    const hiddenParent = nextHiddenOrganisationParent(current.parent_id, visibleParentId, parentId, movedFromHiddenParent);
    if (hiddenParent) hiddenOrganisationParentsRef.current.set(id, hiddenParent);
    else hiddenOrganisationParentsRef.current.delete(id);
    await Promise.all([loadOrganisation(), loadAccounts()]);
    if (epoch !== profileScopeEpoch.current) return;
    announce(`${person.name}'s profile was updated.`);
  }

  function updateAccountRecord(account: AccountDto) {
    setAccounts((current) => {
      const existingIndex = current.findIndex((candidate) => candidate.personId === account.personId);
      if (existingIndex < 0) return [...current, account];
      return current.map((candidate) => candidate.personId === account.personId ? account : candidate);
    });
  }

  async function saveMyProfile(changes: SelfProfileChanges, isCurrent?: () => boolean) {
    const actionEpoch = profileScopeEpoch.current;
    if (!selfProfile) throw new Error("Your profile is still loading.");
    const updated = await updateCurrentEmployeeSelfProfile({
      ...changes,
      detailVersion: selfProfile.detailVersion,
    });
    if (actionEpoch !== profileScopeEpoch.current || (isCurrent && !isCurrent())) return;
    setSelfProfile(updated);
    // A self-service edit deliberately triggers the same public-row realtime
    // refresh used by HR. Update the local HR directory immediately too.
    setEmployeeDirectoryRefreshKey((current) => current + 1);
    // Update the current browser's recurring birthday marker without waiting
    // for its own Realtime invalidation event.
    void refreshLeaveWorkspace();
    return { message: "Your contact details are saved." };
  }

  async function saveSelectedEmployeeProfile(changes: SelfProfileChanges, isCurrent?: () => boolean) {
    const actionEpoch = contactScopeEpoch;
    if (!scopeIsCurrent() || (isCurrent && !isCurrent())) throw new Error("The active profile changed. Refresh before editing.");
    if (!canPreviewEmployeeAccess || !previewProfile || !selectedEmployeeProfile || selectedEmployeeProfile.personId !== previewProfile.id) {
      throw new Error("The selected employee profile is still loading.");
    }
    const updated = await updateSelectedEmployeeProfile({
      ...changes,
      personId: selectedEmployeeProfile.personId,
      detailVersion: selectedEmployeeProfile.detailVersion,
    });
    if (actionEpoch !== profileScopeEpoch.current || (isCurrent && !isCurrent())) throw new Error("The active profile changed. Refresh before editing.");
    setSelectedEmployeeProfile(updated);
    if (updated.personId === currentPersonId) setSelfProfile(updated);
    // Keep the HR directory and the public organisation tree in step with the
    // selected profile change, without publishing private contact fields.
    setEmployeeDirectoryRefreshKey((current) => current + 1);
    void refreshLeaveWorkspace();
    return { message: `${updated.name}'s contact details are saved.` };
  }

  function announce(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 3200);
  }


  function changeEmployeeAccessPreview(personId: string) {
    if (!canPreviewEmployeeAccess) return;
    const nextProfile = directoryProfiles.find((profile) => profile.id === personId);
    if (personId && !nextProfile) return;
    const nextProfileId = nextProfile?.id ?? "";
    if (!nextProfileId) setOwnCapabilities(null);

    if (nextProfileId === previewPersonId) {
      setSelectedEmployeeProfileReloadKey((key) => key + 1);
    }

    profileScopeEpoch.current += 1;
    setContactScopeEpoch(profileScopeEpoch.current);
    leaveRefreshSequence.current += 1;
    setSelectedRoleState(null);
    setIsMutating(false);
    workScheduleRefreshSequence.current += 1;
    workScheduleWorkspaceRef.current = null;
    setWorkScheduleWorkspace(null);
    setWorkScheduleError("");
    setWorkScheduleLoading(true);
    setRequests([]);
    setLeaveAttachments([]);
    setCalendarEntries([]);
    setCalendarBirthdays([]);
    setCheckInCalendarEntries([]);
    setSubscriptionReviewCalendarEntries([]);
    setCanViewSubscriptionReviewCalendarForProfile(false);
    setCanViewPayrollBalanceReminderCalendar(false);
    setCanImportPayrollBalances(false);
    setCanReviewLeaveWorkspace(false);
    setLeaveWorkspaceUsesProfileScope(false);
    setLeaveDataError("");
    setLeaveDataLoading(true);
    setPreviewPersonId(nextProfileId);
    setProfilePickerOpen(false);
    setProfilePickerQuery("");
    setSelectedEmployeeProfile(null);
    setSelectedEmployeeProfileErrorState(null);
    setShowRequestForm(false);
    setFormError("");
    setEmploymentType(null);
    setHasPaidLeaveEntitlement(false);
    setAvailableLeaveTypes([]);
      setLeavePriority(undefined);
    setManagerNote("");
    setCancellationRequestId(null);
    setCancellationFocusRequestId(null);
    setCancellationError("");
    setCancelledRequestId(null);
    setSelectedRequestId("");
    setLeaveSection("requests");
    setActiveView("home");

    if (nextProfile) {
      announce(`Viewing ${nextProfile.name}'s profile. System Admin permissions remain active.`);
    } else {
      announce("Returned to Super Admin.");
    }
  }

  function chooseLeaveSection(section: LeaveSection, requestedId?: string) {
    if (section === "approvals" && !canReviewLeave) return;
    if (section === "balance" && !canAccessBalance) return;
    setCancellationRequestId(null);
    setCancellationFocusRequestId(null);
    setCancellationError("");
    if (section === "approvals" && approvalQueue[0]) {
      const nextId = requestedId && approvalQueue.some((request) => request.id === requestedId)
        ? requestedId
        : approvalQueue.some((request) => request.id === selectedRequestId)
          ? selectedRequestId
          : approvalQueue[0].id;
      setSelectedRequestId(nextId);
    }
    setLeaveSection(section);
  }

  function navigate(view: AppView, section?: LeaveSection) {
    if (view === "calendar" && !canViewActiveWorkspaceCalendar) {
      setActiveView("home");
      scrollPageToTop();
      return;
    }
    if (view === "leave") {
      if (!section) changeLeaveStatusFilter("Pending");
      chooseLeaveSection(section ?? "requests");
    }
    else {
      setMobileRequestDetailOpen(false);
      setCancellationRequestId(null);
      setCancellationFocusRequestId(null);
      setCancellationError("");
    }
    setActiveView(view);
    scrollPageToTop();
  }

  function changeLeaveStatusFilter(filter: LeaveRegisterFilter) {
    setStatusFilter(filter);
    setSelectedRequestId("");
    setMobileRequestDetailOpen(false);
    setCancellationRequestId(null);
    setCancellationFocusRequestId(null);
    setCancellationError("");
  }

  function openLeaveRequestForm() {
    openTeamLeaveRequestForm("");
  }

  function changeLeaveRequestPerson(personId: string) {
    const target = personId
      ? teamRequestPeople.find((person) => person.personId === personId)
      : undefined;
    if ((personId && !target) || (!personId && !canApplyForLeave)) return;
    setRequestForPersonId(personId);
    setFormLeaveType(
      target
        ? target.paidLeave ? "Annual leave" : "Unpaid leave"
        : availableLeaveTypes[0]?.value ?? "Unpaid leave",
    );
    setFormError("");
  }

  function openTeamLeaveRequestForm(personId: string) {
    const target = personId ? teamRequestPeople.find((person) => person.personId === personId) : undefined;
    if (isMutating || (personId ? !target : !canApplyForLeave)) return;
    changeLeaveRequestPerson(personId);
    const initialDate = nextAvailableLeaveDate();
    setFormStartDate(initialDate);
    setFormEndDate(initialDate);
    setShowRequestForm(true);
  }

  function selectRequest(id: string, section: LeaveSection = "requests") {
    // Explicit record links must remain reachable outside the default Pending filter.
    if (section === "requests" && !filteredRequests.some((request) => request.id === id)) setStatusFilter("All");
    setSelectedRequestId(id);
    setMobileRequestDetailOpen(
      typeof window !== "undefined" && window.matchMedia("(max-width: 680px)").matches,
    );
    setManagerNote("");
    setCancellationRequestId(null);
    setCancellationFocusRequestId(null);
    setCancellationError("");
    setCancelledRequestId(null);
    chooseLeaveSection(section, id);
    setActiveView("leave");
    scrollPageToTop();
  }

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isMutating || (!requestForPersonId && !isPreviewingEmployeeAccess && isNonRosterSystemAdminWorkspace)) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const leaveType = String(data.get("leaveType"));
    const startDate = String(data.get("startDate"));
    const endDate = String(data.get("endDate"));
    const startTime = String(data.get("startTime") ?? "").trim();
    const endTime = String(data.get("endTime") ?? "").trim();
    const employeeNote = String(data.get("employeeNote"));
    const attachmentFiles = data.getAll("attachments").filter((entry): entry is File => (
      entry instanceof File && Boolean(entry.name)
    ));
    const attachmentValidationError = validateLeaveAttachmentFiles(attachmentFiles);
    if (attachmentValidationError) {
      setFormError(attachmentValidationError);
      return;
    }
    if (endDate < startDate) {
      setFormError("End date must be on or after the start date.");
      return;
    }
    if (Boolean(startTime) !== Boolean(endTime)) {
      setFormError("Choose both a start time and an end time, or leave both blank for full-day leave.");
      return;
    }
    if ((startTime && !TIME_VALUES.has(startTime)) || (endTime && !TIME_VALUES.has(endTime))) {
      setFormError("Choose start and end times in 15-minute intervals.");
      return;
    }
    let hours: number | undefined;
    if (startTime && endTime) {
      if (!isWeekday(startDate) || !isWeekday(endDate)) {
        setFormError("Timed leave must start and end on weekdays.");
        return;
      }
      if (startDate === endDate && minutesFromTime(endTime) <= minutesFromTime(startTime)) {
        setFormError("End time must be later than start time.");
        return;
      }
      hours = workingHoursBetween(startDate, endDate, startTime, endTime);
      if (hours <= 0) {
        setFormError("Choose a time range that includes working hours.");
        return;
      }
    }
    const days = businessDaysBetween(startDate, endDate);
    if (days < 1) {
      setFormError("Choose at least one weekday for this request.");
      return;
    }

    setIsMutating(true);
    try {
      const requestInput = {
        leaveType,
        startDate,
        endDate,
        startTime: startTime || undefined,
        endTime: endTime || undefined,
        employeeNote,
      };
      const fingerprint = JSON.stringify([leaveRequestTargetPersonId, requestInput]);
      if (leaveSubmission.current?.fingerprint !== fingerprint) {
        leaveSubmission.current = { fingerprint, key: crypto.randomUUID() };
      }
      const keyedInput = { ...requestInput, submissionKey: leaveSubmission.current.key };
      const next = leaveRequestTargetPersonId
        ? await submitLeaveRequestForSelectedEmployee(leaveRequestTargetPersonId, keyedInput)
        : await submitLeaveRequest(keyedInput);
      if ("error" in next) {
        setFormError(next.error);
        return;
      }
      const attachmentResult = attachmentFiles.length
        ? await uploadLeaveAttachments(directorySupabase, next.id, attachmentFiles)
        : { uploaded: 0, failed: [] as string[] };
      await refreshLeaveWorkspace();
      setSelectedRequestId(next.id);
      setShowRequestForm(false);
      setFormError("");
      form.reset();
      leaveSubmission.current = null;
      navigate("leave");
      if (attachmentResult.failed.length) {
        announce(`Leave request saved. ${attachmentResult.failed.length} supporting ${attachmentResult.failed.length === 1 ? "file was" : "files were"} not attached; open the request to retry.`);
      } else {
        announce(next.assignedReviewerLabel
          ? `Your leave request is pending review by ${next.assignedReviewerLabel}.`
          : "Your leave request is pending review by an authorised reviewer.");
      }
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "The leave request could not be saved. Refresh and try again.");
    } finally {
      setIsMutating(false);
    }
  }

  async function addSupportingFiles(requestId: string, files: File[]) {
    if (!files.length || isMutating) return;
    const request = requests.find((candidate) => candidate.id === requestId);
    if (!request || request.canAttach !== true) {
      announce("Supporting files can only be added to an eligible submitted or approved leave request.");
      return;
    }
    const validationError = validateLeaveAttachmentFiles(files, attachmentsByRequestId.get(requestId)?.length ?? 0);
    if (validationError) {
      announce(validationError);
      return;
    }
    setIsMutating(true);
    try {
      const result = await uploadLeaveAttachments(directorySupabase, requestId, files);
      await refreshLeaveWorkspace();
      if (result.failed.length) {
        announce(`${result.uploaded ? `${result.uploaded} added. ` : ""}${result.failed.length} ${result.failed.length === 1 ? "file was" : "files were"} not attached; choose ${result.failed.length === 1 ? "it" : "them"} again to retry.`);
      } else {
        announce(`${result.uploaded} supporting ${result.uploaded === 1 ? "file was" : "files were"} added.`);
      }
    } finally {
      setIsMutating(false);
    }
  }

  async function deleteSupportingFile(attachmentId: string) {
    if (isMutating) return;
    const attachment = leaveAttachments.find((candidate) => candidate.id === attachmentId);
    if (!attachment?.canDelete) {
      announce("Only the person who uploaded this supporting file can delete it.");
      return;
    }

    setIsMutating(true);
    try {
      await deleteLeaveRequestAttachment({ attachmentId });
      await refreshLeaveWorkspace();
      announce("Supporting file deleted.");
    } catch (error) {
      announce(error instanceof Error
        ? error.message
        : "The supporting file could not be deleted. Refresh and try again.");
    } finally {
      setIsMutating(false);
    }
  }

  async function decideRequest(status: LeaveDecision) {
    if (!scopeIsCurrent() || !selectedRequest || isMutating || !canReviewLeave) return;
    const actionEpoch = contactScopeEpoch;
    if (status === "Declined" && !managerNote.trim()) {
      announce("Add a decision note before declining this request.");
      return;
    }
    setIsMutating(true);
    try {
      const decided = await decideLeaveRequest({
        requestId: selectedRequest.id,
        status,
        managerNote,
      });
      if (actionEpoch !== profileScopeEpoch.current) return;
      await refreshLeaveWorkspace();
      if (actionEpoch !== profileScopeEpoch.current) return;
      const nextApproval = approvalQueue.find((request) => request.id !== selectedRequest.id);
      setSelectedRequestId(status === BALANCE_PENDING_STATUS ? decided.id : nextApproval?.id ?? decided.id);
      setManagerNote("");
      announce(`Leave request was ${status.toLowerCase()}.`);
    } catch (error) {
      if (actionEpoch === profileScopeEpoch.current) announce(error instanceof Error ? error.message : "The leave decision could not be saved. Refresh and try again.");
    } finally {
      if (actionEpoch === profileScopeEpoch.current) setIsMutating(false);
    }
  }

  function startLeaveCancellation(requestId: string) {
    if (
      !selectedRequest
      || selectedRequest.id !== requestId
      || selectedRequest.canCancel !== true
      || !canCancelOwnLeave
      || isMutating
    ) return;

    setCancellationError("");
    setCancellationFocusRequestId(null);
    setCancellationRequestId(requestId);
  }

  function dismissLeaveCancellation() {
    if (isMutating) return;
    const requestId = cancellationRequestId;
    setCancellationRequestId(null);
    setCancellationFocusRequestId(requestId);
    setCancellationError("");
  }

  async function confirmLeaveCancellation(requestId: string) {
    if (
      !selectedRequest
      || selectedRequest.id !== requestId
      || selectedRequest.canCancel !== true
      || !canCancelOwnLeave
      || cancellationRequestId !== requestId
      || isMutating
    ) return;

    setIsMutating(true);
    setCancellationError("");
    try {
      const cancelled = isPreviewingEmployeeAccess && previewProfile
        ? await cancelSelectedEmployeeLeaveRequest(previewProfile.id, { requestId })
        : await cancelMyLeaveRequest({ requestId });
      if (!cancelled.ok) {
        setCancellationError(cancelled.message);
        return;
      }
      setCancellationRequestId(null);
      setCancellationFocusRequestId(null);
      setCancelledRequestId(cancelled.id);
      await refreshLeaveWorkspace();
      setSelectedRequestId(requestId);
      announce(isPreviewingEmployeeAccess
        ? "The selected employee's leave was cancelled. The record and decision history are kept."
        : "Your leave was cancelled. The record and decision history are kept.");
    } catch (error) {
      setCancellationError(error instanceof Error ? error.message : "The leave could not be cancelled. Refresh and try again.");
    } finally {
      setIsMutating(false);
    }
  }

  const navItems = [
    { id: "home" as AppView, label: "Home", icon: LayoutDashboard },
    { id: "leave" as AppView, label: "Leave", icon: ClipboardList, badge: canReviewLeave ? approvalQueue.length : undefined },
    ...(canViewActiveWorkspaceCalendar ? [{ id: "calendar" as AppView, label: "Calendar", icon: CalendarDays }] : []),
    { id: "people" as AppView, label: "People", icon: UsersRound },
  ];
  const navCountStyle = { "--nav-count": navItems.length } as CSSProperties;

  return (
    <div className={`${styles.shell} ${activeView === "calendar" ? styles.calendarShell : ""}`} data-company={activeProfile.company}>
      <a className={styles.skipLink} href="#main-content">Skip to workspace</a>
      <aside className={styles.sidebar} aria-label="People Hub navigation">
        <div className={styles.brandRow}><BrandMark /></div>
        <span className={styles.navHeading}>Workspace</span>
        <nav className={styles.nav} style={navCountStyle}>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button aria-current={activeView === item.id ? "page" : undefined} className={`${styles.navItem} ${activeView === item.id ? styles.navItemActive : ""}`} type="button" onClick={() => navigate(item.id)} key={item.id}>
                <span className={styles.navIcon}><Icon size={18} strokeWidth={1.8} /></span><b>{item.label}</b>{item.badge ? <i>{item.badge}</i> : null}
              </button>
            );
          })}
        </nav>
        {canPreviewEmployeeAccess ? (
          <section
            aria-label="Employee access preview"
            className={styles.viewSwitcher}
            data-previewing={isPreviewingEmployeeAccess || undefined}
          >
            <div className={styles.viewSwitcherHeading}>
              <Eye aria-hidden="true" size={17} />
              <span>
                <strong>Change profile</strong>
                <small role="status">{previewProfile
                  ? selectedEmployeeProfileError
                    ? `${previewProfile.name}'s profile is unavailable`
                    : !authorisedPreviewProfile
                      ? `Loading ${previewProfile.name}'s profile`
                      : `Viewing ${previewProfile.name}`
                  : "Super Admin"}</small>
              </span>
            </div>
            <button
              type="button"
              className={styles.viewPickerTrigger}
              onClick={() => {
                setProfilePickerQuery("");
                setProfilePickerOpen(true);
              }}
              aria-haspopup="dialog"
              aria-expanded={profilePickerOpen}
            >
              <span>{previewProfile?.name ?? "Super Admin"}</span>
              <ChevronDown aria-hidden="true" size={15} />
            </button>
            {isPreviewingEmployeeAccess ? (
              <div className={styles.viewSwitcherActive} id="employee-access-preview-note">
                <small>Employee workspace preview · signed in as {signedInProfile.name}</small>
                <button type="button" onClick={() => changeEmployeeAccessPreview("")}>
                  <RotateCcw aria-hidden="true" size={14} /> Return to Super Admin
                </button>
              </div>
            ) : null}
          </section>
        ) : null}
            {profilePickerOpen ? <ModalBackdrop className={styles.profilePickerBackdrop} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeProfilePicker(); }}>
          <section className={styles.profilePicker} ref={profilePickerDialogRef} role="dialog" aria-modal="true" aria-labelledby="profile-picker-title" tabIndex={-1}>
            <header className={styles.profilePickerHeader}>
              <div><span>Super Admin</span><h2 id="profile-picker-title">Change profile</h2></div>
              <button type="button" className={styles.profilePickerClose} onClick={closeProfilePicker} aria-label="Close profile picker"><X size={17} /></button>
            </header>
            <label className={styles.profilePickerSearch}>
              <Search aria-hidden="true" size={16} />
              <span className={styles.srOnly}>Search profiles</span>
              <input ref={profilePickerSearchRef} value={profilePickerQuery} onChange={(event) => setProfilePickerQuery(event.target.value)} placeholder="Search name, role or team" type="search" />
            </label>
            <div className={styles.profilePickerList}>
              <button type="button" className={`${styles.profilePickerOption} ${!previewProfile ? styles.profilePickerOptionActive : ""}`} onClick={() => changeEmployeeAccessPreview("")}>
                <span className={styles.profilePickerAvatar}>SA</span><span><strong>Super Admin</strong><small>Full system access</small></span>
              </button>
              {profilePickerResults.map((profile) => <button type="button" key={profile.id} className={`${styles.profilePickerOption} ${previewProfile?.id === profile.id ? styles.profilePickerOptionActive : ""}`} onClick={() => changeEmployeeAccessPreview(profile.id)}>
                <span className={styles.profilePickerAvatar}>{profile.initials}</span><span><strong>{profile.name}</strong><small>{profile.roleLabel}{profile.team ? ` · ${profile.team}` : ""}</small></span>
              </button>)}
              {!profilePickerResults.length ? <p className={styles.profilePickerEmpty}>No profiles match that search.</p> : null}
            </div>
          </section>
        </ModalBackdrop> : null}
      </aside>

      <div className={`${styles.workspace} ${activeView === "calendar" ? styles.calendarWorkspace : ""}`}>
        <header className={styles.topbar}>
          <div className={styles.topbarHeading}>
            <span>{activeProfile.company === "equipsy" ? "Equipsy" : "MAM"} workspace</span>
            <h1 className={styles.pageTitle}>{navItems.find((item) => item.id === activeView)?.label}</h1>
          </div>
          <div className={styles.mobileBrand}><BrandMark compact /></div>
          <div className={styles.topActions}>
            {organisationState !== "live" ? (
              <span className={styles.demoStatus} data-state={organisationState} role="status">
                <i />
                {organisationState === "connecting" ? "Connecting" : "Directory issue"}
              </span>
            ) : null}
            {directorySupabase && !isPreviewingEmployeeAccess ? <Link className={styles.mobileScanButton} href="/assets/scan" aria-label="Scan device QR code" title="Scan device QR code"><ScanQrCode size={19} aria-hidden="true" /></Link> : null}
            {directorySupabase ? <button className={styles.signOutButton} type="button" onClick={() => void handleSignOut()} disabled={isSigningOut} aria-label={isSigningOut ? "Signing out" : "Sign out"} title="Sign out"><LogOut size={17} aria-hidden="true" /></button> : null}
            {isPreviewingEmployeeAccess ? <button className={styles.mobileReturnButton} type="button" onClick={() => changeEmployeeAccessPreview("")} aria-label="Return to Super Admin" title="Return to Super Admin"><RotateCcw size={17} aria-hidden="true" /></button> : null}
            {canPreviewEmployeeAccess ? <button className={styles.mobileProfileTrigger} type="button" onClick={() => { setProfilePickerQuery(""); setProfilePickerOpen(true); }} aria-label={`Change profile. ${previewProfile ? `Viewing ${previewProfile.name}` : "Super Admin"}`} title="Change profile"><span>{previewProfile?.initials ?? "SA"}</span><ChevronDown size={14} aria-hidden="true" /></button> : null}
            {isNonRosterAdminHrWorkspace ? (
              <span className={styles.demoStatus} title="This platform administrator is not an employee profile.">
                <ShieldCheck aria-hidden="true" size={15} /> Admin
              </span>
            ) : <SelfProfileMenu
                disabled={topbarProfileLoading || Boolean(selectedEmployeeProfileError)}
                mode={isPreviewingEmployeeAccess ? "hr-preview" : "self"}
                onSave={isPreviewingEmployeeAccess ? saveSelectedEmployeeProfile : saveMyProfile}
                profile={topbarProfile}
                scopeKey={`${isPreviewingEmployeeAccess ? selectedPreviewPersonId : currentPersonId ?? "self"}:${contactScopeEpoch}:${selectedEmployeeProfileReloadKey}`}
                viewerName={isPreviewingEmployeeAccess ? signedInProfile.name : undefined}
              />}
          </div>
        </header>

        <main className={`${styles.main} ${activeView === "calendar" ? styles.calendarMain : ""}`} id="main-content">
          {leaveDataError && activeView !== "people" ? <div className={styles.loadErrorAction} role="alert"><span>{leaveDataError}</span><button type="button" onClick={() => void refreshLeaveWorkspace()} disabled={leaveDataLoading}>{leaveDataLoading ? "Retrying…" : "Retry"}</button></div> : null}
          {selfProfileError && !isPreviewingEmployeeAccess && !isNonRosterSystemAdminWorkspace ? <div className={styles.loadErrorAction} role="alert"><span>{selfProfileError}</span><button type="button" onClick={() => void loadSelfProfile()} disabled={selfProfileLoading}>{selfProfileLoading ? "Retrying…" : "Retry profile"}</button></div> : null}
          {selectedEmployeeProfileError && isPreviewingEmployeeAccess ? <div className={styles.loadErrorAction} role="alert"><span>{selectedEmployeeProfileError}</span><button type="button" onClick={() => setSelectedEmployeeProfileReloadKey((current) => current + 1)}>Retry profile</button></div> : null}
          {organisationAccessError && activeView === "people" ? <div className={styles.loadErrorAction} role="alert"><span>{organisationAccessError}</span><button type="button" onClick={() => void loadOrganisation()}>Retry permissions</button></div> : null}
          {!activeCapabilities ? rolePermissionsError ? <div role="alert"><span>{ROLE_CAPABILITY_ERROR}</span><button type="button" onClick={() => { setSelectedRoleState(null); setSelectedRoleReloadKey((key) => key + 1); }}>Retry permissions</button></div> : <p role="status">Loading role permissions…</p> : null}
          {activeCapabilities && activeView === "home" ? <AppsLanding
            company={activeProfile.company}
            isManagement={activeCapabilities.is_super_admin === true || (isPreviewingEmployeeAccess ? authorisedPreviewProfile?.team : selfProfile?.team)?.trim().toLowerCase() === "management"}
          /> : null}
          {activeCapabilities && activeView === "leave" ? <LeaveWorkspaceLoadBoundary loading={leaveDataLoading}>
            <LeaveView today={leaveRegisterToday} leavePriority={leavePriority} onBalancesSaved={refreshLeaveWorkspace} profile={activeProfile} section={authorisedLeaveSection} requests={filteredRequests} allRequests={visibleRequests} selected={selectedRequest} filter={statusFilter} pending={approvalQueue} canReview={canReviewLeave} canViewAllLeave={canViewAllLeave} canAccessBalance={canAccessBalance} balanceContent={<><PayrollBalanceImporter previewPersonId={previewPersonId || undefined} comparisonOnly={activeCapabilities?.payroll_comparison_only === true} hideManagementControls={!activeCapabilities?.can_manage_leave_balances} onSaved={refreshLeaveWorkspace} />{activeCapabilities?.can_manage_leave_balances ? <LeavePriorityControls key={previewPersonId || "self"} previewPersonId={previewPersonId} workspace={leavePriority} busy={isMutating} onRequest={openTeamLeaveRequestForm} onSaved={refreshLeaveWorkspace} /> : null}</>} selectedId={selectedRequestId} note={managerNote} calendarRequests={calendarRequests} calendarCheckIns={calendarCheckIns} attachmentsByRequestId={attachmentsByRequestId} busy={isMutating} readOnly={false} hidePrivateDetails={false} canApplyForLeave={canApplyForLeave} canCancelOwnLeave={canCancelOwnLeave} mobileDetailOpen={mobileRequestDetailOpen} cancellationRequestId={cancellationRequestId} cancellationError={cancellationError} cancelledRequestId={cancelledRequestId} onRequestLeave={openLeaveRequestForm} onFilter={changeLeaveStatusFilter} onSection={chooseLeaveSection} onNote={setManagerNote} onSelect={selectRequest} onCloseMobileDetail={closeMobileRequestDetail} onDecision={decideRequest} onAddSupportingFiles={addSupportingFiles} onDeleteSupportingFile={deleteSupportingFile} onStartCancellation={startLeaveCancellation} onDismissCancellation={dismissLeaveCancellation} onConfirmCancellation={confirmLeaveCancellation} />
          </LeaveWorkspaceLoadBoundary> : null}
          {activeView === "calendar" && canViewActiveWorkspaceCalendar ? <TeamCalendar
            key={isPreviewingEmployeeAccess ? activeProfile.id : "signed-in"}
            birthdays={calendarHidesTeamEvents ? [] : calendarBirthdays}
            checkIns={calendarHidesTeamEvents ? [] : calendarCheckIns}
            requests={calendarHidesTeamEvents ? [] : calendarRequests.map((request) => ({ ...request, position: organisationRows.find((person) => person.id === request.personId)?.position_title }))}
            subscriptionReviews={calendarSubscriptionReviews}
            payrollBalanceReminders={calendarPayrollBalanceReminders}
            showSubscriptionReviews={canViewSubscriptionReviewCalendarForProfile}
            showPayrollBalanceReminders={canViewPayrollBalanceReminderForActiveProfile}
            reviewOnly={calendarHidesTeamEvents}
            loading={leaveDataLoading}
          /> : null}
          <div hidden={activeView !== "people"}>

            {activeCapabilities ? <PeopleOperationsDemo
              initialSection={initialNavigation?.peopleSection}
              key={`${activeProfile.accessRole}:${isPreviewingEmployeeAccess ? activeProfile.id : "signed-in"}`}
              activeProfile={activeProfile}
              organisationProfiles={organisationPeople}
              canEditOrganisation={canEditActiveOrganisation}
              canArrangeOrganisation={canEditActiveOrganisation}
              showOrganisation={showOrganisationChart}
              showProfile={false}
              showTasks={Boolean(activeCapabilities)}
              isAccessPreview={isPreviewingEmployeeAccess}
              renderPerformanceReviews={performanceReviewEnabled && !isSigningOut && authActorId && performanceAuthScope.active && performanceAuthScope.actorId === authActorId && activeCapabilities.account_status === "active"
                ? <PerformanceReviewWorkspace key={`${authActorId}:${previewPersonId || "self"}:${contactScopeEpoch}:${JSON.stringify(activeCapabilities)}`} previewPersonId={previewPersonId || undefined} />
                : undefined}
              legacyCheckInFormsUrl={checkInResources?.legacyFormsFolderUrl}
              onCreateOrganisationPerson={createOrganisationPerson}
              onUpdateOrganisationPerson={updateOrganisationPerson}
              onOpenEmployeeDirectoryRecord={showHrWorkspace ? (id) => { if (scopeIsCurrent()) setEmployeeDirectorySelectedPersonId(id); } : undefined}
              renderEmployeeDirectory={showHrWorkspace ? <EmployeeDirectory
                onRecordsChanged={async () => {
                  if (!scopeIsCurrent()) return;
                  profileScopeEpoch.current += 1;
                  setContactScopeEpoch(profileScopeEpoch.current);
                  setIsMutating(false);
                  setSelectedRoleState(null);
                  setSelectedEmployeeProfileReloadKey((key) => key + 1);
                  // The directory save may have added or changed a birthday.
                  // Reload through the narrow calendar RPC, not from directory
                  // records or a Realtime payload containing private fields.
                  void refreshLeaveWorkspace();
                  await Promise.all([loadOrganisation(), loadAccounts()]);
                }}
                canManageRoles={activeCapabilities?.can_manage_roles === true}
                onSelectedPersonId={(id) => { if (scopeIsCurrent()) setEmployeeDirectorySelectedPersonId(id); }}
                refreshKey={employeeDirectoryRefreshKey}
                selectedPersonId={employeeDirectorySelectedPersonId}
              /> : showCompanyReadOnly ? <CompanyDirectoryReadOnly previewPersonId={isPreviewingEmployeeAccess ? selectedPreviewPersonId : undefined} /> : showManagerDirectory ? <ManagerEmployeeDirectory
                previewManagerPersonId={previewScopedManagerPersonId}
                managerPersonId={previewScopedManagerPersonId ?? currentPersonId}
                onLoadMyDevices={employeeDirectoryDeviceLoader}
                onLoadMySubscriptions={employeeDirectorySubscriptionLoader}
                onRecordsChanged={async () => {
                  if (!scopeIsCurrent()) return;
                  // Refresh public organisation data after the manager-safe
                  // record mutation. The manager directory itself never
                  // receives HR-private detail rows.
                  await loadOrganisation();
                }}
                refreshKey={employeeDirectoryRefreshKey}
              /> : activeProfile.accessRole === "employee" || activeProfile.accessRole === "account" ? <EmployeeTeamDirectory
                key={activeProfile.id}
                previewPersonId={isPreviewingEmployeeAccess ? activeProfile.id : undefined}
                currentPersonId={activeProfile.id}
                onRequestWorkEmail={getOrganisationPersonWorkEmail}
                onLoadMyDevices={employeeDirectoryDeviceLoader}
                onLoadMySubscriptions={employeeDirectorySubscriptionLoader}
              /> : undefined}
              renderCheckInRegister={showHrWorkspace && activeCapabilities.can_view_check_in_workspace
                ? <CheckInRegister
                    onRecordsChanged={() => void refreshLeaveWorkspace()}
                    readOnly={false}
                    resources={scopedCheckInResources}
                  />
                : showManagerCheckIns
                  ? <CheckInWorkspace
                      previewPersonId={previewScopedManagerPersonId}
                      readOnly={false}
                      onRecordsChanged={() => void refreshLeaveWorkspace()}
                      resources={scopedCheckInResources}
                    />
                  : undefined}
              renderCheckInTasks={activeCapabilities
                ? (toolbarAction) => <><CheckInTasks
                    key={isPreviewingEmployeeAccess ? activeProfile.id : "self"}
                    showSubscriptionReviewTasks={Boolean(activeCapabilities.person_id && activeCapabilities.can_manage_subscriptions)}
                    workScheduleWorkspace={visibleWorkScheduleWorkspace}
                    onScheduleReview={reviewWorkScheduleRequest}
                    onScheduleRefresh={refreshWorkScheduleWorkspace}
                    previewPersonId={isPreviewingEmployeeAccess ? activeProfile.id : undefined}
                    readOnly={false}
                    toolbarAction={toolbarAction}
                    showCheckInTasks={activeCapabilities.can_view_check_in_workspace}
                    scheduleContent={<WorkScheduleTasks
                      showReviews={false}
                      workspace={visibleWorkScheduleWorkspace}
                      loading={workScheduleLoading}
                      error={workScheduleError}
                      onRefresh={refreshWorkScheduleWorkspace}
                      onRequest={submitWorkScheduleRequest}
                      onReview={reviewWorkScheduleRequest}
                    />}
                  />{!isPreviewingEmployeeAccess ? <SubscriptionRequestTasks /> : null}</>
                : undefined}
              renderAccountsReport={canViewAccountsReport
                && (!isPreviewingEmployeeAccess || (
                  previewAccountsReportAccess?.personId === selectedPreviewPersonId
                  && previewAccountsReportAccess.allowed
                ))
                ? (openProfile) => <AccountsReport onOpenEmployeeProfile={showHrWorkspace ? openProfile : undefined} />
                : undefined}
              renderAccounts={activeCapabilities.can_manage_accounts ? accountsLoading
                ? <div className={styles.emptyState}><UsersRound size={24} /><strong>Loading accounts</strong></div>
                : accountsError
                ? <div className={styles.emptyState}><ShieldCheck size={24} /><strong>Accounts could not be loaded</strong><span>{accountsError}</span><button className={styles.primaryButton} type="button" onClick={() => { if (scopeIsCurrent()) void loadAccounts(); }}>Retry accounts</button></div>
                : <AccountManagement
                    accounts={accounts}
                    onAccountChanged={updateAccountRecord}
                    onCreateAccount={createPortalAccount}
                    onUpdateLogin={updatePortalLogin}
                    onResetPassword={resetPortalPassword}
                    onToggleEnabled={togglePortalAccount}
                  />
                : undefined}
              renderAssetRegister={activeCapabilities?.can_manage_assets
                ? <AssetRegister />
                : showCompanyReadOnly ? <CompanyAssetsReadOnly previewPersonId={isPreviewingEmployeeAccess ? selectedPreviewPersonId : undefined} /> : undefined}
              renderSubscriptionRegister={showSubscriptionRegister
                ? activeCapabilities?.can_view_subscription_register
                  ? <SubscriptionRegister
                      readOnly={!activeCapabilities?.can_manage_subscriptions}
                      canManageCredentials={activeCapabilities?.can_manage_subscription_credentials}
                      canManageCredentialGrants={activeCapabilities?.can_manage_subscription_credential_grants}
                      canManageManagementGrants={activeCapabilities?.can_manage_subscription_management_grants}
                      onRecordsChanged={() => void refreshLeaveWorkspace()}
                    />
                  : <SubscriptionCredentialVault
                      canManageCredentialGrants={activeCapabilities?.can_manage_subscription_credential_grants}
                    />
                : undefined}
              renderAnalyticsApiManagement={activeCapabilities?.can_manage_analytics_api
                ? <AnalyticsApiManagement />
                : undefined}
            /> : null}
          </div>
        </main>
      </div>

      {showRequestForm ? <LeaveRequestDialog
        leaveRequestPersonInitials={leaveRequestPersonInitials}
        leaveRequestPersonName={leaveRequestPersonName}
        requestForPersonId={requestForPersonId}
        onBehalfOf={leaveRequestOnBehalfOf}
        activeProfile={activeProfile}
        teamRequestPeople={teamRequestPeople}
        isMutating={isMutating}
        canApplyForLeave={canApplyForLeave}
        leavePriority={leavePriority}
        formLeaveType={formLeaveType}
        availableLeaveTypes={availableLeaveTypes}
        hasPaidLeaveEntitlement={hasPaidLeaveEntitlement}
        employmentType={employmentType}
        formStartDate={formStartDate}
        formEndDate={formEndDate}
        formError={formError}
        previewPersonId={isPreviewingEmployeeAccess ? previewProfile?.id : undefined}
        closeLeaveRequestForm={closeLeaveRequestForm}
        changeLeaveRequestPerson={changeLeaveRequestPerson}
        submitRequest={submitRequest}
        setFormError={setFormError}
        setFormLeaveType={setFormLeaveType}
        setFormStartDate={setFormStartDate}
        setFormEndDate={setFormEndDate}
      /> : null}

      <div className={`${styles.toast} ${toast ? styles.toastVisible : ""}`} role="status" aria-live="polite"><CheckCircle2 size={17} />{toast}</div>
    </div>
  );
}

function DirectoryLoading({
  state,
  onRetry,
  onSignOut,
  signingOut,
}: {
  state: DirectoryState | "unlinked";
  onRetry: () => void;
  onSignOut: () => void;
  signingOut: boolean;
}) {
  const isUnlinked = state === "unlinked";
  const hasError = state === "error" || isUnlinked;
  return <div className={styles.shell} data-company="mam">
    <aside className={styles.sidebar} aria-label="People Hub navigation">
      <div className={styles.brandRow}><BrandMark /></div>
    </aside>
    <div className={styles.workspace}>
      <header className={styles.topbar} />
      <main className={styles.main} id="main-content">
        <div className={styles.emptyState}>
          <UsersRound size={25} />
          <strong>{isUnlinked ? "Your account is not linked to an active employee" : state === "error" ? "The directory could not be loaded" : "Loading your profile"}</strong>
          <span>{isUnlinked
            ? "Retry after HR links this login to your directory record, or sign out and use another account."
            : state === "error"
              ? "Retry the directory connection or ask the system administrator to check your account link."
              : "Connecting to the live organisation directory…"}</span>
          {hasError ? <div className={styles.directoryRecoveryActions}>
            <button className={styles.secondaryButton} type="button" onClick={onRetry}>Retry directory</button>
            <button className={styles.primaryButton} type="button" onClick={onSignOut} disabled={signingOut}>{signingOut ? "Signing out…" : "Sign out"}</button>
          </div> : null}
        </div>
      </main>
    </div>
  </div>;
}

function StatusPill({ status }: { status: RequestStatus }) {
  return <span className={`${styles.status} ${status === BALANCE_PENDING_STATUS ? styles.statusBalancePending : styles[`status${status}`]}`}><i />{status === BALANCE_PENDING_STATUS ? "Waiting for balance" : status}</span>;
}

function HomeView({ profile, requests, myRequests, pending, canReview, onNavigate, onSelect, isNonRosterSystemAdmin = false, workSchedule }: { profile: Profile; requests: LeaveRequest[]; myRequests: LeaveRequest[]; pending: LeaveRequest[]; canReview: boolean; onNavigate: (view: AppView, section?: LeaveSection) => void; onSelect: (id: string, section?: LeaveSection) => void; isNonRosterSystemAdmin?: boolean; workSchedule?: ReactNode }) {
  if (isNonRosterSystemAdmin) {
    return (
      <div className={styles.dashboard}>
        {workSchedule}
        <section className={styles.panel}>
          <div className={styles.emptyState}>
            <ShieldCheck size={24} />
            <strong>Choose a profile or open People</strong>
            {canReview && pending.length ? <button className={styles.primaryButton} type="button" onClick={() => onNavigate("leave", "approvals")}>Review leave ({pending.length})</button> : null}
            <button className={styles.secondaryButton} type="button" onClick={() => onNavigate("people")}>Open People</button>
          </div>
        </section>
      </div>
    );
  }

  const activeOwnRequests = myRequests.filter((request) => request.status !== "Cancelled");
  const pendingOwnRequests = activeOwnRequests.filter((request) => request.status === "Pending" || request.status === BALANCE_PENDING_STATUS);
  const homeOwnRequests = pendingOwnRequests.length ? pendingOwnRequests : activeOwnRequests.slice(0, 1);
  const ownLeaveCards = homeOwnRequests.map((request) => (
    <button key={request.id} className={styles.nextLeaveSimple} type="button" onClick={() => onSelect(request.id, "requests")}>
      <span><StatusPill status={request.status} /><strong>{request.leaveType}</strong><small>{request.dateLabel} · {formatDurationWithTime(request)}</small></span>
      <ChevronRight size={17} />
    </button>
  ));
  const attentionRequests = canReview ? pending : requests.filter((request) => request.status === "Pending" && request.personId !== profile.id);
  const attentionTitle = canReview ? "Needs review" : "Pending leave";
  const recordSection: LeaveSection = canReview ? "approvals" : "requests";
  if (!canReview) {
    return (
      <div className={styles.dashboard}>
        {workSchedule}
        <section className={`${styles.panel} ${styles.myLeavePanel} ${styles.personalLeavePanel}`}>
          <PanelHeader title="My leave" action="Open my leave" onAction={() => onNavigate("leave")} />
          {ownLeaveCards.length ? ownLeaveCards : <div className={styles.emptyState}><CalendarDays size={24} /><strong>No leave requests</strong></div>}
        </section>
      </div>
    );
  }

  return (
    <div className={styles.dashboard}>
      {workSchedule}
      <div className={styles.homeGrid}>
        <section className={`${styles.panel} ${styles.attentionPanel}`}>
          <PanelHeader title={attentionTitle} action="Open requests" onAction={() => onNavigate("leave", recordSection)} />
          <div className={styles.recordList}>
            {attentionRequests.slice(0, 3).map((request) => <button type="button" onClick={() => onSelect(request.id, recordSection)} key={request.id}><span className={styles.avatarSoft}>{request.initials}</span><span><strong>{request.employee}</strong><small>{request.leaveType} · {request.dateLabel}</small></span><span className={styles.dayCount}>{request.hours ?? request.days}<small>{request.hours ? (request.hours === 1 ? "hour" : "hours") : request.days === 1 ? "day" : "days"}</small></span><ChevronRight size={16} /></button>)}
            {!attentionRequests.length ? <div className={styles.emptyState}><CheckCircle2 size={24} /><strong>Nothing needs action</strong></div> : null}
          </div>
        </section>

        <section className={`${styles.panel} ${styles.myLeavePanel}`}>
          <PanelHeader title="My leave" action="Open my leave" onAction={() => onNavigate("leave")} />
          {ownLeaveCards.length ? ownLeaveCards : <div className={styles.emptyState}><CalendarDays size={24} /><strong>No leave requests yet</strong></div>}
        </section>
      </div>
    </div>
  );
}

function PanelHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return <header className={styles.panelHeader}><h2>{title}</h2>{action && onAction ? <button type="button" onClick={onAction} aria-label={action} title={action}><ChevronRight size={18} aria-hidden="true" /></button> : null}</header>;
}

function LeaveWorkspaceLoadBoundary({ loading, children }: { loading: boolean; children: ReactNode }) {
  return loading ? <LeaveLoadingState /> : children;
}

function LeaveLoadingState() {
  return (
    <section className={`${styles.panel} ${styles.emptyState}`} role="status" aria-live="polite" aria-busy="true">
      <Clock3 size={24} aria-hidden="true" />
      <strong>Loading leave</strong>
      <span>Fetching your authorised leave workspace…</span>
    </section>
  );
}

function LeaveView({ leavePriority, onBalancesSaved, profile, section, requests, allRequests, selected, filter, today, pending, canReview, canViewAllLeave, canAccessBalance, balanceContent, selectedId, note, calendarRequests, calendarCheckIns, attachmentsByRequestId, busy, readOnly, hidePrivateDetails, canApplyForLeave, canCancelOwnLeave, mobileDetailOpen, cancellationRequestId, cancellationError, cancelledRequestId, onRequestLeave, onFilter, onSection, onNote, onSelect, onCloseMobileDetail, onDecision, onAddSupportingFiles, onDeleteSupportingFile, onStartCancellation, onDismissCancellation, onConfirmCancellation }: { leavePriority?: LeavePriorityWorkspace; onBalancesSaved: () => Promise<void>; profile: Profile; section: LeaveSection; requests: LeaveRequest[]; allRequests: LeaveRequest[]; selected?: LeaveRequest; filter: LeaveRegisterFilter; today?: string; pending: LeaveRequest[]; canReview: boolean; canViewAllLeave?: boolean; canAccessBalance: boolean; balanceContent: ReactNode; selectedId: string; note: string; calendarRequests: LeaveRequest[]; calendarCheckIns: CheckInCalendarEntry[]; attachmentsByRequestId: Map<string, LeaveAttachment[]>; busy: boolean; readOnly: boolean; hidePrivateDetails: boolean; canApplyForLeave: boolean; canCancelOwnLeave: boolean; mobileDetailOpen: boolean; cancellationRequestId: string | null; cancellationError: string; cancelledRequestId: string | null; onRequestLeave: () => void; onFilter: (filter: LeaveRegisterFilter) => void; onSection: (section: LeaveSection) => void; onNote: (note: string) => void; onSelect: (id: string, section?: LeaveSection) => void; onCloseMobileDetail: () => void; onDecision: (status: LeaveDecision) => void; onAddSupportingFiles: (requestId: string, files: File[]) => Promise<void>; onDeleteSupportingFile: (attachmentId: string) => Promise<void>; onStartCancellation: (requestId: string) => void; onDismissCancellation: () => void; onConfirmCancellation: (requestId: string) => void }) {
  const applyAction = canApplyForLeave ? <button className={`${styles.primaryButton} ${styles.applyForLeaveButton}`} type="button" onClick={onRequestLeave} disabled={busy} aria-haspopup="dialog" aria-label="Apply for leave" title="Apply for leave"><Plus aria-hidden="true" size={17} /><span className={styles.applyFullLabel}>Apply for leave</span><span className={styles.applyCompactLabel}>Apply</span></button> : null;
  return (
    <section className={styles.leaveDesk}>
      <div className={styles.leaveHeader}>
      {canReview || canAccessBalance ? (
        <div className={styles.leaveSwitch} aria-label="Leave workspace">
          <button className={section === "requests" ? styles.leaveSwitchActive : ""} type="button" aria-pressed={section === "requests"} ref={section === "requests" ? revealSelectedLeaveTab : undefined} onClick={() => onSection("requests")}>
            <strong>Leave register</strong><i>{allRequests.length}</i>
          </button>
          {canReview ? <button className={section === "approvals" ? styles.leaveSwitchActive : ""} type="button" aria-pressed={section === "approvals"} ref={section === "approvals" ? revealSelectedLeaveTab : undefined} onClick={() => onSection("approvals")}>
            <strong>Approvals</strong><i>{pending.length}</i>
          </button> : null}
          {canAccessBalance ? <button className={section === "balance" ? styles.leaveSwitchActive : ""} type="button" aria-pressed={section === "balance"} ref={section === "balance" ? revealSelectedLeaveTab : undefined} onClick={() => onSection("balance")}>
            <strong>Balance</strong>
          </button> : null}
        </div>
      ) : null}
      {applyAction}
      </div>
      {section === "requests" ? <RequestsView key={filter} today={today} profile={profile} requests={requests} allRequests={allRequests} selected={selected} filter={filter} canReview={canReview} canViewAllLeave={canViewAllLeave} attachmentsByRequestId={attachmentsByRequestId} readOnly={readOnly} hidePrivateDetails={hidePrivateDetails} canCancelOwnLeave={canCancelOwnLeave} mobileDetailOpen={mobileDetailOpen} cancellationRequestId={cancellationRequestId} cancellationError={cancellationError} cancelledRequestId={cancelledRequestId} busy={busy} onFilter={onFilter} onSelect={(id) => onSelect(id, "requests")} onViewMore={(id) => onSelect(id, "approvals")} onCloseMobileDetail={onCloseMobileDetail} onAddSupportingFiles={onAddSupportingFiles} onDeleteSupportingFile={onDeleteSupportingFile} onStartCancellation={onStartCancellation} onDismissCancellation={onDismissCancellation} onConfirmCancellation={onConfirmCancellation} /> : null}
      {section === "approvals" && canReview ? <ApprovalsView leavePriority={leavePriority} onBalancesSaved={onBalancesSaved} pending={pending} selected={selected} selectedId={selectedId} note={note} calendarRequests={calendarRequests} calendarCheckIns={calendarCheckIns} attachmentsByRequestId={attachmentsByRequestId} busy={busy} readOnly={readOnly} onNote={onNote} onSelect={(id) => onSelect(id, "approvals")} onDecision={onDecision} onDeleteSupportingFile={onDeleteSupportingFile} /> : null}
      {section === "balance" && canAccessBalance ? <div className={styles.balanceWorkspace}>{balanceContent}</div> : null}
    </section>
  );
}

type LeaveRegisterSort = "default" | "oldest" | "employee" | "leaveType";

function getLeaveRegisterPage(requests: LeaveRequest[], query: string, sort: LeaveRegisterSort, page: number, pageSize: number) {
  const needle = query.trim().toLocaleLowerCase();
  const matching = requests.filter((request) => !needle || [request.employee, request.leaveType, request.team, request.dateLabel, request.startDate, request.endDate, request.status]
    .join(" ").toLocaleLowerCase().includes(needle));
  const sorted = sort === "default" ? matching : [...matching].sort((first, second) => {
    if (sort === "oldest") return first.startDate.localeCompare(second.startDate) || first.id.localeCompare(second.id);
    if (sort === "employee") return first.employee.localeCompare(second.employee) || first.id.localeCompare(second.id);
    return first.leaveType.localeCompare(second.leaveType) || first.id.localeCompare(second.id);
  });
  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  return { rows: sorted.slice((currentPage - 1) * pageSize, currentPage * pageSize), total: sorted.length, totalPages, page: currentPage };
}

function getLeaveRegisterSelectionPage(requests: LeaveRequest[], selectedId: string, query: string, sort: LeaveRegisterSort, pageSize: number) {
  const visible = getLeaveRegisterPage(requests, query, sort, 1, Math.max(1, requests.length)).rows;
  const index = visible.findIndex((request) => request.id === selectedId);
  return index < 0 ? null : Math.floor(index / pageSize) + 1;
}

function RequestsView({ profile, requests, allRequests, selected, filter, today = melbourneToday(), canReview, canViewAllLeave, attachmentsByRequestId, readOnly, hidePrivateDetails, canCancelOwnLeave, mobileDetailOpen, cancellationRequestId, cancellationError, cancelledRequestId, busy, onFilter, onSelect, onViewMore, onCloseMobileDetail, onAddSupportingFiles, onDeleteSupportingFile, onStartCancellation, onDismissCancellation, onConfirmCancellation }: { profile: Profile; requests: LeaveRequest[]; allRequests: LeaveRequest[]; selected?: LeaveRequest; filter: LeaveRegisterFilter; today?: string; canReview: boolean; canViewAllLeave?: boolean; attachmentsByRequestId: Map<string, LeaveAttachment[]>; readOnly: boolean; hidePrivateDetails: boolean; canCancelOwnLeave: boolean; mobileDetailOpen: boolean; cancellationRequestId: string | null; cancellationError: string; cancelledRequestId: string | null; busy: boolean; onFilter: (filter: LeaveRegisterFilter) => void; onSelect: (id: string) => void; onViewMore: (id: string) => void; onCloseMobileDetail: () => void; onAddSupportingFiles: (requestId: string, files: File[]) => Promise<void>; onDeleteSupportingFile: (attachmentId: string) => Promise<void>; onStartCancellation: (requestId: string) => void; onDismissCancellation: () => void; onConfirmCancellation: (requestId: string) => void }) {
  const filters: LeaveRegisterFilter[] = ["All", "Pending", BALANCE_PENDING_STATUS, "Approved", "Declined", "Cancelled", "Completed"];
  const isEmployee = !canReview && !canViewAllLeave;
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<LeaveRegisterSort>("default");
  const [pageSize, setPageSize] = useState(20);
  const [pageState, setPageState] = useState({ selectedId: selected?.id, page: Math.floor(Math.max(0, requests.findIndex((request) => request.id === selected?.id)) / 20) + 1 });
  const page = pageState.selectedId === selected?.id ? pageState.page
    : getLeaveRegisterSelectionPage(requests, selected?.id ?? "", query, sort, pageSize) ?? 1;
  const setPage = (nextPage: number) => setPageState({ selectedId: selected?.id, page: nextPage });
  const register = getLeaveRegisterPage(requests, query, sort, page, pageSize);
  const pageSelected = register.rows.find((request) => request.id === selected?.id);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const mobileDetailDialogRef = useRef<HTMLElement>(null);
  const mobileDetailCloseButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 680px)");
    const updateViewport = () => setIsMobileViewport(mediaQuery.matches);
    updateViewport();
    mediaQuery.addEventListener("change", updateViewport);
    return () => mediaQuery.removeEventListener("change", updateViewport);
  }, []);

  const mobileDetailDialogOpen = Boolean(mobileDetailOpen && isMobileViewport && pageSelected);
  useDialogFocus(
    mobileDetailDialogOpen,
    mobileDetailDialogRef,
    mobileDetailCloseButtonRef,
    onCloseMobileDetail,
  );

  return (
    <section className={styles.recordsWorkspace}>
      <div className={styles.viewToolbar}>
        <div className={styles.filterTabs} role="group" aria-label="Leave request status">{filters.map((item) => <button aria-pressed={filter === item} className={filter === item ? styles.filterActive : ""} type="button" onClick={() => onFilter(item)} key={item}>{item === BALANCE_PENDING_STATUS ? "Waiting for balance" : item}<span>{item === "All" ? allRequests.length : allRequests.filter((request) => getLeaveRegisterStatus(request, today) === item).length}</span></button>)}</div>
      </div>
      <div className={registerToolbar.toolbar}>
        <div className={registerToolbar.controls}>
          <label className={registerToolbar.search}><Search size={17} aria-hidden="true" /><input aria-label="Search leave requests" placeholder="Search leave requests" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} /></label>
          <label className={registerToolbar.select}>Sort by<select aria-label="Sort leave requests" value={sort} onChange={(event) => { setSort(event.target.value as LeaveRegisterSort); setPage(1); }}><option value="default">Newest first</option><option value="oldest">Oldest first</option><option value="employee">Employee A–Z</option><option value="leaveType">Leave type A–Z</option></select></label>
          <label className={registerToolbar.select}>Rows<select aria-label="Leave requests per page" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}><option value={10}>10</option><option value={20}>20</option><option value={50}>50</option></select></label>
        </div>
        <span className={registerToolbar.count} aria-live="polite">{register.total === requests.length ? `${register.total} requests` : `${register.total} of ${requests.length} requests`}</span>
      </div>
      <div className={`${styles.recordsGrid} ${isEmployee ? styles.employeeRecordsGrid : ""} ${!pageSelected ? styles.recordsGridNoDetail : ""} ${mobileDetailDialogOpen ? styles.recordsGridMobileDetailOpen : ""}`}>
        <div className={styles.recordsTable}>
          <div className={`${styles.tableHead} ${isEmployee ? styles.employeeTableRow : ""}`} aria-hidden="true">{!isEmployee ? <span>Employee</span> : null}<span>Leave</span><span>Dates</span><span>Duration</span><span>Status</span><span /></div>
          <ul className={styles.recordsList} role="list" aria-label="Leave requests">
          {register.rows.map((request) => <li key={request.id}><button className={`${styles.tableRow} ${isEmployee ? styles.employeeTableRow : ""} ${pageSelected?.id === request.id ? styles.tableRowActive : ""}`} type="button" onClick={() => onSelect(request.id)} aria-label={`View leave details for ${request.personId === profile.id ? "you" : request.employee}: ${request.leaveType}, ${request.dateLabel}, ${formatDuration(request)}, ${request.status}`}>{!isEmployee ? <span><i aria-hidden="true">{request.initials}</i><b>{request.personId === profile.id ? "You" : request.employee}<small>{request.team}</small></b></span> : null}<span><b>{request.leaveType}</b></span><span>{request.dateLabel}</span><span>{formatDuration(request)}</span><span><StatusPill status={request.status} /></span><ChevronRight size={15} aria-hidden="true" /></button></li>)}
          </ul>
          {!register.total ? <div className={styles.emptyState}><Search size={23} /><strong>{allRequests.length ? "No matching requests" : "No leave requests"}</strong></div> : null}
          {register.total > pageSize ? <nav className={styles.registerPagination} aria-label="Leave request pagination"><span aria-live="polite">Page {register.page} of {register.totalPages} · {((register.page - 1) * pageSize) + 1}–{Math.min(register.page * pageSize, register.total)} of {register.total}</span><div><button type="button" aria-label="Previous page" disabled={register.page === 1} onClick={() => setPage(register.page - 1)}>Previous</button><button type="button" aria-label="Next page" disabled={register.page === register.totalPages} onClick={() => setPage(register.page + 1)}>Next</button></div></nav> : null}
        </div>
        {pageSelected ? <>
          {mobileDetailDialogOpen ? <button className={styles.mobileDetailBackdrop} type="button" aria-label="Close leave details" onClick={onCloseMobileDetail} /> : null}
          <RequestDetail profile={profile} request={pageSelected} attachments={attachmentsByRequestId.get(pageSelected.id) ?? []} canReview={canReview} canViewAllLeave={canViewAllLeave} readOnly={readOnly} hidePrivateDetails={hidePrivateDetails} canCancelOwnLeave={canCancelOwnLeave} mobileOpen={mobileDetailDialogOpen} mobileDialogRef={mobileDetailDialogRef} mobileCloseButtonRef={mobileDetailCloseButtonRef} cancellationRequestId={cancellationRequestId} cancellationError={cancellationError} cancellationSucceeded={cancelledRequestId === pageSelected.id} busy={busy} onViewMore={onViewMore} onCloseMobileDetail={onCloseMobileDetail} onAddSupportingFiles={onAddSupportingFiles} onDeleteSupportingFile={onDeleteSupportingFile} onStartCancellation={onStartCancellation} onDismissCancellation={onDismissCancellation} onConfirmCancellation={onConfirmCancellation} />
        </> : null}
      </div>
    </section>
  );
}

function RequestDetail({ profile, request, attachments, canReview, canViewAllLeave, readOnly, hidePrivateDetails, canCancelOwnLeave, mobileOpen, mobileDialogRef, mobileCloseButtonRef, cancellationRequestId, cancellationError, cancellationSucceeded, busy, onViewMore, onCloseMobileDetail, onAddSupportingFiles, onDeleteSupportingFile, onStartCancellation, onDismissCancellation, onConfirmCancellation }: { profile: Profile; request: LeaveRequest; attachments: LeaveAttachment[]; canReview: boolean; canViewAllLeave?: boolean; readOnly: boolean; hidePrivateDetails: boolean; canCancelOwnLeave: boolean; mobileOpen: boolean; mobileDialogRef: RefObject<HTMLElement | null>; mobileCloseButtonRef: RefObject<HTMLButtonElement | null>; cancellationRequestId: string | null; cancellationError: string; cancellationSucceeded: boolean; busy: boolean; onViewMore: (id: string) => void; onCloseMobileDetail: () => void; onAddSupportingFiles: (requestId: string, files: File[]) => Promise<void>; onDeleteSupportingFile: (attachmentId: string) => Promise<void>; onStartCancellation: (requestId: string) => void; onDismissCancellation: () => void; onConfirmCancellation: (requestId: string) => void }) {
  const detailTitleId = useId();
  const showEmployee = (canReview || canViewAllLeave) && request.personId !== profile.id;
  const isConfirmingCancellation = cancellationRequestId === request.id;
  const isCancelled = request.status === "Cancelled" || cancellationSucceeded;
  const submissionDate = formatSubmissionDate(request.submittedAt);
  const canCancel = !readOnly
    && !isCancelled
    && canCancelOwnLeave
    && request.canCancel === true;
  const canAddAttachments = !readOnly && request.canAttach === true;
  return <aside
    aria-label={mobileOpen ? undefined : `${request.leaveType} leave details`}
    aria-labelledby={mobileOpen ? detailTitleId : undefined}
    aria-modal={mobileOpen || undefined}
    className={`${styles.detailPanel} ${mobileOpen ? styles.mobileDetailPanelOpen : styles.mobileDetailPanelClosed}`}
    ref={mobileDialogRef}
    role={mobileOpen ? "dialog" : undefined}
    tabIndex={mobileOpen ? -1 : undefined}
  >
    {mobileOpen ? <button className={styles.mobileDetailClose} type="button" aria-label="Close leave details" onClick={onCloseMobileDetail} ref={mobileCloseButtonRef}><X aria-hidden="true" size={18} /></button> : null}
    {showEmployee ? <>
      <header>
        <span className={styles.avatarOrange}>{request.initials}</span>
        <span><h2 id={detailTitleId}>{request.employee}</h2></span>
      </header>
    </> : null}
    {!showEmployee ? <div className={styles.mobileDetailHeading}><span><h2 id={detailTitleId}>{request.leaveType}</h2></span><StatusPill status={request.status} /></div> : null}
    <dl>
      {submissionDate ? <div><dt>Submission date</dt><dd>{submissionDate}</dd></div> : null}
      {showEmployee ? <div><dt>Leave type</dt><dd>{request.leaveType}</dd></div> : null}
      <div><dt>When</dt><dd>{request.dateLabel}</dd></div>
      <div><dt>Duration</dt><dd>{formatDurationWithTime(request)}</dd></div>
      <div><dt>Assigned reviewer</dt><dd>{request.approvalRequired ? request.assignedReviewerLabel ?? "Authorised reviewer" : "Not required"}</dd></div>
    </dl>
    {canCancel ? <section className={styles.cancelLeaveAction}>{!isConfirmingCancellation ? <button id={cancelLeaveTriggerId(request.id)} className={styles.cancelLeaveButton} type="button" onClick={() => onStartCancellation(request.id)} disabled={busy}><XCircle aria-hidden="true" size={16} /> Cancel leave</button> : <><span>Cancel leave?</span><p>This cannot be undone.</p>{cancellationError ? <p className={styles.cancelLeaveError} role="alert">{cancellationError}</p> : null}<div className={styles.cancelLeaveControls}><button className={styles.cancelLeaveKeepButton} type="button" onClick={onDismissCancellation} disabled={busy}>Keep leave</button><button className={styles.cancelLeaveConfirmButton} type="button" onClick={() => onConfirmCancellation(request.id)} disabled={busy}><XCircle aria-hidden="true" size={16} /> {busy ? "Cancelling…" : "Cancel leave"}</button></div></>}</section> : null}
    {!hidePrivateDetails && request.employeeNote ? <section><span>{request.approvalRequired ? "Employee note" : "Private note"}</span><p>{request.employeeNote}</p></section> : null}
    {!hidePrivateDetails && request.managerNote ? <section><span>Reviewer decision note</span><p>{request.managerNote}</p></section> : null}
    {!hidePrivateDetails ? <AttachmentList attachments={attachments} busy={busy} onDelete={onDeleteSupportingFile} /> : null}
    {!hidePrivateDetails && request.status !== "Declined" && request.status !== "Cancelled" ? <SickEvidenceNotice dueDate={request.evidenceDueDate} hasEvidence={attachments.length > 0} /> : null}
    {!hidePrivateDetails && canAddAttachments ? <section className={styles.attachmentUpload}>

      {attachments.length ? <p>{attachments.length} of {MAX_LEAVE_ATTACHMENTS} files</p> : null}
      <label className={styles.attachmentUploadButton} data-busy={busy ? "true" : "false"}>
        <Upload aria-hidden="true" size={15} /> {busy ? "Uploading…" : "Add files"}
        <input
          className={styles.srOnly}
          type="file"
          accept={LEAVE_ATTACHMENT_ACCEPT}
          multiple
          disabled={busy}
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            if (files.length) void onAddSupportingFiles(request.id, files);
          }}
        />
      </label>
      <small>PDF or image · Max 5 MB</small>
    </section> : null}
    {canReview && request.canDecide ? <button className={`${styles.primaryButton} ${styles.viewMoreButton}`} type="button" disabled={busy} onClick={() => onViewMore(request.id)}>View more <ChevronRight size={16} aria-hidden="true" /></button> : null}
  </aside>;
}


function ApprovalsView({ leavePriority, onBalancesSaved, pending, selected, selectedId, note, calendarRequests, calendarCheckIns, attachmentsByRequestId, busy, readOnly, onNote, onSelect, onDecision, onDeleteSupportingFile }: { leavePriority?: LeavePriorityWorkspace; onBalancesSaved: () => Promise<void>; pending: LeaveRequest[]; selected?: LeaveRequest; selectedId: string; note: string; calendarRequests: LeaveRequest[]; calendarCheckIns: CheckInCalendarEntry[]; attachmentsByRequestId: Map<string, LeaveAttachment[]>; busy: boolean; readOnly: boolean; onNote: (note: string) => void; onSelect: (id: string) => void; onDecision: (status: LeaveDecision) => void; onDeleteSupportingFile: (attachmentId: string) => Promise<void> }) {
  const person = leavePriority?.people.find((person) => person.personId === selected?.personId);
  const priorityRequest = leavePriority?.requests.find((request) => request.id === selected?.id);
  const requiredHours = selected ? approvalRequestHours(selected, priorityRequest) : null;
  const coverage = selected ? approvalBalanceCoverage(person, selected.leaveType, requiredHours,
    selected.status === BALANCE_PENDING_STATUS ? { ...priorityRequest, pendingBalance: true } : priorityRequest) : null;
  const annual = selected?.leaveType === "Annual leave";
  const insufficient = annual && coverage === "Not enough balance";
  const needsCheck = annual && coverage !== "Enough balance" && !insufficient;
  const waiting = insufficient && selected?.status === BALANCE_PENDING_STATUS;
  const approvalLabel = needsCheck ? "Check balance" : waiting ? "Waiting for balance" : insufficient ? "Approve pending balance" : "Approve";
  const showQueue = pending.length > 1 || !selected;
  return <div className={`${styles.approvalGrid} ${!selected ? styles.approvalGridEmpty : ""} ${!showQueue ? styles.approvalGridSingle : ""}`}>
    {showQueue ? <section className={`${styles.panel} ${styles.queue}`}><PanelHeader title="Requests" />{pending.length ? pending.map((request) => <button className={selectedId === request.id ? styles.queueActive : ""} type="button" onClick={() => onSelect(request.id)} disabled={busy} key={request.id}><span className={styles.avatarSoft}>{request.initials}</span><span><strong>{request.employee}</strong><small>{request.leaveType} · {request.dateLabel}</small></span><ChevronRight size={16} /></button>) : <div className={styles.emptyState}><CheckCircle2 size={25} /><strong>Nothing needs review</strong></div>}</section> : null}
    {selected ? <section className={`${styles.panel} ${styles.approvalRecord}`}>
      <header className={styles.approvalHeader}><span className={styles.avatarOrange}>{selected.initials}</span><span><h2>{selected.employee}</h2></span><StatusPill status={selected.status} /></header>
      <strong className={styles.requestDetailsHeading}>Request details</strong>
      <div className={styles.factGrid}><article><CalendarDays size={17} /><span><strong>{selected.dateLabel}</strong></span></article><article><Clock3 size={17} /><span><span className={styles.approvalDuration}><strong>{formatDuration({ ...selected, hours: selected.hours == null ? undefined : requiredHours ?? undefined })}</strong>{selected.hours == null && requiredHours != null ? <span>{requiredHours} hours</span> : null}<ApprovalBalancePill workspace={leavePriority} personId={selected.personId} requestId={selected.id} leaveType={selected.leaveType} requiredHours={requiredHours} pendingBalance={selected.status === BALANCE_PENDING_STATUS} /></span>{formatTimeRange(selected) ? <small>{formatTimeRange(selected)}</small> : null}</span></article><article><ClipboardList size={17} /><span><strong>{selected.leaveType}</strong></span></article></div>
      <ApprovalLeaveBalances key={`balances:${selected.id}`} workspace={leavePriority} personId={selected.personId} requestId={selected.id} leaveType={selected.leaveType} busy={busy || readOnly} onSaved={onBalancesSaved} />
      {selected.employeeNote ? <div className={styles.privateNote}><span>Note</span><p>{selected.employeeNote}</p></div> : null}
      <AttachmentList attachments={attachmentsByRequestId.get(selected.id) ?? []} busy={busy} onDelete={onDeleteSupportingFile} />
      <SickEvidenceNotice dueDate={selected.evidenceDueDate} hasEvidence={(attachmentsByRequestId.get(selected.id)?.length ?? 0) > 0} />
      {selected.status === "Pending" || selected.status === BALANCE_PENDING_STATUS ? <div className={styles.decisionBox}>
        <label><span>Note <small>Required to decline</small></span><textarea rows={2} value={note} onChange={(event) => onNote(event.target.value)} disabled={busy || readOnly} /></label>
        <div>
          <button className={styles.declineButton} type="button" onClick={() => onDecision("Declined")} disabled={busy || readOnly}><XCircle size={16} /> Decline</button>
          <button className={styles.approveButton} type="button" onClick={() => onDecision(insufficient ? BALANCE_PENDING_STATUS : "Approved")} disabled={busy || readOnly || needsCheck || waiting}><CheckCircle2 size={16} /> {busy ? "Sending…" : approvalLabel}</button>
        </div>
      </div> : null}
      <ApprovalCalendar key={`calendar:${selected.id}`} selected={selected} requests={calendarRequests} checkIns={calendarCheckIns} />
    </section> : null}
  </div>;
}

// Calendar entries are labelled "Company · Team", but a review record only
// carries its company. Resolve the applicant's calendar team, falling back to
// the whole company when the applicant has no visible calendar entry.
function approvalCalendarTeamLeave(selected: LeaveRequest, requests: LeaveRequest[], rangeStart: string, rangeEnd: string) {
  const applicantTeam = requests.find((request) => request.id === selected.id)?.team
    ?? requests.find((request) => request.personId === selected.personId)?.team;
  const isApplicantTeam = (team: string) => applicantTeam
    ? team === applicantTeam
    : team === selected.team || team.startsWith(`${selected.team} · `);
  return requests.filter((request) => request.id !== selected.id && request.personId !== selected.personId && isApplicantTeam(request.team) && request.status !== "Declined" && request.status !== "Cancelled" && request.endDate >= rangeStart && request.startDate <= rangeEnd);
}

function ApprovalCalendar({ selected, requests, checkIns }: { selected: LeaveRequest; requests: LeaveRequest[]; checkIns: CheckInCalendarEntry[] }) {
  const [expanded, setExpanded] = useState(false);
  const calendarId = useId();
  const days = getApprovalCalendarDays(selected, expanded);
  const rangeStart = days[0].iso;
  const rangeEnd = days[days.length - 1].iso;
  const teamLeave = approvalCalendarTeamLeave(selected, requests, rangeStart, rangeEnd);
  const rangeCheckIns = checkIns.filter((entry) => entry.dueDate >= rangeStart && entry.dueDate <= rangeEnd);

  return (
    <section className={styles.calendarImpact} aria-label="Team calendar">
      <div className={styles.impactLegend} aria-label="Calendar legend">
        <span><i className={styles.legendApplicant} />This request</span>
        <span><i className={styles.legendApproved} />Approved leave</span>
        <span><i className={styles.legendPending} />Pending leave</span>
        <span><i className={styles.legendCheckIn} />Check-in</span>
      </div>
      <div id={calendarId} role="region" className={styles.reviewCalendarViewport} tabIndex={0} aria-label="Scrollable team calendar comparison">
        <div className={styles.reviewCalendar} role="grid" aria-label={`Team calendar from ${formatDateRange(rangeStart, rangeEnd)}`}>
          <div className={styles.reviewCalendarWeek} role="row">
            {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((weekday) => <span role="columnheader" key={weekday}>{weekday}</span>)}
          </div>
          <div className={styles.reviewCalendarGrid}>
            {days.map((day, index) => {
              const isRequestedDay = day.iso >= selected.startDate && day.iso <= selected.endDate;
              const otherLeave = teamLeave.filter((request) => day.iso >= request.startDate && day.iso <= request.endDate);
              const dayCheckIns = rangeCheckIns.filter((entry) => entry.dueDate === day.iso);
              return (
                <div className={`${styles.reviewCalendarDay} ${day.isWeekend ? styles.reviewCalendarWeekend : ""} ${isRequestedDay ? styles.reviewCalendarRequestedDay : ""}`} role="gridcell" key={day.iso}>
                  <time dateTime={day.iso}><b>{day.day}</b>{day.day === 1 || index === 0 ? <span>{day.month}</span> : null}</time>
                  {isRequestedDay ? <article className={styles.reviewEventApplicant}><i>{selected.initials}</i><span><strong>{selected.employee}</strong><small>{formatTimeRange(selected) || "This request"}</small></span></article> : null}
                  {otherLeave.map((request) => <article className={request.status === "Approved" ? styles.reviewEventApproved : styles.reviewEventPending} key={request.id}><i>{request.initials}</i><span><strong>{request.employee}</strong><small>{formatTimeRange(request) || `${request.status} leave`}</small></span></article>)}
                  {dayCheckIns.map((entry) => <article className={styles.reviewEventCheckIn} key={`checkin:${entry.reminderId}`}><i>CI</i><span><strong>{entry.employee}</strong><small>{checkInMilestoneLabel(entry.milestone)}{entry.sequence === "final" ? " · final reminder" : ""}</small></span></article>)}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <button className={styles.calendarExpandButton} type="button" aria-expanded={expanded} aria-controls={calendarId} onClick={() => setExpanded(!expanded)}>
        {expanded ? "Collapse calendar" : "Expand calendar"}
      </button>
    </section>
  );
}
