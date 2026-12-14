import Link from "next/link";

/**
 * The previous and next links of a paged list, with the page's status in between. The caller decides whether there is more
 * than one page: this renders the bar and nothing else.
 */
export function Pagination({
  page,
  pages,
  href,
  labels,
}: {
  page: number;
  pages: number;
  href: (page: number) => string;
  labels: { nav: string; prev: string; next: string; status: string };
}) {
  return (
    <nav className="mt-4 flex items-center justify-between text-sm" aria-label={labels.nav}>
      {page > 1 ? <Link href={href(page - 1)}>{labels.prev}</Link> : <span />}
      <span className="text-muted">{labels.status}</span>
      {page < pages ? <Link href={href(page + 1)}>{labels.next}</Link> : <span />}
    </nav>
  );
}
