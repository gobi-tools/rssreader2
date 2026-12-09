export default function Document({ children, title }: { children: any; title?: string }) {
  return <html lang="en">
    <head>
      <title>{title ?? 'RSS Folio'}</title>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
      <meta name="color-scheme" content="light dark" />
      {/* Icons + add-to-home-screen / standalone browser chrome. */}
      <link rel="icon" href="/favicon.ico" sizes="any"></link>
      <link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png"></link>
      <link rel="apple-touch-icon" href="/apple-touch-icon.png"></link>
      <link rel="manifest" href="/res/manifest.webmanifest"></link>
      {/* <meta name="theme-color" media="(prefers-color-scheme: light)" content="#7554ff" />
      <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#8364ff" /> */}
      <meta name="application-name" content="RSS Folio" />
      <meta name="mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-status-bar-style" content="default" />
      <meta name="apple-mobile-web-app-title" content="RSS Folio" />
      <link rel="stylesheet" href="/res/theme.default.min.css"></link>
      <link rel="stylesheet" href="/res/theme.reader.css"></link>
      <link rel="stylesheet" href="/res/custom.css"></link>
    </head>
    <body>
      {children}
    </body>
  </html>
}
