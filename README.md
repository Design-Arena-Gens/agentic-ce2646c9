# Document Insight Studio

A Next.js web app that lets you upload PDF documents, extracts their text locally, and answers natural-language questions with relevant excerpts and inline citations.

## Features

- Drag-and-drop uploader with multi-file support and PDF validation.
- Local text extraction powered by `pdfjs-dist`, ensuring uploads never leave the browser.
- Conversational UI that ranks relevant sentences and responds with citation-rich answers.
- Full-screen PDF previewer with canvas rendering, paging controls, and responsive layout.
- Tailwind CSS-driven design with motion enhancements from Framer Motion.

## Tech Stack

- Next.js 14 (App Router) + React 18
- TypeScript
- Tailwind CSS
- Framer Motion
- pdf.js (`pdfjs-dist`)
- lucide-react icon set

## Getting Started

```bash
cd app
npm install
npm run dev
```

Open `http://localhost:3000` to view the app. Drop up to five PDFs at a time and start asking questions.

## Deployment

The project is ready for Vercel deployment. A production build runs with:

```bash
cd app
npm run build
```

The current production deployment lives at `https://agentic-ce2646c9.vercel.app`.
