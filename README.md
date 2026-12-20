# Track Report Enterprise — Smart Document Reader

An enterprise document reading and workflow portal built with **Next.js 14**, **React 18**, **TypeScript**, **Tailwind CSS**, **Recharts**, and **Framer Motion**.

---


> **Prototype Disclosure:** The document retrieval layer in `src/lib/ragEngine.ts` currently uses **mock lexical word-overlap similarity** and **simulated random embeddings** (`generateMockEmbedding`) for UI prototyping (no Python backend or live vector DB is bundled yet). The admin authentication layer (`/api/admin/login`), lockout (`423`), fail-closed `503` guard, timing-safe comparison, and audit logs are real server-side implementations.

## Key Features

- **Document Viewer & Citation Drawer**: Contextual document reading experience with structured source citation drawer and typography/speed-reading controls.
- **Interactive Dashboard & Admin Portal**: Interfaces for managing site content, audit logs, version history, and analytics charts powered by Recharts.
- **Multi-Channel OTP Verification**: Integrations for WhatsApp Cloud API (Meta), Twilio, and SMTP Email gateways via Nodemailer.
- **Modern UI/UX**: Dynamic animations with Framer Motion, Lucide React icons, and responsive Tailwind CSS styling.

---

## Project Structure

```text
├── public/                 # Static public assets
├── src/
│   ├── app/                # Next.js 14 App Router routes & layouts
│   ├── components/         # Reusable React UI components
│   │   ├── landing/        # Hero section, feature showcases, customer logos, live demo
│   │   ├── layout/         # Header, footer, and main app layout components
│   │   └── views/          # Specific application views & drawers (e.g., CitationDrawer)
│   ├── context/            # Global React state context providers
│   ├── lib/                # API helpers, utilities, and integrations
│   └── types/              # TypeScript interfaces and type definitions
├── .env.example            # Environment variable template
├── next.config.js          # Next.js configuration
├── package.json            # Dependencies and scripts
├── tailwind.config.js      # Tailwind CSS configuration
└── tsconfig.json           # TypeScript configuration
```

---

## Getting Started

### Prerequisites

- **Node.js**: v18.x or higher
- **npm** or **yarn** / **pnpm**

### Installation

1. Clone or extract the repository into your preferred folder.
2. Install project dependencies:

```bash
npm install
```

### Environment Configuration

Copy `.env.example` to `.env.local` and set up your credential keys:

```bash
cp .env.example .env.local
```

Configure your credentials for:
- `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and `ADMIN_SESSION_SECRET` (min 32 characters; fail-closed in production)
- WhatsApp Cloud API (Meta) / Twilio WhatsApp API
- SMTP Email Gateway (Nodemailer)

### Development

Run the local development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser to view the application.

### Production Build

Build the optimized application for production:

```bash
npm run build
npm start
```

---

## Tech Stack

- **Framework**: [Next.js 14](https://nextjs.org/) (App Router)
- **UI Library**: [React 18](https://react.dev/)
- **Language**: [TypeScript](https://www.typescriptlang.org/)
- **Styling**: [Tailwind CSS](https://tailwindcss.com/)
- **Animations**: [Framer Motion](https://www.framer.com/motion/)
- **Icons**: [Lucide React](https://lucide.dev/)
- **Charts**: [Recharts](https://recharts.org/)
- **Email**: [Nodemailer](https://nodemailer.com/)

---

## License

Licensed under the [MIT License](LICENSE).
