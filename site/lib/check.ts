// The site's own part of `sw-site check` (site.json `check`): findings the site knows and cannot
// fix yet. None today. The kit is not a dependency of this package (CI fetches it), so its context
// type is spelled out here.
interface CheckContext {
  path: string;
  expect(kind: "console" | "page-error" | "a11y" | "phone-width", message: string | RegExp): void;
}

export default function check(_context: CheckContext) {}
