/** Server-rendered static 500; no root layout or client script is required. */
export default function StaticAppError() {
  return (
    <html id="__next_error__" lang="en">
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
            <form method="get">
              <button type="submit">Try again</button>
            </form>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- The fallback must work without client JavaScript. */}
            <a href="/">Return home</a>
          </div>
        </main>
      </body>
    </html>
  );
}
