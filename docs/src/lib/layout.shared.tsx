import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";
import { Chrome, ExternalLink, Package } from "lucide-react";

/**
 * Shared layout configurations
 *
 * you can customise layouts individually from:
 * Home Layout: app/(home)/layout.tsx
 * Docs Layout: app/docs/layout.tsx
 */
export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      url: "/docs/welcome",
    },
    githubUrl: "https://github.com/Rudra78996/mcpX",
    links: [
      {
        text: "Product",
        url: "https://mcpx.rudrx.cloud",
        external: true,
        icon: <ExternalLink />,
      },
      {
        text: "npm",
        url: "https://www.npmjs.com/package/@rpx_/mcpx",
        external: true,
        icon: <Package />,
      },
      {
        type: "button",
        text: "Add to Chrome",
        url: "https://chromewebstore.google.com/detail/fjbloajdmlfghkejmkgboceindianlge",
        external: true,
        icon: <Chrome />,
        secondary: false,
      },
      {
        type: "custom",
        on: "menu",
        children: <div className="docs-sidebar-divider" aria-hidden="true" />,
      },
    ],
  };
}
