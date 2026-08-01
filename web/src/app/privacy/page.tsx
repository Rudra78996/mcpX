import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  EyeOff,
  Github,
  HardDrive,
  ShieldCheck,
} from "lucide-react";

export const metadata: Metadata = {
  title: "Privacy policy | mcpX",
  description:
    "How the mcpX browser extension and local MCP server process browser data.",
};

const sections = [
  ["overview", "Overview"],
  ["data", "Data mcpX processes"],
  ["storage", "Local storage"],
  ["network", "Network communication"],
  ["permissions", "Chrome permissions"],
  ["sharing", "Sharing and third parties"],
  ["control", "Your controls"],
  ["changes", "Policy changes"],
  ["contact", "Contact"],
] as const;

const principles = [
  {
    icon: HardDrive,
    title: "Runs on your device",
    text: "Browser commands travel between your MCP client, the local mcpX server, and the extension.",
  },
  {
    icon: EyeOff,
    title: "No mcpX tracking",
    text: "The extension contains no advertising, analytics, or third-party tracking service.",
  },
  {
    icon: ShieldCheck,
    title: "You choose the client",
    text: "Browser data is returned only through the local MCP connection you configure.",
  },
] as const;

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-[#f8fbfd] text-[#001c2e]">
      <header className="sticky top-0 z-50 border-b border-[#001c2e]/[0.08] bg-[#f8fbfd]/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1240px] items-center justify-between px-5 sm:px-8">
          <Link
            href="/"
            className="group inline-flex items-center gap-2 text-sm font-medium text-[#4c6476] transition-colors hover:text-[#001c2e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1687ff]/40"
          >
            <ArrowLeft className="size-4 transition-transform group-hover:-translate-x-0.5" />
            Back to mcpX
          </Link>
          <Link href="/" className="flex items-center gap-2.5" aria-label="mcpX home">
            <Image src="/logo.png" alt="" width={30} height={30} />
            <span className="text-[15px] font-semibold tracking-[-0.035em]">
              Browser mcpX
            </span>
          </Link>
        </div>
      </header>

      <main id="main-content">
        <section className="border-b border-[#001c2e]/[0.08] bg-white">
          <div className="mx-auto max-w-[1240px] px-5 pb-16 pt-16 sm:px-8 sm:pb-20 sm:pt-24">
            <p className="mb-5 font-mono text-xs font-medium uppercase tracking-[0.14em] text-[#1687ff]">
              Legal · Privacy
            </p>
            <h1 className="max-w-3xl text-balance text-[46px] font-semibold leading-[0.98] tracking-[-0.055em] sm:text-[72px]">
              Your browser data stays in your workflow.
            </h1>
            <p className="mt-7 max-w-2xl text-pretty text-[17px] leading-8 text-[#4c6476] sm:text-lg">
              mcpX is a local bridge between an MCP-compatible AI client and
              Chrome. This policy explains what the extension can access, what
              it stores, and where data goes when you run a browser tool.
            </p>
            <p className="mt-7 text-sm font-medium text-[#7890a2]">
              Effective July 28, 2026 · Last reviewed August 1, 2026
            </p>
          </div>
        </section>

        <section className="mx-auto grid max-w-[1240px] gap-12 px-5 py-14 sm:px-8 lg:grid-cols-[220px_minmax(0,720px)] lg:gap-20 lg:py-20">
          <aside className="hidden lg:block">
            <nav aria-label="Privacy policy sections" className="sticky top-24">
              <p className="mb-4 text-xs font-semibold uppercase tracking-[0.12em] text-[#7890a2]">
                On this page
              </p>
              <ul className="flex flex-col gap-1 border-l border-[#001c2e]/10">
                {sections.map(([id, label]) => (
                  <li key={id}>
                    <a
                      href={`#${id}`}
                      className="block border-l border-transparent py-1.5 pl-4 text-sm text-[#60798b] transition-colors hover:border-[#1687ff] hover:text-[#001c2e]"
                    >
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>

          <article className="privacy-article min-w-0">
            <section id="overview" className="scroll-mt-24">
              <p className="privacy-kicker">The short version</p>
              <h2>Local by design</h2>
              <p>
                mcpX does not operate a cloud service that receives your page
                contents or browser commands. The extension connects to an mcpX
                server bound to your computer&apos;s loopback interface. The AI
                client you choose may process the results under its own privacy
                terms, so connect only clients you trust.
              </p>
              <div className="mt-9 grid gap-px overflow-hidden rounded-2xl border border-[#001c2e]/[0.09] bg-[#001c2e]/[0.09] md:grid-cols-3">
                {principles.map(({ icon: Icon, title, text }) => (
                  <div key={title} className="bg-white p-5">
                    <Icon className="size-5 text-[#1687ff]" strokeWidth={1.8} />
                    <h3 className="mt-8 text-[15px] font-semibold tracking-[-0.025em]">
                      {title}
                    </h3>
                    <p className="mt-2 text-sm leading-6 text-[#60798b]">{text}</p>
                  </div>
                ))}
              </div>
            </section>

            <section id="data" className="scroll-mt-24">
              <p className="privacy-kicker">01 · Data</p>
              <h2>Data mcpX processes</h2>
              <p>
                When you or your connected MCP client requests a browser action,
                mcpX may process the information required to complete it:
              </p>
              <ul>
                <li>Tab URLs, titles, identifiers, and navigation state</li>
                <li>Semantic page text, element metadata, and element locations</li>
                <li>Text you ask the client to enter and the resulting interaction state</li>
                <li>Viewport or full-page screenshots you explicitly request</li>
                <li>
                  Console messages, runtime exceptions, and stack information
                  captured after you start console monitoring
                </li>
              </ul>
              <div className="privacy-note">
                Page output can contain personal or sensitive information already
                visible in the tab. mcpX cannot determine whether that information
                is sensitive; review the task and the connected client before use.
              </div>
            </section>

            <section id="storage" className="scroll-mt-24">
              <p className="privacy-kicker">02 · Storage</p>
              <h2>What is stored locally</h2>
              <p>The extension stores only the state needed to connect and recover:</p>
              <ul>
                <li>Local server connection configuration</li>
                <li>A pairing credential for the trusted local connection</li>
                <li>Your connect or disconnect preference</li>
                <li>
                  Bounded active console-monitor state in Chrome session storage
                </li>
              </ul>
              <p>
                mcpX does not build a browsing-history database. Chrome can still
                retain its normal browser history independently of mcpX.
              </p>
            </section>

            <section id="network" className="scroll-mt-24">
              <p className="privacy-kicker">03 · Network</p>
              <h2>How information moves</h2>
              <div className="privacy-flow" aria-label="mcpX local data flow">
                <span>MCP client</span>
                <span aria-hidden="true">→</span>
                <span>Local mcpX server</span>
                <span aria-hidden="true">→</span>
                <span>Chrome extension</span>
              </div>
              <p>
                The extension connects to the server on <code>127.0.0.1</code>.
                Local WebSocket traffic uses authenticated <code>ws://</code> and
                is not TLS-encrypted because it remains on the loopback interface.
                Do not expose the mcpX port through a public interface, tunnel,
                proxy, or container port mapping.
              </p>
              <p>
                The website and documentation do not provide user accounts or
                forms, and the project does not add an analytics or advertising
                SDK. Your website host or browser may process ordinary request data
                under its own terms.
              </p>
            </section>

            <section id="permissions" className="scroll-mt-24">
              <p className="privacy-kicker">04 · Permissions</p>
              <h2>Why the extension asks for access</h2>
              <dl className="privacy-permissions">
                <div>
                  <dt><code>tabs</code> and <code>activeTab</code></dt>
                  <dd>Identify, target, and report the tabs involved in your request.</dd>
                </div>
                <div>
                  <dt><code>scripting</code></dt>
                  <dd>Inject the page agent only when a DOM operation needs it.</dd>
                </div>
                <div>
                  <dt><code>&lt;all_urls&gt;</code></dt>
                  <dd>Run user-requested automation on ordinary web pages.</dd>
                </div>
                <div>
                  <dt><code>debugger</code></dt>
                  <dd>Capture requested screenshots and explicit console monitoring.</dd>
                </div>
                <div>
                  <dt><code>storage</code></dt>
                  <dd>Keep pairing, preferences, and session recovery state locally.</dd>
                </div>
              </dl>
              <p>
                mcpX rejects Chrome-internal pages and other restricted URL schemes.
              </p>
            </section>

            <section id="sharing" className="scroll-mt-24">
              <p className="privacy-kicker">05 · Sharing</p>
              <h2>Sharing and third parties</h2>
              <p>
                mcpX does not sell browser data or share it with advertisers.
                Results are delivered through the local MCP connection to the
                client you configured. Any onward processing, storage, or model
                use is controlled by that client and its provider—not by mcpX.
              </p>
            </section>

            <section id="control" className="scroll-mt-24">
              <p className="privacy-kicker">06 · Control</p>
              <h2>Your controls</h2>
              <ul>
                <li>Disconnect the browser from the extension popup.</li>
                <li>Use <strong>Forget pairing</strong> to remove the saved credential.</li>
                <li>Stop the local server to end browser-control communication.</li>
                <li>Revoke extension permissions or uninstall mcpX in Chrome.</li>
              </ul>
              <p>
                Uninstalling removes the extension&apos;s Chrome-managed local and
                session storage. It does not erase information already shared with
                your chosen MCP client.
              </p>
            </section>

            <section id="changes" className="scroll-mt-24">
              <p className="privacy-kicker">07 · Changes</p>
              <h2>Policy changes</h2>
              <p>
                We will publish material changes in this policy and the extension
                documentation. The review date at the top of the page shows when
                this text was last checked against the product&apos;s behavior.
              </p>
            </section>

            <section id="contact" className="scroll-mt-24">
              <p className="privacy-kicker">08 · Contact</p>
              <h2>Questions or concerns</h2>
              <p>
                The fastest way to report a privacy concern is through the public
                repository. Please do not include pairing credentials, screenshots,
                page contents, or other sensitive data in an issue.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <a
                  href="https://github.com/Rudra78996/mcpX/issues"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="privacy-button privacy-button-primary"
                >
                  <Github className="size-4" />
                  Open an issue
                  <ArrowUpRight className="size-4" />
                </a>
                <a
                  href="https://docs.mcpx.rudrx.cloud/docs/security-privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="privacy-button"
                >
                  Security documentation
                  <ArrowUpRight className="size-4" />
                </a>
              </div>
            </section>
          </article>
        </section>
      </main>

      <footer className="border-t border-[#001c2e]/[0.08] bg-white">
        <div className="mx-auto flex max-w-[1240px] flex-col gap-4 px-5 py-8 text-sm text-[#60798b] sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>© 2026 mcpX</p>
          <div className="flex items-center gap-5">
            <Link href="/" className="transition-colors hover:text-[#001c2e]">Home</Link>
            <a href="https://docs.mcpx.rudrx.cloud/docs/welcome" className="transition-colors hover:text-[#001c2e]">Docs</a>
            <a href="https://github.com/Rudra78996/mcpX" className="transition-colors hover:text-[#001c2e]">GitHub</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
