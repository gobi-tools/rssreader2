const RSSFOLIO_CDN = 'https://rssfolio.liviu-coman10.workers.dev';
const GOOGLE_CDN = 'https://fonts.googleapis.com';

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
      <meta name="theme-color" media="(prefers-color-scheme: light)" content="#fbfbfb" />
      <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#2c2933" />
      <meta name="application-name" content="RSS Folio" />
      <meta name="mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-status-bar-style" content="default" />
      <meta name="apple-mobile-web-app-title" content="RSS Folio" />
      {/* iOS launch splash — jpgs on Cloudflare, needs apple-mobile-web-app-capable above.
          iOS only matches exact device-width/height/pixel-ratio equality (no min/max ranges),
          so it's one link per device size. */}
      {/* iPhone SE 1st gen / 5 / 5s */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-640x1136.jpg`} media="(device-width: 320px) and (device-height: 568px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)"></link>
      {/* 6 / 6s / 7 / 8 / SE 2nd and 3rd generation */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-750x1334.jpg`} media="(device-width: 375px) and (device-height: 667px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)"></link>
      {/* 6 Plus / 6s Plus / 7 Plus / 8 Plus */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-1242x2208.jpg`} media="(device-width: 414px) and (device-height: 736px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"></link>
      {/* X / XS / 11 Pro / 12 mini / 13 mini */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-1125x2436.jpg`} media="(device-width: 375px) and (device-height: 812px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"></link>
      {/* XR / 11 */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-828x1792.jpg`} media="(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)"></link>
      {/* XS Max / 11 Pro Max */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-1242x2688.jpg`} media="(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"></link>
      {/* 12 / 12 Pro / 13 / 13 Pro / 14 / 16e */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-1170x2532.jpg`} media="(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"></link>
      {/* 14 Pro / 15 / 15 Pro / 16 */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-1179x2556.jpg`} media="(device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"></link>
      {/* 12 Pro Max / 13 Pro Max / 14 Plus */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-1284x2778.jpg`} media="(device-width: 428px) and (device-height: 926px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"></link>
      {/* 14 Pro Max / 15 Plus / 15 Pro Max / 16 Plus */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-1290x2796.jpg`} media="(device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"></link>
      {/* 16 Pro / 17 / 17 Pro */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-1206x2622.jpg`} media="(device-width: 402px) and (device-height: 874px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"></link>
      {/* 16 Pro Max / 17 Pro Max */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-1320x2868.jpg`} media="(device-width: 440px) and (device-height: 956px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"></link>
      {/* iPhone Air */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-1260x2736.jpg`} media="(device-width: 420px) and (device-height: 912px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"></link>
      {/* iPads */}
      {/* Retina 9.7-inch iPads / older Retina iPad mini */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-1536x2048.jpg`} media="(device-width: 768px) and (device-height: 1024px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)"></link>
      {/* 10.2-inch iPad */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-1620x2160.jpg`} media="(device-width: 810px) and (device-height: 1080px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)"></link>
      {/* 10.5-inch iPad Air / 10.5-inch iPad Pro */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-1668x2224.jpg`} media="(device-width: 834px) and (device-height: 1112px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)"></link>
      {/* 8.3-inch iPad mini */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-1488x2266.jpg`} media="(device-width: 744px) and (device-height: 1133px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)"></link>
      {/* 10.9/11-inch iPad and iPad Air with this resolution */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-1640x2360.jpg`} media="(device-width: 820px) and (device-height: 1180px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)"></link>
      {/* 11-inch iPad Pro, 1st–4th generation */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-1668x2388.jpg`} media="(device-width: 834px) and (device-height: 1194px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)"></link>
      {/* 11-inch iPad Pro, M4 screen size */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-1668x2420.jpg`} media="(device-width: 834px) and (device-height: 1210px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)"></link>
      {/* 12.9-inch iPad Pro / 13-inch iPad Air */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-2048x2732.jpg`} media="(device-width: 1024px) and (device-height: 1366px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)"></link>
      {/* 13-inch iPad Pro, M4 screen size */}
      <link rel="apple-touch-startup-image" href={`${RSSFOLIO_CDN}/splash-2064x2752.jpg`} media="(device-width: 1032px) and (device-height: 1376px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)"></link>
      <link rel="stylesheet" href={`${GOOGLE_CDN}/css2?family=Reddit+Sans:ital,wght@0,200..900;1,200..900&display=swap`}></link>
      <link rel="stylesheet" href={`${GOOGLE_CDN}/css2?family=Sora:wght@100..800&display=swap`}></link>
      <link rel="stylesheet" href="/res/theme.default.min.css"></link>
      <link rel="stylesheet" href="/res/theme.reader.css"></link>
      <link rel="stylesheet" href="/res/custom.css"></link>
    </head>
    <body>
      {children}
    </body>
  </html>
}
