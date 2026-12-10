"use client";

/** This boundary replaces the root layout, so it owns its document and CSS. */
export default function GlobalError({ retry }: { retry?: () => void }) {
  return (
    <html lang="en">
      <head>
        <title>Page unavailable | Ledgerful</title>
        <link rel="stylesheet" href="/error-500.css" />
      </head>
      <body className="global-error-body">
        <main className="global-error-content">
          <p className="global-error-brand">Ledgerful</p>
          <h1>Something went wrong</h1>
          <p>The page could not be displayed. Try again or return to the home page.</p>
          <div className="global-error-actions">
            <form method="get" onSubmit={(event) => {
              if (retry) {
                event.preventDefault();
                retry();
              }
            }}>
              <button type="submit">Try again</button>
            </form>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Leave the failed app through a full document navigation. */}
            <a href="/">Return home</a>
          </div>
        </main>
      </body>
    </html>
  );
}
