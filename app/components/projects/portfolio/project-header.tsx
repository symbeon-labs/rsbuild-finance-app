"use client";

import React from "react";
import { summarizeProjectHeader, type ProjectHeaderChipTone } from "@/lib/project-header";
import type { Project } from "./shared";

const toneStyles: Record<ProjectHeaderChipTone, React.CSSProperties> = {
  scope: { background: "rgba(16, 185, 129, 0.12)", borderColor: "rgba(16, 185, 129, 0.35)", color: "#047857" },
  money: { background: "var(--surface-raised, rgba(0,0,0,0.03))", borderColor: "var(--line)", color: "var(--foreground)" },
  paid: { background: "rgba(16, 185, 129, 0.10)", borderColor: "rgba(16, 185, 129, 0.30)", color: "#047857" },
  balance: { background: "rgba(245, 158, 11, 0.12)", borderColor: "rgba(245, 158, 11, 0.35)", color: "#B45309" },
  proposal: { background: "rgba(99, 102, 241, 0.09)", borderColor: "rgba(99, 102, 241, 0.28)", color: "#4F46E5" },
  status: { background: "var(--surface-raised, rgba(0,0,0,0.03))", borderColor: "var(--line)", color: "var(--foreground)" }
};

export function ProjectHeaderSummary({ project }: { project: Project }) {
  const summary = summarizeProjectHeader({
    description: project.description,
    status: project.status,
    budgetMinor: project.budget_minor,
    currency: project.currency,
    sprintTitles: project.project_sprints.map((sprint) => sprint.title)
  });

  return (
    <div style={{ display: "grid", gap: 10, minWidth: 0 }}>
      {summary.chips.length > 0 && (
        <ul
          aria-label="Resumo do projeto"
          style={{ display: "flex", flexWrap: "wrap", gap: 8, listStyle: "none", margin: 0, padding: 0 }}
        >
          {summary.chips.map((chip) => (
            <li
              key={`${chip.label}-${chip.value}`}
              style={{
                ...toneStyles[chip.tone],
                border: "1px solid",
                borderRadius: 999,
                display: "inline-flex",
                alignItems: "baseline",
                gap: 6,
                maxWidth: "100%",
                padding: "5px 10px",
                fontSize: 12.5,
                lineHeight: 1.35
              }}
            >
              <span style={{ fontWeight: 600, opacity: 0.78 }}>{chip.label}</span>
              <strong style={{ overflowWrap: "anywhere" }}>{chip.value}</strong>
            </li>
          ))}
        </ul>
      )}

      {summary.details && (
        <details>
          <summary
            style={{
              cursor: "pointer",
              width: "fit-content",
              color: "var(--muted)",
              fontSize: 12.5,
              fontWeight: 700
            }}
          >
            {summary.technicalState ? "Estado técnico e detalhes" : "Detalhes do projeto"}
          </summary>
          <div style={{ display: "grid", gap: 6, marginTop: 8, maxWidth: 920 }}>
            {summary.technicalState && (
              <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: "var(--foreground)" }}>
                {summary.technicalState}
              </p>
            )}
            <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.55, color: "var(--muted)" }}>
              {summary.details}
            </p>
          </div>
        </details>
      )}
    </div>
  );
}
