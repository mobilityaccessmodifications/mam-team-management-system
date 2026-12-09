import type { AnnualReviewReportRow, AnnualReviewStatus } from "@/lib/annual-review-report-types";

export function annualReviewReportStatus(status: AnnualReviewStatus) {
  return status === "Finalised" ? "Completed" : status;
}

export function summarizeFilteredAnnualReviews(rows: readonly AnnualReviewReportRow[]) {
  const applicable = rows.filter(row => row.status !== "Not Eligible" && (row.eligible === true || row.reviewTriggered));
  const triggered = applicable.filter(row => row.reviewTriggered).length;
  const completed = applicable.filter(row => annualReviewReportStatus(row.status) === "Completed").length;
  return {
    applicable: applicable.length,
    triggered,
    notTriggered: applicable.length - triggered,
    employeeCompleted: applicable.filter(row => row.employeeCompleted).length,
    managerCompleted: applicable.filter(row => row.managerCompleted).length,
    completed,
    directorsReview: rows.filter(row => row.status === "Directors Review").length,
    completionRate: applicable.length ? completed / applicable.length : null,
  };
}
