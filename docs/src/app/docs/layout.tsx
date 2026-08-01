import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { source } from "@/lib/source";
import Image from "next/image";
import type { ReactNode } from "react";
import { baseOptions } from "@/lib/layout.shared";

interface DocumentationLayoutProps {
  children: ReactNode;
}

export default function Layout({ children }: DocumentationLayoutProps) {
  return (
    <DocsLayout
      {...baseOptions()}
      tree={source.pageTree}
      nav={{
        enabled: true,
        title: (
          <span className="group flex items-center gap-3">
            <Image
              src="/logo.png"
              alt="mcpX"
              width={32}
              height={32}
              className="transition-transform duration-200 group-hover:scale-[1.04] dark:invert"
            />
            <span className="flex items-baseline gap-2 font-sans text-[17px] font-semibold leading-none tracking-[-0.04em] text-fd-foreground">
              mcpX
              <span className="font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-fd-muted-foreground">
                Docs
              </span>
            </span>
          </span>
        ),
        url: "/docs/welcome",
      }}
      sidebar={{
        defaultOpenLevel: 1,
        banner: (
          <a
            href="https://www.npmjs.com/package/@rpx_/mcpx"
            target="_blank"
            rel="noreferrer"
            className="docs-version-card"
          >
            <span>Current release</span>
            <strong>mcpX v1.2.1</strong>
          </a>
        ),
      }}
    >
      {children}
    </DocsLayout>
  );
}
