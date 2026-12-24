// Sicherheitsheader für alle Antworten der App-Origin.
// Selbst betriebene Installationen laufen teils nur über http: deshalb kein upgrade-insecure-requests
// und HSTS ohne includeSubDomains/preload (Browser ignorieren HSTS über http ohnehin).
function securityHeaders() {
    // Ein getrennt betriebenes Backend liegt auf einer anderen Origin. NEXT_PUBLIC_* und diese
    // Header werden beide beim Build festgelegt.
    const apiUrl = process.env.NEXT_PUBLIC_BACKEND_BASE_URL || '';
    const connectSrc = ["'self'"];
    if (/^(https?:)?\/\//i.test(apiUrl)) {
        const { protocol, host, origin } = new URL(apiUrl, 'https://placeholder.invalid');
        // Protokollrelative Adressen ("//host") folgen dem Protokoll der Seite.
        connectSrc.push(apiUrl.startsWith(protocol) ? origin : host);
    }

    // Next.js und das Theme-Skript im Layout nutzen Inline-Skripte; React braucht in `next dev` eval.
    const scriptSrc = ["'self'", "'unsafe-inline'"];
    if (process.env.NODE_ENV === 'development') scriptSrc.push("'unsafe-eval'");

    const csp = [
        "default-src 'self'",
        `script-src ${scriptSrc.join(' ')}`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self'",
        `connect-src ${connectSrc.join(' ')}`,
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ].join('; ');

    return [
        { key: 'Content-Security-Policy', value: csp },
        { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    ];
}

/** @type {import('next').NextConfig} */
const nextConfig = {
    poweredByHeader: false,
    async headers() {
        return [{ source: '/:path*', headers: securityHeaders() }];
    },
    // Leitet API-Anfragen an das Backend weiter (funktioniert in Dev & Production)
    async rewrites() {
        // In Production (Docker): Backend läuft auf localhost:8081 im gleichen Container
        // In Dev: Backend läuft separat auf localhost:8081
        const backendUrl = process.env.BACKEND_URL || 'http://localhost:8081/api';
        console.log('Backend URL:', backendUrl);

        return [
            {
                source: '/api/:path*',
                destination: `${backendUrl}/:path*`,
            },
        ]
    },
    // Erzeugt ein eigenständiges Build-Verzeichnis für Docker
    output: 'standalone',
};

export default nextConfig;



