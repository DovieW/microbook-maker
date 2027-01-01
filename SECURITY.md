# Security and deployment scope

A self-hosted installation is one private library. Everyone who can reach the server has the same access to originals, metadata, generated PDFs, layouts, feedback and the editing API. The app has no built-in accounts. The supplied Compose files bind to loopback.

For remote access, put **every route** behind an authenticated HTTPS proxy. Block direct access to the backend port. Preserve the public Host and browser Origin. Enforce CSRF protection at a cookie-based proxy. The app also rejects mismatched browser origins on API writes. Non-browser clients can send requests without browser headers, so origin checks alone cannot control access.

Keep source files, API credentials, PDFs, feedback and storage archives out of public issues. Use GitHub private vulnerability reporting if available. Otherwise request a private contact route without publishing exploit details or private data.

The [hosted edition](docs/PUBLIC_HOSTING.md) uses browser-local storage and a separate PDF service. Never expose the self-hosted library as a public upload service.
