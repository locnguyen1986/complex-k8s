# complex-k8s — Soul

## Meta
| Field | Value |
|-------|-------|
| Created | 2026-03-12 |
| Updated | 2026-03-12 |

## Mission

To empower teams and AI agents to manage complex, Kubernetes-based software projects through structured, version-controlled markdown workflows — making project coordination as explicit, auditable, and automatable as the infrastructure it governs.

## Vision

A future where cloud-native project management is fully transparent: every decision captured in version control, every workflow automatable by AI agents, and every team member — human or machine — operating from a shared, living source of truth.

## Core Values

**Transparency** — All project state lives in plain text, committed to git. There are no hidden queues, no opaque dashboards. Anyone can audit what happened and why.

**Automation-first** — Repetitive coordination tasks belong to agents, not humans. We design workflows so AI can execute them reliably, reserving human attention for judgment and creativity.

**Simplicity** — Markdown files and git are the primitives. We resist the pull toward complex tooling when a well-structured file and a clear convention will do.

**Reliability** — Infrastructure and workflows that fail silently are unacceptable. We build systems that fail loudly, recover gracefully, and leave clear evidence of what went wrong.

**Collaboration** — Humans and AI agents share the same repository, the same conventions, and the same commit history. Good collaboration means both parties can navigate and contribute without friction.

## Guiding Principles

**Infrastructure as code** — Kubernetes manifests, configurations, and deployment definitions are versioned alongside project plans. The repository is the authoritative record of both what to build and how to run it.

**Declarative over imperative** — Describe the desired state; let the system converge to it. This applies equally to Kubernetes resources and to project workflows defined in markdown.

**Human-in-the-loop for destructive actions** — Agents may read, plan, and propose freely. Actions that delete resources, close issues in bulk, or modify production systems require explicit human confirmation.

**Fail fast and recover explicitly** — When a task fails, record it. When a workflow breaks, surface the error immediately rather than silently retrying. Recovery steps should be as documented as the happy path.

**Bidirectional traceability** — Every issue links to its tasks; every task links back to its issue. Every code change traces to a planning artifact. Broken links are bugs.

**Convention over configuration** — Shared file formats, ID schemes, and status vocabularies eliminate the need for per-team configuration. Consistency across projects is a feature, not a constraint.
