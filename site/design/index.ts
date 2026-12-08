// httpeers.com's look, taken over from the Astro site it replaced: the kit's base design (shadcn/ui
// tokens, Tailwind, shadcn buttons) with this site's theme (tokens.css: teal with a blue
// secondary), Inter and JetBrains Mono, the three-peer mark and a top bar with the main links,
// dark code blocks, a grid hero with a gradient headline, a footer in columns, and the classes the
// home page's cards and the request-path steps use (theme.css). It reads no content.
import { createRequire } from "node:module";
import type { StarlightPlugin } from "@astrojs/starlight/types";
import { baseDesign } from "@statewalker/site-astro";

const here = (path: string) => new URL(path, import.meta.url).pathname;
// The fonts' stylesheets, from the site's own packages (site/package.json).
const font = createRequire(import.meta.url);

type Setup = NonNullable<StarlightPlugin["hooks"]["config:setup"]>;
type Config = Parameters<Setup>[0]["config"];

export default function httpeers(): StarlightPlugin {
  const base = baseDesign({ tokens: here("./tokens.css") });
  return {
    name: "httpeers-design",
    hooks: {
      async "config:setup"(context) {
        // The base design's settings first, then this design's on top of them, in one update.
        let config: Config = context.config;
        await base.hooks["config:setup"]?.({
          ...context,
          updateConfig(update) {
            config = { ...config, ...update } as Config;
          },
        });
        context.updateConfig({
          customCss: [
            ...(config.customCss ?? []),
            font.resolve("@fontsource-variable/inter"),
            font.resolve("@fontsource-variable/jetbrains-mono"),
            here("./theme.css"),
          ],
          components: {
            ...config.components,
            SiteTitle: here("./components/SiteTitle.astro"),
            Hero: here("./components/Hero.astro"),
            Footer: here("./components/Footer.astro"),
          },
          expressiveCode: {
            themes: ["github-dark-default"],
            styleOverrides: {
              borderRadius: "0.75rem",
              borderColor: "var(--border)",
              codeBackground: "var(--code)",
              codeFontFamily: "'JetBrains Mono Variable', ui-monospace, monospace",
              codeFontSize: "0.8125rem",
              frames: {
                editorBackground: "var(--code)",
                terminalBackground: "var(--code)",
                editorTabBarBackground: "var(--code)",
                // The title bar stays dark in both modes, as the code below it is (and theme.css).
                terminalTitlebarBackground: "oklch(0.2 0.02 200)",
                terminalTitlebarBorderBottomColor: "oklch(0.2 0.02 200)",
                terminalTitlebarForeground: "oklch(0.75 0.02 200)",
                terminalTitlebarDotsForeground: "oklch(0.55 0.02 200)",
                // The active tab's top stripe in the site's teal, not the theme's orange-red.
                editorActiveTabIndicatorTopColor: "var(--primary)",
                frameBoxShadowCssValue: "none",
              },
            },
          },
        });
      },
    },
  };
}
