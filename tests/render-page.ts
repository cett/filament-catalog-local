// Renders a server component tree to HTML, awaiting the async components the tree holds (the ui and chart helpers
// are async server components, which renderToStaticMarkup cannot run). The page cells call the page's default
// export and pass the returned element here.
import type { ReactNode } from "react";
import { prerender } from "react-dom/static";

export async function renderPage(node: ReactNode): Promise<string> {
  const { prelude } = await prerender(node);
  return new Response(prelude).text();
}
