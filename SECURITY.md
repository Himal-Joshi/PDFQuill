# Security Policy

## Supported Versions

Security fixes are applied to the latest release and the default branch (`main`).

| Version | Supported |
| --- | --- |
| Latest release (`v*`) / `main` | Yes |
| Older releases | No |

## Reporting a Vulnerability

**Please do not open a public GitHub issue for security vulnerabilities.**

Report vulnerabilities privately using either:

1. **GitHub Private Security Advisories:** Go to the repository's **Security** tab and select **Report a vulnerability** (`https://github.com/Himal-Joshi/PDFQuill/security/advisories/new`).
2. **Email:** [YOUR EMAIL]

### What to Include

- Clear description of the vulnerability and where it occurs (file, route, or feature)
- Step-by-step reproduction instructions
- Affected version, commit hash, or deployment (web / Tauri desktop)
- Potential impact
- Proof of concept (code snippet, screenshot, or minimal sample file)

### Response Targets

- **Initial acknowledgment:** within **5 days**
- **Status update / triage assessment:** within **14 days**

## Scope

### In Scope
- The PDFQuill web application (`webapp/client`) and its desktop wrapper (`webapp/client/src-tauri`)
- The PDF to Markdown serverless endpoint (`webapp/client/api/pdf_to_md.py`)
- Authentication integration (`firebase.ts`), tool gating, and daily usage-limit logic
- Handling of user-supplied files, HTML, and passwords in the browser
- Project dependencies shipped in production builds

### Out of Scope
- Vulnerabilities in third-party services (Firebase/Google Auth, Vercel, GitHub, unpkg CDN)
- Social engineering, phishing, or physical attacks
- Automated scanner output without a demonstrated security impact
- Denial-of-service attempts against the live demo deployment

## Security Model

- **Local-first processing:** Core PDF, OCR, and image tools process files directly in the browser using WebAssembly (`qpdf-run`, `tesseract.js`) and JavaScript libraries (`pdf-lib`, `pdfjs-dist`, `jszip`, `html2pdf.js`, `@imgly/background-removal`). Those files are not uploaded to a PDFQuill server.
- **Server-side exception:** **PDF to Markdown** sends the uploaded PDF (max 4.5 MB, base64 JSON) to the `/api/pdf_to_md` serverless function (`webapp/client/api/pdf_to_md.py`), which writes it to a temporary file, extracts text/tables with `pdfplumber`, and deletes the file in a `finally` block.
- **Authentication & usage limits:** Google sign-in is handled by Firebase Auth (`firebase/auth`). Daily usage counters (`2` guest / `10` signed-in) are tracked client-side in browser `localStorage` (`pdfquill_usage_YYYY-MM-DD`) and are convenience limits, not server-enforced security boundaries.

## Safe Harbor

If you conduct good-faith security research in accordance with this policy, avoid accessing or modifying other users' data, and do not disrupt service availability, we will not pursue legal action against you and will work with you to understand and resolve the issue.
