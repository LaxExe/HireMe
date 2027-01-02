"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  GitBranch,
  Layers,
  Sliders,
  Sparkles,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";

const AGENT_EXECUTION_PROMPT = `You are operating the HireMe Agents Queue (/agents) to submit job applications cleanly.

For each entry inside the "Active Queue" section that shows status "Not Sent":
1. Download the locked PDF by clicking the filename button (e.g., First_Last_Role.pdf). Wait for the download to finish.
2. Open the adjacent external job posting URL in a new tab.
3. Complete the application form faithfully using the candidate data inside that downloaded PDF:
   - Upload the downloaded PDF directly (do NOT edit or reformat it).
   - Fill work authorization, education, links, and required questions truthfully.
   - If the portal pauses for manual review, captcha, or login, ask the user before proceeding.
4. Once the confirmation screen renders, return to /agents and toggle the "Sent to Company" switch on that exact row.
5. Click the now-enabled "Archive" button to move the completed entry into Archive and proceed to the next queued role.`;

const VALUE_PILLARS = [
  {
    title: "AI ATS Alignment",
    description:
      "Compares your experience against a job description, surfaces missing ATS keywords, and drafts targeted bullet and skill improvements grounded in your real work.",
    icon: Sparkles,
  },
  {
    title: "One-Page Layout Protection",
    description:
      "Keeps tailored bullets balanced so edits do not wrap awkwardly or spill onto a second page, with live previews and clean PDF or LaTeX (.tex) export.",
    icon: FileText,
  },
  {
    title: "Per-Role Isolation & Queue",
    description:
      "Every target role gets its own editable copy so your master resume stays untouched, and approved resumes move into a clean queue synced across devices.",
    icon: Layers,
  },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    tab: "Experience",
    route: "/experience",
    title: "Set up your master resume",
    description:
      "Create your source-of-truth resume once so every tailored application starts from accurate, well-structured experience.",
    highlights: [
      "Import an existing LaTeX (.tex) resume or fill in contact info, education, skills, experience, projects, and awards.",
      "Maintain multiple master resumes (e.g., Backend, ML, Full-Stack) and manage a shared Project Bank with selectable or pinned projects.",
      "Drag and drop section order and verify your baseline layout anytime with the built-in PDF visualizer.",
    ],
    icon: Sparkles,
  },
  {
    step: "02",
    tab: "Operations",
    route: "/operations",
    title: "Align with a job description using AI",
    description:
      "Match your resume directly to a role's requirements without rewriting from scratch or inflating your experience.",
    highlights: [
      "Enter the role title and paste a job posting URL to auto-fetch the description, or paste the description directly.",
      "Run AI ATS alignment to inspect keyword coverage, review suggested bullet rewrites, and choose role-specific talking points and projects.",
      "Accept, edit, or skip any recommendation before queuing the tailored draft for Preview.",
    ],
    icon: Sliders,
  },
  {
    step: "03",
    tab: "Preview",
    route: "/preview",
    title: "Review, fine-tune, and export",
    description:
      "Inspect the finished one-page resume side-by-side with its isolated editor before anything is exported or sent.",
    highlights: [
      "Open each queued role in its own copy so fine edits never modify your master resume.",
      "Tweak bullet phrasing, update skills or section order, and download the compiled PDF or LaTeX (.tex) source.",
      "Swap in a Quick-Use preloaded resume when you want to send an existing file for a specific role.",
    ],
    icon: Eye,
  },
  {
    step: "04",
    tab: "Agents",
    route: "/agents",
    title: "Track submissions or hand off to an agent",
    description:
      "Keep every finalized resume paired with its application URL in a simple submission queue.",
    highlights: [
      "Push approved resumes from Preview into your active queue with one click.",
      "Download the exact tailored PDF per role and flip Sent to Company once submitted.",
      "Archive completed roles to keep your active list clean, manually or with a browser agent.",
    ],
    icon: Bot,
  },
];

function AtsAlignmentSnapshot() {
  const matchedKeywords = ["TypeScript", "PostgreSQL", "REST APIs"];
  const alignedKeywords = ["Distributed Systems", "Idempotent Webhooks", "CI/CD"];

  return (
    <figure className="bg-white rounded-xl border border-[#ebebeb] shadow-subtle overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[#ebebeb] bg-[#fafafa] flex items-center justify-between gap-3 flex-wrap">
        <span className="font-mono text-[10px] uppercase tracking-wider text-neutral-500 font-semibold">
          Example · AI ATS Alignment Snapshot
        </span>
        <span className="font-mono text-[10px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
          +42% ATS match
        </span>
      </div>

      <div className="p-5 sm:p-6 space-y-5">
        {/* Progress Comparison & Keyword Chips */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-center">
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[11px] text-neutral-500">
                <span>Master Resume</span>
                <span>46%</span>
              </div>
              <div className="h-2 w-full bg-neutral-100 rounded-full overflow-hidden border border-[#ebebeb]">
                <div className="h-full bg-neutral-400 rounded-full" style={{ width: "46%" }} />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[11px] text-neutral-900 font-medium">
                <span>AI-Aligned Draft</span>
                <span className="text-emerald-700">88%</span>
              </div>
              <div className="h-2 w-full bg-neutral-100 rounded-full overflow-hidden border border-[#ebebeb]">
                <div className="h-full bg-emerald-500 rounded-full" style={{ width: "88%" }} />
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="space-y-1.5">
              <span className="block font-mono text-[10px] uppercase tracking-wider text-neutral-400">
                Already Matched
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {matchedKeywords.map((term) => (
                  <span
                    key={term}
                    className="font-mono text-[11px] text-neutral-600 bg-neutral-100 border border-[#ebebeb] px-2.5 py-0.5 rounded-full"
                  >
                    {term}
                  </span>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block font-mono text-[10px] uppercase tracking-wider text-neutral-400">
                Newly Aligned From JD
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {alignedKeywords.map((term) => (
                  <span
                    key={term}
                    className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full"
                  >
                    <Check className="w-3 h-3 shrink-0" />
                    <span>{term}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Before / After Bullet Comparison */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div className="rounded-lg border border-[#ebebeb] bg-[#fafafa] p-4 space-y-2">
            <span className="font-mono text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">
              Before · Master Bullet
            </span>
            <p className="text-xs sm:text-[13px] text-neutral-600 leading-relaxed">
              &ldquo;Built backend billing webhooks in Postgres that cut duplicate invoice retries
              by 64% across 18M calls.&rdquo;
            </p>
          </div>

          <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/40 p-4 space-y-2 flex flex-col justify-between">
            <div className="space-y-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-emerald-700 font-semibold">
                After · AI ATS-Aligned
              </span>
              <p className="text-xs sm:text-[13px] text-neutral-900 leading-relaxed">
                &ldquo;Built idempotent PostgreSQL billing webhooks for distributed systems, cutting
                duplicate invoice retries by 64% across 18M calls.&rdquo;
              </p>
            </div>
            <span className="font-mono text-[10px] text-emerald-700 pt-1">
              Metrics preserved · Fits on 1 line
            </span>
          </div>
        </div>
      </div>
    </figure>
  );
}

function AgentQueuePreview() {
  return (
    <div className="bg-white rounded-xl border border-[#ebebeb] shadow-subtle overflow-hidden">
      <div className="px-5 py-3 border-b border-[#ebebeb] bg-[#fafafa] flex items-center justify-between gap-3 flex-wrap">
        <span className="font-mono text-[10px] uppercase tracking-wider text-neutral-500 font-semibold">
          Active Queue Row · /agents
        </span>
        <span className="font-mono text-[10px] text-neutral-400">
          Locked PDF + External Link + Status
        </span>
      </div>

      <div className="p-4 sm:p-5">
        <div className="bg-[#fafafa] rounded-xl border border-[#ebebeb] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-sm font-semibold text-neutral-900">
                Stripe — Backend Infrastructure Engineer
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] px-2.5 py-0.5 rounded-full border bg-white text-neutral-600 border-[#ebebeb]">
                <span className="w-1.5 h-1.5 rounded-full bg-neutral-400" />
                <span>Not Sent</span>
              </span>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-neutral-900 bg-white border border-neutral-300 px-2.5 py-1 rounded-md shadow-2xs">
                <Download className="w-3 h-3 text-neutral-600" />
                <span>Candidate_Stripe_Backend_Infra.pdf</span>
              </span>

              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-neutral-500">
                <ExternalLink className="w-3 h-3 shrink-0" />
                <span>stripe.com/jobs/...</span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <span className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-full border bg-white text-neutral-700 border-neutral-300">
              <span className="relative inline-flex h-3.5 w-6 items-center rounded-full bg-neutral-300">
                <span className="inline-block h-2.5 w-2.5 transform rounded-full bg-white translate-x-0.5" />
              </span>
              <span>Sent to Company</span>
            </span>

            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full border bg-white text-neutral-400 border-[#ebebeb]">
              <span>Archive</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function AgentPromptBlock() {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(AGENT_EXECUTION_PROMPT);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-[#ebebeb] shadow-subtle overflow-hidden">
      <div className="px-4 py-3 border-b border-[#ebebeb] bg-[#fafafa] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Bot className="w-3.5 h-3.5 text-neutral-700" />
          <span className="font-mono text-[10px] uppercase tracking-wider text-neutral-600 font-semibold">
            Optional Browser-Agent Runbook
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium text-neutral-700 hover:text-neutral-900 bg-white hover:bg-neutral-50 border border-[#ebebeb] rounded-full shadow-2xs active:scale-95 transition-all duration-150 cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-600" />
              <span className="text-emerald-700">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3 text-neutral-500" />
              <span>Copy Prompt</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-4 sm:p-5 font-mono text-[11px] sm:text-xs text-neutral-700 leading-relaxed whitespace-pre-wrap overflow-x-auto bg-white">
        {AGENT_EXECUTION_PROMPT}
      </pre>
    </div>
  );
}

export default function Home() {
  const { user } = useAuth();

  return (
    <article className="flex-1 w-full max-w-3xl mx-auto py-10 sm:py-16 space-y-14 pb-24 sm:pb-16 animate-fadeIn">
      {/* Hero Header */}
      <header className="space-y-6 border-b border-[#ebebeb] pb-10">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <span className="font-mono text-[10px] uppercase tracking-wider text-neutral-500 font-semibold">
            AI Resume ATS Alignment
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] px-2.5 py-0.5 rounded-full bg-white text-neutral-700 border border-[#ebebeb] shadow-2xs">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <span>Single-Page PDF &amp; LaTeX Ready</span>
          </span>
        </div>

        <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-neutral-900 leading-[1.12]">
          Align your resume for ATS with AI—without breaking your layout.
        </h1>

        <p className="text-sm sm:text-base text-neutral-600 leading-relaxed max-w-2xl">
          <span className="text-neutral-900 font-medium">hireme</span> is a focused workspace that
          helps you tailor your resume for Applicant Tracking Systems (ATS) using AI. Start from
          your master resume, drop in a job description, and get truthful, keyword-aligned bullet
          rewrites, skill suggestions, and project picks—exported as a clean, single-page PDF ready
          to submit.
        </p>

        <div className="flex items-center gap-2.5 flex-wrap pt-1">
          <Link
            href={user ? "/experience" : "/login"}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium rounded-full shadow-subtle hover:shadow-subtle-hover active:scale-95 transition-all duration-150"
          >
            <span>{user ? "Open Workspace" : "Get Started"}</span>
            <ArrowUpRight className="w-3.5 h-3.5 stroke-[2]" />
          </Link>

          <a
            href="#how-to-use"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white hover:bg-neutral-50 text-neutral-700 hover:text-neutral-900 border border-[#ebebeb] text-xs font-medium rounded-full shadow-2xs active:scale-95 transition-all duration-150"
          >
            <span>How It Works</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </a>

          <a
            href="https://github.com/LaxExe/HireMe"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white hover:bg-neutral-50 text-neutral-600 hover:text-neutral-900 border border-[#ebebeb] text-xs font-medium rounded-full shadow-2xs active:scale-95 transition-all duration-150"
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>GitHub</span>
            <ExternalLink className="w-3 h-3 text-neutral-400" />
          </a>
        </div>
      </header>

      {/* Section 01: What It Does */}
      <section className="space-y-6">
        <div className="space-y-1.5">
          <span className="font-mono text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">
            01 · What It Does
          </span>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900">
            Built for faster, more truthful ATS tailoring
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {VALUE_PILLARS.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <div
                key={pillar.title}
                className="bg-white rounded-xl border border-[#ebebeb] shadow-2xs p-4 sm:p-5 space-y-2.5"
              >
                <div className="w-8 h-8 rounded-lg bg-[#fafafa] border border-[#ebebeb] flex items-center justify-center text-neutral-800">
                  <Icon className="w-4 h-4 stroke-[1.75]" />
                </div>
                <h3 className="text-sm font-semibold text-neutral-900 tracking-tight">
                  {pillar.title}
                </h3>
                <p className="text-xs text-neutral-600 leading-relaxed">{pillar.description}</p>
              </div>
            );
          })}
        </div>

        <AtsAlignmentSnapshot />
      </section>

      {/* Section 02: How to Use HireMe */}
      <section id="how-to-use" className="space-y-6 border-t border-[#ebebeb] pt-10 scroll-mt-20">
        <div className="space-y-2">
          <span className="font-mono text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">
            02 · How to Use HireMe
          </span>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900">
            Four steps from master resume to submitted application
          </h2>
          <p className="text-sm text-neutral-600 leading-relaxed">
            The workspace is organized into four tabs in the top bar—
            <span className="text-neutral-900 font-medium">Experience</span>,{" "}
            <span className="text-neutral-900 font-medium">Operations</span>,{" "}
            <span className="text-neutral-900 font-medium">Preview</span>, and{" "}
            <span className="text-neutral-900 font-medium">Agents</span>—that follow your
            application workflow from start to finish.
          </p>
        </div>

        {/* Compact Horizontal Flow Strip */}
        <div className="bg-white rounded-xl border border-[#ebebeb] shadow-2xs p-3 sm:p-3.5 overflow-x-auto">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 min-w-0">
            {WORKFLOW_STEPS.map((s, idx) => (
              <React.Fragment key={s.step}>
                <Link
                  href={user ? s.route : "/login"}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg hover:bg-[#fafafa] transition-colors active:scale-95 shrink-0"
                >
                  <span className="font-mono text-[10px] font-semibold text-neutral-400">
                    {s.step}
                  </span>
                  <span className="text-xs font-semibold text-neutral-900">{s.tab}</span>
                </Link>
                {idx < WORKFLOW_STEPS.length - 1 && (
                  <ArrowRight className="hidden sm:block w-3.5 h-3.5 text-neutral-300 shrink-0" />
                )}
              </React.Fragment>
            ))}
          </div>
        </div>

        {/* Step Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {WORKFLOW_STEPS.map((s) => {
            const Icon = s.icon;
            return (
              <div
                key={s.step}
                className="bg-white rounded-xl border border-[#ebebeb] shadow-subtle p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] font-semibold text-neutral-500 bg-[#fafafa] border border-[#ebebeb] px-1.5 py-0.5 rounded">
                        {s.step}
                      </span>
                      <Icon className="w-3.5 h-3.5 text-neutral-700" />
                      <span className="text-xs font-semibold text-neutral-900">{s.tab}</span>
                    </div>
                    <span className="font-mono text-[10px] text-neutral-500 bg-neutral-100 border border-[#ebebeb] px-2 py-0.5 rounded-full">
                      {s.route}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-neutral-900 tracking-tight">
                      {s.title}
                    </h3>
                    <p className="text-xs text-neutral-600 leading-relaxed">{s.description}</p>
                  </div>

                  <ul className="space-y-2 text-xs text-neutral-600 leading-relaxed pt-1">
                    {s.highlights.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <span className="w-1 h-1 rounded-full bg-neutral-400 mt-1.5 shrink-0" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  href={user ? s.route : "/login"}
                  className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-neutral-600 hover:text-neutral-900 pt-2 border-t border-[#ebebeb] transition-colors group"
                >
                  <span>{user ? `Open ${s.tab}` : `Sign in to open ${s.tab}`}</span>
                  <ArrowRight className="w-3 h-3 transition-transform group-hover:translate-x-0.5" />
                </Link>
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 03: Optional Browser-Agent Handoff */}
      <section className="space-y-5 border-t border-[#ebebeb] pt-10">
        <div className="space-y-2">
          <span className="font-mono text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">
            03 · Submission &amp; Agent Handoff
          </span>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900">
            Submit yourself, or hand the queue to a browser agent
          </h2>
          <p className="text-sm text-neutral-600 leading-relaxed">
            Use{" "}
            <code className="font-mono text-xs bg-neutral-100 px-1.5 py-0.5 rounded border border-[#ebebeb]">
              /agents
            </code>{" "}
            purely as a clean submission tracker, or point a browser agent (such as Antigravity
            Browser, Computer Use, or Playwright) at it to download each locked PDF, open the job
            link, fill the application, and mark it sent.
          </p>
        </div>

        <AgentQueuePreview />

        <AgentPromptBlock />
      </section>

      {/* Closing CTA */}
      <section className="border-t border-[#ebebeb] pt-10">
        <div className="bg-white rounded-xl border border-[#ebebeb] shadow-subtle p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-neutral-900">
              Ready to align your resume for your next role?
            </h3>
            <p className="text-xs text-neutral-500 leading-relaxed">
              Import your resume in Experience, run AI ATS alignment in Operations, and export a
              one-page PDF in Preview.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <Link
              href={user ? "/experience" : "/login"}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium rounded-full shadow-2xs active:scale-95 transition-all duration-150"
            >
              <span>{user ? "Go to Experience" : "Sign in to Start"}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
            <Link
              href={user ? "/operations" : "/login"}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-neutral-50 text-neutral-700 border border-[#ebebeb] text-xs font-medium rounded-full shadow-2xs active:scale-95 transition-all duration-150"
            >
              <span>Open Operations</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </section>
    </article>
  );
}
