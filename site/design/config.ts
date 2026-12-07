// What httpeers.com's chrome shows around every page: the badge, the top bar's links, the footer's
// columns and the home page's hero words, as the Astro site it replaced had them. Pages never
// import this.
import member from "../../packages/httpeers-member/package.json" with { type: "json" };

export const repo = "https://github.com/statewalker/httpeers";

export const badge = `member v${member.version} · on npm`;

export const header = [
  { label: "Docs", link: "/docs/" },
  { label: "Architecture", link: "/docs/architecture/" },
  { label: "Security model", link: "/docs/security/" },
  { label: "Access control", link: "/docs/access/" },
  { label: "Examples", link: "/examples/" },
  { label: "Packages", link: "/docs/packages/httpeers-core/" },
];

export const footer: { title: string; text?: string; links?: { label: string; link: string }[] }[] =
  [
    {
      title: "Learn",
      links: [
        { label: "Getting started", link: "/docs/" },
        { label: "Architecture", link: "/docs/architecture/" },
        { label: "Security model", link: "/docs/security/" },
        { label: "Access control", link: "/docs/access/" },
        { label: "Examples", link: "/examples/" },
        { label: "Use cases", link: "/#use-cases" },
      ],
    },
    {
      title: "Project",
      links: [
        { label: "GitHub", link: repo },
        { label: "Deployment", link: "/docs/deploy/" },
        { label: "cellb.dev", link: "https://cellb.dev" },
      ],
    },
    { title: "Licence", text: "MIT" },
  ];

/** The home page's hero: the pill above the headline and its second, gradient line. */
export const hero = {
  eyebrow: "peer-to-peer · HTTP · libp2p",
  subtitle: "fetch()",
};
