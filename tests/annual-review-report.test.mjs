import { test } from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import { flush, hooksHarness, loadModule, nodes, text } from "./helpers/contact-lifetime-harness.mjs";

const makeRow = (employeeName, status, fields = {}) => ({
  employeeId: employeeName, employeeName, company: "MAM", department: "Major",
  employeeActive: true, reviewYear: "2026", eligible: true, reviewTriggered: true,
  employeeCompleted: false, managerCompleted: false, status, ...fields,
});

test("completion combines both completion statuses and excludes Not Eligible even with recorded activity", () => {
  const { summarizeFilteredAnnualReviews } = loadModule("src/lib/annual-review-report.ts");
  const rows = [
    makeRow("Office", "Completed"),
    makeRow("Trade", "Finalised", { eligible: null, employeeCompleted: true, managerCompleted: true }),
    makeRow("Pending", "Not Triggered", { reviewTriggered: false }),
    makeRow("Started", "Awaiting Employee"),
    makeRow("Under tenure", "Not Eligible", { eligible: false, employeeCompleted: true }),
    makeRow("Unknown", "Not Triggered", { eligible: null, reviewTriggered: false }),
  ];
  assert.deepEqual(summarizeFilteredAnnualReviews(rows), {
    applicable: 4, triggered: 3, notTriggered: 1, employeeCompleted: 1,
    managerCompleted: 1, completed: 2, directorsReview: 0, completionRate: 0.5,
  });
  assert.equal(summarizeFilteredAnnualReviews(rows.slice(4)).completionRate, null);
});

test("the report cards and Finalised filter match the search and department selection", async () => {
  const rows = [
    makeRow("Synthetic One", "Completed"),
    makeRow("Synthetic Two", "Finalised"),
    makeRow("Synthetic Three", "Awaiting Both"),
    makeRow("Synthetic Four", "Awaiting Manager", { department: "Minor" }),
    makeRow("Synthetic Five", "Not Eligible", { eligible: false }),
  ];
  const harness = hooksHarness(React);
  const Report = loadModule("src/components/annual-review-report.tsx", {
    react: harness.react,
    "@/app/performance-reviews/report-actions": {
      loadAnnualReviewReport: async year => ({
        ok: true,
        report: { reviewYear: year, asOfDate: year + "-12-10", includesInactive: false, rows, summary: {} },
      }),
    },
  }).default;
  const render = () => {
    harness.begin();
    const tree = Report({});
    harness.effects();
    return tree;
  };
  const summary = tree => text(nodes(tree).find(node => node.props?.["aria-label"] === "Annual review report summary"));
  const filter = (tree, name, value) => {
    const label = nodes(tree).find(node => node.type === "label" && text(node).startsWith(name));
    nodes(label).find(node => node.type === "input" || node.type === "select").props.onChange({ target: { value } });
    return render();
  };
  render();
  await flush();
  let tree = render();
  const headers = nodes(tree).filter(node => node.type === "th" && node.props.scope === "col").map(text);
  assert.ok(headers.includes("Date triggered"));
  assert.ok(!headers.includes("Triggered by"));
  assert.equal(headers.length, 12);
  assert.match(summary(tree), /50%Completion rate2 of 4/);
  tree = filter(tree, "Department", "Major");
  assert.match(summary(tree), /66\.7%Completion rate2 of 3/);
  assert.match(text(tree), /Synthetic Five/);
  const toggleExclusion = checked => {
    const label = nodes(tree).find(node => node.type === "label" && text(node).trim() === "Exclude Not Eligible");
    nodes(label).find(node => node.type === "input").props.onChange({ target: { checked } });
    return render();
  };
  tree = toggleExclusion(true);
  assert.doesNotMatch(text(tree), /Synthetic Five/);
  assert.match(summary(tree), /66\.7%Completion rate2 of 3/);
  tree = toggleExclusion(false);
  assert.match(text(tree), /Synthetic Five/);
  tree = filter(tree, "Status", "Finalised");
  assert.match(summary(tree), /100%Completion rate2 of 2/);
  assert.equal(nodes(tree).filter(node => node.type === "tbody").flatMap(nodes).filter(node => node.type === "tr").length, 2);
  assert.doesNotMatch(summary(tree), /Employees|Not Eligible|Completed/);
  tree = filter(tree, "Search", "three");
  assert.match(summary(tree), /No eligible or triggered reviews/);
});
