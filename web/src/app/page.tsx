"use client";

import { useRef } from "react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Terminal,
  Rocket,
  CircleHelp,
  Check,
  Search,
  ShieldCheck,
  Cable,
  MonitorSmartphone,
  Gauge,
} from "lucide-react";
import { Github, Linkedin } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import Navbar from "@/components/navbar";
import { motion, useInView, useReducedMotion } from "framer-motion";

const progressiveBlurLayers = [
  {
    mask: "linear-gradient(to bottom, transparent 0%, black 12.5%, black 25%, transparent 37.5%)",
    blur: 0.078125,
  },
  {
    mask: "linear-gradient(to bottom, transparent 12.5%, black 25%, black 37.5%, transparent 50%)",
    blur: 0.15625,
  },
  {
    mask: "linear-gradient(to bottom, transparent 25%, black 37.5%, black 50%, transparent 62.5%)",
    blur: 0.3125,
  },
  {
    mask: "linear-gradient(to bottom, transparent 37.5%, black 50%, black 62.5%, transparent 75%)",
    blur: 0.625,
  },
  {
    mask: "linear-gradient(to bottom, transparent 50%, black 62.5%, black 75%, transparent 87.5%)",
    blur: 1.25,
  },
  {
    mask: "linear-gradient(to bottom, transparent 62.5%, black 75%, black 87.5%, transparent 100%)",
    blur: 2.5,
  },
  {
    mask: "linear-gradient(to bottom, transparent 75%, black 87.5%, black 100%)",
    blur: 5,
  },
  {
    mask: "linear-gradient(to bottom, transparent 87.5%, black 100%)",
    blur: 10,
  },
];

function ProgressiveViewportBlur({ hidden }: { hidden: boolean }) {
  return (
    <div
      className={`pointer-events-none fixed inset-x-0 bottom-0 z-40 h-[180px] select-none transition-opacity duration-500 ${
        hidden ? "opacity-0" : "opacity-100"
      }`}
      aria-hidden="true"
    >
      {progressiveBlurLayers.map((layer) => {
        return (
          <div
            key={layer.blur}
            className="absolute inset-0"
            style={{
              WebkitMaskImage: layer.mask,
              maskImage: layer.mask,
              WebkitBackdropFilter: `blur(${layer.blur}px)`,
              backdropFilter: `blur(${layer.blur}px)`,
            }}
          />
        );
      })}
    </div>
  );
}

function ReferenceChevron({
  className,
  strokeWidth = 2,
}: {
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      className={className}
      role="presentation"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        d="M 0 4 L 4 0 L 8 4"
        fill="transparent"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeDasharray="0"
        strokeLinecap="round"
        strokeLinejoin="round"
        transform="translate(8 10) rotate(90 4 2)"
      />
    </svg>
  );
}

function BillyIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      role="presentation"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <g
        fill="transparent"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        transform="translate(4 4)"
      >
        <path
          d="M 2.396 0 C 1.442 0.001 0.579 0.568 0.199 1.444 C -0.181 2.319 -0.007 3.337 0.643 4.035 C 1.294 4.734 2.296 4.981 3.196 4.664"
          transform="translate(1.6 9.6)"
        />
        <path d="M 1.812 10.884 C 0.839 10.416 0.168 9.489 0.027 8.418 C -0.114 7.348 0.295 6.279 1.113 5.575 M 1.137 5.51 C 0.595 4.7 0.717 3.616 1.425 2.946 C 2.133 2.276 3.221 2.214 4.001 2.8 M 8 2 C 8 1.179 7.499 0.442 6.736 0.14 C 5.974 -0.161 5.104 0.033 4.542 0.631 C 3.981 1.229 3.842 2.11 4.191 2.852 M 4.801 14.4 C 4.801 15.284 5.517 16 6.4 16 C 7.284 16 8 15.284 8 14.4 M 12 9.6 C 12.955 9.601 13.817 10.168 14.198 11.044 C 14.578 11.919 14.404 12.937 13.753 13.635 C 13.103 14.334 12.101 14.581 11.2 14.264" />
        <path
          d="M 6.189 10.884 C 7.161 10.416 7.832 9.489 7.973 8.418 C 8.114 7.348 7.706 6.279 6.888 5.575 M 6.864 5.51 C 7.405 4.7 7.284 3.616 6.576 2.946 C 5.867 2.276 4.779 2.214 4 2.8 M 0 2 C 0 1.179 0.501 0.442 1.264 0.14 C 2.027 -0.161 2.896 0.033 3.458 0.631 C 4.019 1.229 4.159 2.11 3.809 2.852 M 3.2 14.4 C 3.2 15.284 2.484 16 1.6 16 C 0.716 16 0 15.284 0 14.4"
          transform="translate(8 0)"
        />
      </g>
      <g
        fill="transparent"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        transform="translate(10 9.741)"
      >
        <path d="M 4.5 0 L 4.5 1.038" />
        <path d="M 0 0 L 0 1.038" />
      </g>
    </svg>
  );
}

const faqItems = [
  {
    question: "What is mcpX?",
    answer:
      "mcpX is a local browser bridge for the Model Context Protocol. It connects an MCP-compatible AI client to Chrome so the agent can inspect pages and perform browser actions with your permission.",
  },
  {
    question: "Which AI clients work with mcpX?",
    answer:
      "mcpX works with MCP-compatible clients such as Cursor, VS Code, Claude Desktop, Windsurf, and other clients that can launch a local stdio MCP server.",
  },
  {
    question: "Does my browser data leave my computer?",
    answer:
      "The browser bridge runs locally. Your AI client starts the MCP server, and the Chrome extension connects to it through localhost. mcpX does not require a hosted relay for browser commands.",
  },
  {
    question: "How does the Chrome extension connect?",
    answer:
      "Start mcpX from your MCP client, open the extension, and select Connect browser. The extension discovers the local server and pairs automatically with the published Chrome extension.",
  },
  {
    question: "What browser actions can mcpX perform?",
    answer:
      "It can open and manage tabs, navigate pages, click and type, select options, scroll, capture screenshots, inspect page structure, wait for changes, and collect console output.",
  },
  {
    question: "Do I need to copy a pairing token?",
    answer:
      "No. Normal setup uses automatic local pairing. The terminal token command is retained only as a recovery option for unusual development or troubleshooting cases.",
  },
  {
    question: "What happens if the default port is busy?",
    answer:
      "mcpX can select an available local port and writes the active connection information to a local discovery file. The extension reads that information before connecting.",
  },
  {
    question: "Where can I get help?",
    answer:
      "Start with the documentation for installation, client configuration, and troubleshooting. You can also open an issue on GitHub with the server and extension logs.",
  },
];

function SetupServerVisual() {
  return (
    <div className="setup-visual">
      <div className="setup-window setup-window-terminal">
        <div className="setup-window-bar">
          <span />
          <span />
          <span />
        </div>
        <code>
          <span className="text-[#7e91a1]">$</span> npx -y @rpx_/mcpx
        </code>
        <div className="mt-3 flex items-center gap-2 text-[11px] text-[#527087]">
          <span className="size-1.5 rounded-full bg-[#20b26b]" />
          MCP server started
        </div>
      </div>
      <div className="setup-callout setup-callout-command">
        <Terminal className="size-3" />
        <span>Run locally</span>
      </div>
    </div>
  );
}

function ConnectExtensionVisual() {
  return (
    <div className="setup-visual">
      <div className="setup-window setup-window-extension">
        <div className="flex items-center gap-2">
          <Image src="/logo.png" alt="" width={26} height={26} />
          <div>
            <p className="text-[11px] font-semibold text-[#001c2e]">
              Browser mcpX
            </p>
            <p className="text-[8px] text-[#7890a2]">Local AI browser bridge</p>
          </div>
        </div>
        <div className="mt-5 flex flex-col items-center">
          <span className="size-2.5 rounded-full bg-[#20945e] shadow-[0_0_0_5px_rgba(32,148,94,0.1)]" />
          <p className="mt-3 text-[13px] font-semibold text-[#001c2e]">
            Connected
          </p>
          <p className="mt-1 text-[8px] text-[#7890a2]">
            Your browser is ready
          </p>
        </div>
      </div>
      <div className="setup-step-bubble">
        <span className="text-[16px] leading-none">2</span>
        <span className="text-[7px]">clicks</span>
      </div>
    </div>
  );
}

function AutomateVisual() {
  return (
    <div className="setup-visual">
      <div className="setup-window setup-window-agent">
        <div className="flex items-center justify-between border-b border-[#001c2e]/[0.08] pb-2">
          <span className="text-[9px] font-medium text-[#587286]">
            AI agent
          </span>
          <span className="flex items-center gap-1 text-[8px] text-[#20945e]">
            <span className="size-1.5 rounded-full bg-[#20945e]" />
            Browser ready
          </span>
        </div>
        <div className="mt-3 rounded-lg bg-[#eff8ff] px-3 py-2 text-[10px] leading-4 text-[#29485e]">
          Fill the signup form and verify the result.
        </div>
        <div className="mt-3 space-y-2">
          {["Opened page", "Completed form", "Captured result"].map((item) => (
            <div
              key={item}
              className="flex items-center gap-2 text-[9px] text-[#587286]"
            >
              <span className="flex size-3.5 items-center justify-center rounded-full bg-[#dff6e9] text-[#20945e]">
                <Check className="size-2.5" strokeWidth={2.5} />
              </span>
              {item}
            </div>
          ))}
        </div>
      </div>
      <div className="setup-callout setup-callout-result">
        <span className="text-[7px] text-white/75">Workflow</span>
        <span className="text-[12px] font-semibold text-white">Complete</span>
      </div>
    </div>
  );
}

function ProductFeatures() {
  const features = [
    {
      title: "Local by design",
      description:
        "The browser bridge runs on your machine without a hosted command relay.",
      Icon: ShieldCheck,
    },
    {
      title: "MCP-native",
      description:
        "Connect compatible AI clients without building a custom browser API.",
      Icon: Cable,
    },
    {
      title: "Cross-platform",
      description:
        "Use the same npm server and Chrome extension on macOS, Windows, and Linux.",
      Icon: MonitorSmartphone,
    },
    {
      title: "Quick to connect",
      description:
        "Automatic local discovery and pairing keep normal setup short and token-free.",
      Icon: Gauge,
    },
  ];

  return (
    <div className="feature-principles">
      {features.map(({ title, description, Icon }) => (
        <article key={title} className="feature-principle">
          <div className="feature-principle-icon">
            <Icon className="size-[18px]" strokeWidth={1.7} />
          </div>
          <div>
            <h3>{title}</h3>
            <p>{description}</p>
          </div>
        </article>
      ))}
    </div>
  );
}

export default function Home() {
  const shouldReduceMotion = useReducedMotion();
  const footerRef = useRef<HTMLElement>(null);
  const footerIsVisible = useInView(footerRef, { amount: 0.01 });

  const browserTools = [
    { name: "List browser tabs", command: "tabs-list" },
    { name: "Get current tab", command: "tab-current" },
    { name: "Activate a tab", command: "tab-activate" },
    { name: "Navigate a page", command: "tab-navigate" },
    { name: "Open a new tab", command: "open-tab" },
    { name: "Close a tab", command: "close-tab" },
    { name: "Go back", command: "tab-back" },
    { name: "Go forward", command: "tab-forward" },
    { name: "Click an element", command: "tab-click" },
    { name: "Double-click", command: "double-click" },
    { name: "Hover an element", command: "hover" },
    { name: "Type text", command: "type-text" },
    { name: "Select an option", command: "select-option" },
    { name: "Press a key", command: "press-key" },
    { name: "Scroll the page", command: "tab-scroll" },
    { name: "Read page structure", command: "snapshot" },
    { name: "Resolve an element", command: "resolve-element" },
    { name: "Wait for a change", command: "wait" },
    { name: "Capture a screenshot", command: "screenshot" },
    { name: "Start console capture", command: "console-start" },
    { name: "Read console logs", command: "console-logs" },
    { name: "Clear console logs", command: "console-clear" },
    { name: "Stop console capture", command: "console-stop" },
  ];

  return (
    <main className="min-h-screen bg-background">
      {/* Header */}
      <Navbar />
      <ProgressiveViewportBlur hidden={footerIsVisible} />

      {/* Hero Section */}
      <section id="hero">
        <div className="relative mb-20 flex w-full flex-col items-center overflow-hidden px-4 pt-24 sm:px-6 lg:px-8">
          <div className="relative z-10 flex w-full max-w-5xl flex-col items-center">
            <motion.a
              href="https://www.npmjs.com/package/@rpx_/mcpx"
              target="_blank"
              rel="noopener noreferrer"
              initial={shouldReduceMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              aria-label="mcpX version 1.2.1 is available on npm"
              className="mb-[39px] inline-flex items-center gap-0 rounded-full border-[0.5px] border-[#446278]/[0.18] bg-[linear-gradient(135deg,rgba(219,243,255,0.52),rgba(255,255,255,0.33))] py-1 pl-3 pr-1.5 text-[13px] font-medium leading-[1.1] tracking-[-0.03em] text-[#4c6476]/80 shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.72),0_1px_2px_rgba(0,28,46,0.025)] transition-[gap] duration-300 ease-out hover:gap-0.5"
            >
              New mcpX v1.2.1 ⚡ Try now
              <ReferenceChevron
                className="size-4"
                strokeWidth={2}
              />
            </motion.a>
            <motion.h1
              initial={
                shouldReduceMotion
                  ? false
                  : { opacity: 0, y: 20, filter: "blur(10px)" }
              }
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              transition={{
                duration: 0.7,
                delay: 0.08,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="hero-heading max-w-[900px] text-center text-[52px] font-normal capitalize leading-[1.05] tracking-[-0.05em] text-[#001c2e] md:text-[72px] min-[1200px]:text-[90px] min-[1440px]:text-[112px]"
            >
              <span className="block whitespace-nowrap">Automate your</span>
              <span className="block whitespace-nowrap">workflow with AI</span>
            </motion.h1>
            <motion.p
              initial={shouldReduceMotion ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: 0.65,
                delay: 0.18,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="mt-2 max-w-[700px] text-balance text-center text-base font-normal leading-[1.5] tracking-[-0.03em] text-[#4c6476] sm:text-[17px]"
            >
              Connect AI agents to Chrome to navigate pages, fill forms, run
              tests, capture screenshots, and inspect results through one secure
              local MCP connection.
            </motion.p>
          </div>

          <motion.div
            initial={shouldReduceMotion ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: 0.65,
              delay: 0.28,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="relative z-20 mx-auto mt-3 flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row sm:gap-4"
          >
            <motion.a
              href="https://chromewebstore.google.com/detail/fjbloajdmlfghkejmkgboceindianlge?utm_source=item-share-cb"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Add mcpX to Chrome"
              whileTap={{ scale: 0.985 }}
              className="group relative inline-flex w-full items-center justify-center gap-0 overflow-hidden rounded-full bg-[linear-gradient(180deg,#1687ff_0%,#123cff_100%)] py-[10px] pl-6 pr-[18px] text-base font-semibold leading-6 tracking-[-0.04em] text-white shadow-[0_0.72px_2.75px_-1.17px_rgba(0,64,255,0.22),0_2.75px_10.44px_-2.33px_rgba(0,64,255,0.19),0_12px_45.6px_-3.5px_rgba(0,64,255,0.10)] sm:w-auto"
            >
              <span
                className="pointer-events-none absolute -bottom-[18px] -top-[18px] left-[-32px] z-10 w-6 rotate-[20deg] bg-white opacity-0 blur-[10px] transition-[left,opacity] duration-700 ease-out group-hover:left-[calc(100%+32px)] group-hover:opacity-70"
                aria-hidden="true"
              />
              <span className="relative z-20">Add to Chrome</span>
              <ReferenceChevron
                className="relative z-20 size-6"
                strokeWidth={2}
              />
            </motion.a>
            <motion.a
              target="_blank"
              href="https://docs.mcpx.rudrx.cloud/docs/welcome"
              aria-label="Open documentation"
              rel="noopener noreferrer"
              whileTap={{ scale: 0.985 }}
              className="inline-flex w-full items-center justify-center gap-0 rounded-full border-[0.5px] border-[#001c2e]/[0.12] bg-white py-[11px] pl-6 pr-[18px] text-base font-semibold leading-6 tracking-[-0.04em] text-[#001c2e] shadow-[0_0.72px_1.88px_-0.83px_rgba(1,27,46,0.02),0_2.75px_7.14px_-1.67px_rgba(1,27,46,0.02),0_12px_31.2px_-2.5px_rgba(1,27,46,0.02)] sm:w-auto"
            >
              Documentation
              <ReferenceChevron
                className="size-6"
                strokeWidth={2}
              />
            </motion.a>
          </motion.div>

          <motion.div
            initial={
              shouldReduceMotion
                ? false
                : { opacity: 0, y: 42, scale: 0.985 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{
              duration: 0.9,
              delay: 0.34,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="relative mx-auto mt-[100px] flex w-full max-w-[1080px] items-center justify-center pb-16 sm:mt-[200px] sm:pb-24"
          >
            <div
              className="pointer-events-none absolute left-1/2 top-1/2 h-[165%] w-[118vw] -translate-x-1/2 -translate-y-1/2"
              aria-hidden="true"
            >
              <div className="demo-cloud-field absolute -inset-[8%]" />
              <div className="demo-cloud-shimmer absolute -inset-[12%]" />
              {progressiveBlurLayers.map((layer) => (
                <div
                  key={`demo-${layer.blur}`}
                  className="absolute inset-x-0 bottom-0 h-[68%]"
                  style={{
                    WebkitMaskImage: layer.mask,
                    maskImage: layer.mask,
                    WebkitBackdropFilter: `blur(${layer.blur}px)`,
                    backdropFilter: `blur(${layer.blur}px)`,
                  }}
                />
              ))}
            </div>
            <motion.a
              href="#how-it-works"
              initial={false}
              whileHover={{
                background:
                  "linear-gradient(172deg, rgb(255, 255, 255) 0%, rgba(255, 255, 255, 0.46) 100%)",
              }}
              transition={{ type: "spring", duration: 0.3, bounce: 0 }}
              className="absolute left-0 top-0 z-20 inline-flex h-[26px] -translate-y-[calc(100%+12px)] items-center gap-0.5 rounded-full border-[0.5px] border-white/[0.83] bg-[linear-gradient(172deg,rgb(255,255,255)_0%,rgba(255,255,255,0.33)_100%)] py-[3px] pl-1.5 pr-1 text-[13px] font-medium leading-[1.5] tracking-[-0.02em] text-[#001c2e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1687ff]/50 focus-visible:ring-offset-2"
            >
              <span className="flex size-5 shrink-0 items-center justify-center rounded-xl">
                <BillyIcon className="size-4 text-[#297dfb]" />
              </span>
              <span>How to get started</span>
              <ReferenceChevron
                className="size-5 shrink-0 text-[#001c2e]"
                strokeWidth={1.5}
              />
            </motion.a>
            <div
              className="relative aspect-[1.67813] w-full overflow-hidden rounded-[13px] border-[0.5px] border-white/20 bg-white/20 p-[3px] shadow-[0_0.56px_1.67px_-0.5px_rgba(1,27,46,0.05),0_1.69px_5.07px_-1px_rgba(1,27,46,0.05),0_4.47px_13.4px_-1.5px_rgba(1,27,46,0.06),0_14px_42px_-2px_rgba(1,27,46,0.07)] backdrop-blur-[10px]"
              id="demo-video"
            >
              <video
                src="/demo-2.mp4"
                autoPlay
                loop
                playsInline
                muted
                aria-label="mcpX browser automation demo"
                className="h-full w-full rounded-[10px] border-[0.5px] border-[#001c2e]/[0.08] object-cover"
              />
            </div>
          </motion.div>
          <section
            id="how-it-works"
            className="relative mt-12 w-full px-4 pb-20 pt-20 sm:mt-16 sm:px-6 sm:pb-28 sm:pt-24"
          >
            <div className="mx-auto max-w-[1230px]">
              <div className="mx-auto flex max-w-[720px] flex-col items-center text-center">
                <div className="section-eyebrow">
                  <Rocket className="size-3 text-[#1687ff]" strokeWidth={2} />
                  Getting started
                </div>
                <h2 className="section-heading mt-7">
                  Your first workflow is
                  <br />
                  five minutes away.
                </h2>
                <p className="section-description mt-4">
                  A local MCP server, one Chrome extension, and your AI agent.
                  <br className="hidden sm:block" /> No account or complicated
                  onboarding required.
                </p>
              </div>

              <div className="mt-20 grid gap-4 md:grid-cols-3 lg:mt-24">
                {[
                  {
                    title: "Start the local server",
                    description:
                      "Add mcpX to your AI client. It starts locally and exposes the browser tools your agent can use.",
                    Visual: SetupServerVisual,
                  },
                  {
                    title: "Connect your browser",
                    description:
                      "Install the Chrome extension and select Connect browser. Secure pairing happens automatically.",
                    Visual: ConnectExtensionVisual,
                  },
                  {
                    title: "Ask, run, and verify",
                    description:
                      "Use natural language to navigate pages, fill forms, run tests, and inspect the result.",
                    Visual: AutomateVisual,
                  },
                ].map(({ title, description, Visual }) => (
                  <article key={title} className="setup-card">
                    <Visual />
                    <div className="px-7 pb-8 pt-7 text-center sm:px-8">
                      <h3 className="section-card-heading">{title}</h3>
                      <p className="mt-2 text-[15px] leading-[1.45] tracking-[-0.025em] text-[#4c6476]">
                        {description}
                      </p>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        </div>
      </section>

      <section
        id="tools"
        className="tools-section relative overflow-hidden px-4 pb-28 pt-24 sm:px-6 sm:pb-32 sm:pt-28"
      >
        <div className="tools-cloud-field" aria-hidden="true">
          <span className="tools-cloud-wash" />
          <span className="tools-cloud-blob tools-cloud-blob-left" />
          <span className="tools-cloud-blob tools-cloud-blob-center" />
          <span className="tools-cloud-blob tools-cloud-blob-right" />
          <span className="tools-cloud-blob tools-cloud-blob-cyan" />
        </div>
        <div className="relative mx-auto max-w-[1040px]">
          <div className="max-w-[690px]">
            <div className="section-eyebrow">
              <Search className="size-3 text-[#1687ff]" strokeWidth={2} />
              Browser toolset
            </div>
            <h2 className="section-heading mt-7">
              Browser control.
              <br />
              Without the chaos.
            </h2>
            <p className="section-description mt-5 max-w-[520px]">
              Twenty-three focused tools for navigation, interaction, and
              browser-level evidence.
            </p>
          </div>

          <div className="tools-list mt-14">
            {[
              browserTools.slice(0, 8),
              browserTools.slice(8, 15),
              browserTools.slice(15),
            ].map((column, columnIndex) => (
              <div key={columnIndex} className="tools-list-column">
                {column.map(({ name, command }) => (
                  <div
                    key={command}
                    className="tool-capability"
                    title={command}
                  >
                    <span className="tool-check">
                      <Check className="size-3.5" strokeWidth={2.5} />
                    </span>
                    <span>{name}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>

          <a
            href="https://docs.mcpx.rudrx.cloud/docs/welcome"
            target="_blank"
            rel="noopener noreferrer"
            className="group mt-14 inline-flex items-center gap-0 rounded-full bg-[linear-gradient(180deg,#1687ff_0%,#123cff_100%)] py-[9px] pl-5 pr-3.5 text-[14px] font-semibold tracking-[-0.035em] text-white shadow-[0_1px_3px_rgba(0,64,255,0.18),0_10px_32px_rgba(0,64,255,0.13)] transition-transform duration-200 hover:-translate-y-0.5"
          >
            Explore all tools
            <ReferenceChevron className="size-5" strokeWidth={1.8} />
          </a>
        </div>
      </section>

      <section
        id="features"
        className="feature-section relative overflow-hidden px-4 py-24 sm:px-6 sm:py-28"
      >
        <div className="feature-section-grid mx-auto max-w-[1120px]">
          <div className="max-w-[470px]">
            <div className="section-eyebrow">
              <ShieldCheck
                className="size-3 text-[#1687ff]"
                strokeWidth={2}
              />
              Built for real workflows
            </div>
            <h2 className="section-heading mt-7">
              Simple to adopt.
              <br />
              Ready for daily use.
            </h2>
            <p className="section-description mt-5 max-w-[440px]">
              A local browser bridge designed to fit the AI tools and operating
              systems you already use.
            </p>
          </div>

          <ProductFeatures />
        </div>
      </section>

      <section
        id="faq"
        className="relative bg-[linear-gradient(to_bottom,#fbfdff_0%,#fbfdff_76%,#edf7ff_100%)] px-4 pb-24 pt-24 sm:px-6 sm:pb-28 sm:pt-28"
      >
        <div className="mx-auto max-w-[670px]">
          <div className="flex flex-col items-center text-center">
            <div className="section-eyebrow">
              <CircleHelp className="size-3 text-[#1687ff]" strokeWidth={2} />
              FAQs
            </div>
            <h2 className="section-heading mt-7">Totally fair to ask.</h2>
            <p className="section-description mt-4">
              Clear answers about setup, privacy, and browser control.
            </p>
          </div>

          <Accordion
            type="single"
            collapsible
            className="mt-14 overflow-hidden rounded-[16px] border border-[#001c2e]/[0.1] bg-white shadow-[0_1px_2px_rgba(0,28,46,0.025)] sm:mt-16"
          >
            {faqItems.map((item, index) => (
              <AccordionItem
                key={item.question}
                value={`item-${index + 1}`}
                className="border-[#001c2e]/[0.09]"
              >
                <AccordionTrigger className="faq-trigger px-[18px] py-[15px] text-[14px] font-medium leading-6 tracking-[-0.025em] text-[#001c2e] hover:no-underline">
                  {item.question}
                </AccordionTrigger>
                <AccordionContent className="px-[18px] pb-5 pr-16 text-[13px] leading-6 tracking-[-0.02em] text-[#4c6476]">
                  {item.answer}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      <footer
        ref={footerRef}
        className="site-footer relative px-5 pb-8 pt-16 text-[#4c6476] sm:min-h-[446px] sm:px-8 sm:pb-9 sm:pt-20"
      >
        <div className="site-footer-inner mx-auto max-w-[1200px]">
          <div className="grid gap-12 sm:grid-cols-[1fr_1fr_1fr] sm:gap-8">
            <div>
              <Link
                href="#hero"
                aria-label="Back to the top"
                className="inline-flex items-center opacity-90 transition-opacity hover:opacity-100"
              >
                <Image src="/logo.png" alt="mcpX" width={46} height={46} />
              </Link>
            </div>
            <div>
              <h3 className="section-card-heading text-[17px]">Socials</h3>
              <div className="mt-4 flex flex-col items-start gap-3 text-[14px]">
                <a
                  href="https://github.com/Rudra78996"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="footer-link inline-flex items-center gap-2"
                >
                  <Github className="size-4" />
                  GitHub
                </a>
                <a
                  href="https://www.linkedin.com/in/rudrapratapsingh03/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="footer-link inline-flex items-center gap-2"
                >
                  <Linkedin className="size-4" />
                  LinkedIn
                </a>
              </div>
            </div>
            <div>
              <h3 className="section-card-heading text-[17px]">Legal</h3>
              <div className="mt-4 flex flex-col items-start gap-3 text-[14px]">
                <Link href="/privacy" className="footer-link">
                  Privacy
                </Link>
                <a
                  href="https://docs.mcpx.rudrx.cloud/docs/welcome"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="footer-link"
                >
                  Documentation
                </a>
              </div>
            </div>
          </div>

          <div className="mt-20 flex flex-col gap-4 text-[12px] text-[#7890a2] sm:mt-auto sm:flex-row sm:items-center sm:justify-between sm:pt-20">
            <p>© 2026 mcpX. All rights reserved.</p>
            <a
              href="https://rudrx.cloud"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-fit items-center gap-1 rounded-full border border-[#001c2e]/[0.08] bg-white/45 px-2.5 py-1 transition-colors hover:bg-white/70"
            >
              A project by Rudra Pratap Singh
              <ReferenceChevron className="size-3" strokeWidth={1.5} />
            </a>
          </div>
        </div>
      </footer>
    </main>
  );
}
