"use client";

import Link from "next/link";
import Image from "next/image";
import { Github } from "lucide-react";
import { motion } from "framer-motion";

function NpmIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      role="img"
      viewBox="0 0 24 24"
      xmlns="http://www.w3.org/2000/svg"
      fill="currentColor"
      {...props}
    >
      <title>npm</title>
      <path d="M1.763 0C.786 0 0 .786 0 1.763v20.474C0 23.214.786 24 1.763 24h20.474c.977 0 1.763-.786 1.763-1.763V1.763C24 .786 23.214 0 22.237 0zM5.13 5.323l13.837.019-.009 13.836h-3.464l.01-10.382h-3.456L12.04 19.17H5.113z" />
    </svg>
  );
}

export default function Navbar() {
  return (
    <header className="relative z-50 w-full bg-background">
      <div className="mx-auto flex h-24 max-w-[1240px] items-center justify-between px-5 sm:px-8">
        <Link
          href="/"
          aria-label="Go to homepage"
          className="group flex items-center gap-3"
        >
          <Image src="/logo.png" alt="" width={44} height={44} priority />
          <span className="font-sans text-2xl font-semibold leading-none tracking-[-0.04em] text-[#001c2e] transition-opacity group-hover:opacity-75">
            mcp
            <span className="italic">X</span>
          </span>
        </Link>

        <nav className="flex items-center gap-3" aria-label="Primary navigation">
          <Link
            href="https://www.npmjs.com/package/@rpx_/mcpx"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden h-11 items-center gap-2 px-4 text-sm font-semibold tracking-[-0.03em] text-[#001c2e] transition-opacity duration-200 hover:opacity-65 sm:inline-flex"
          >
            <NpmIcon className="size-4" aria-hidden="true" />
            npm
          </Link>
          <Link
            href="https://github.com/Rudra78996/mcpX"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden h-11 items-center gap-2 px-4 text-sm font-semibold tracking-[-0.03em] text-[#001c2e] transition-opacity duration-200 hover:opacity-65 sm:inline-flex"
          >
            <Github className="size-4" aria-hidden="true" />
            GitHub
          </Link>
          <motion.a
            href="https://chromewebstore.google.com/detail/fjbloajdmlfghkejmkgboceindianlge?utm_source=item-share-cb"
            target="_blank"
            rel="noopener noreferrer"
            whileHover={{
              opacity: 0.9,
              transition: { type: "spring", duration: 0.4, bounce: 0.2 },
            }}
            whileTap={{
              scale: 0.96,
              transition: {
                type: "tween",
                duration: 0.3,
                ease: [0.15, 0.45, 0.15, 1.35],
              },
            }}
            className="inline-flex h-8 items-center justify-center rounded-xl border border-white/15 bg-[linear-gradient(336deg,#001c2e_5%,#2100ff_278%)] px-3 text-xs font-semibold tracking-[-0.03em] text-white shadow-[inset_0_-1px_0_rgba(255,255,255,0.25)] backdrop-blur-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1687ff]/60 focus-visible:ring-offset-2"
          >
            Add to Chrome
          </motion.a>
        </nav>
      </div>
    </header>
  );
}
