import Link from "next/link";
import type { TFn } from "@/i18n/core";
import type { makeFormat } from "@/lib/format";
import { PAGE_SIZES, type Paging } from "@/lib/paging";

/**
 * The page size switch, the range of rows shown, and the previous and next links of a paged list. A list of ten rows or
 * fewer needs none of it, so nothing is rendered. The caller builds each link's address with its own filters kept.
 */
export function Pagination({
  paging,
  href,
  t,
  f,
}: {
  paging: Paging;
  href: (over: { page?: number; size?: number }) => string;
  t: TFn;
  f: ReturnType<typeof makeFormat>;
}) {
  if (paging.total <= PAGE_SIZES[0]) return null;
  const { page, size, pages, from, to, total } = paging;
  return (
    <nav className="mt-4 space-y-2 text-sm" aria-label={t("paging.nav")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-muted">{t("paging.range", { from: f.num(from), to: f.num(to), total: f.num(total) })}</span>
        <span className="flex items-center gap-1">
          <span className="mr-1 text-xs text-muted">{t("paging.size")}</span>
          {PAGE_SIZES.map((s) => (
            <Link
              key={s}
              href={href({ page: 1, size: s })}
              aria-current={s === size ? "true" : undefined}
              className={`rounded-md px-3 py-1 text-xs font-medium transition ${s === size ? "bg-accent text-[#1a0f05]" : "text-muted hover:text-fg"}`}
            >
              {f.num(s)}
            </Link>
          ))}
        </span>
      </div>
      {pages > 1 ? (
        <div className="flex items-center justify-between">
          {page > 1 ? <Link href={href({ page: page - 1 })}>{t("paging.prev")}</Link> : <span />}
          <span className="text-muted">{t("paging.status", { page: f.num(page), pages: f.num(pages) })}</span>
          {page < pages ? <Link href={href({ page: page + 1 })}>{t("paging.next")}</Link> : <span />}
        </div>
      ) : null}
    </nav>
  );
}
