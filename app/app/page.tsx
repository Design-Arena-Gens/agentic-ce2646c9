'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  MotionConfig,
  useReducedMotion,
} from 'framer-motion';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  FileText,
  Loader2,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import clsx from 'clsx';
import type { PDFDocumentProxy } from 'pdfjs-dist';

type Role = 'agent' | 'user';

type Message = {
  id: string;
  role: Role;
  content: string;
  timestamp: Date;
};

type UploadedDocument = {
  id: string;
  name: string;
  text: string;
  numPages: number;
  url: string;
};

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'this',
  'that',
  'have',
  'will',
  'about',
  'into',
  'there',
  'your',
  'their',
  'been',
  'which',
]);

const PDF_WORKER =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const createId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);

const formatTime = (date: Date) =>
  new Intl.DateTimeFormat('en', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);

const splitParagraphs = (text: string) =>
  text.split(/\n{2,}/).map((chunk) => chunk.trim()).filter(Boolean);

let pdfjsModulePromise:
  | Promise<typeof import('pdfjs-dist/build/pdf')>
  | null = null;

async function ensurePdfJs() {
  if (!pdfjsModulePromise) {
    pdfjsModulePromise = import('pdfjs-dist/build/pdf').then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = PDF_WORKER;
      return mod;
    });
  }

  return pdfjsModulePromise;
}

export default function Home() {
  const [documents, setDocuments] = useState<UploadedDocument[]>([]);
  const [messages, setMessages] = useState<Message[]>(() => [
    {
      id: createId(),
      role: 'agent',
      content:
        "Welcome! Drop in any PDF research papers, proposals, or reports. I'll extract the text locally and you can ask natural language questions with instant citations.",
      timestamp: new Date(),
    },
  ]);
  const [question, setQuestion] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [selectedDocument, setSelectedDocument] =
    useState<UploadedDocument | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const endOfChatRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pdfInstanceRef = useRef<PDFDocumentProxy | null>(null);
  const pdfSourceRef = useRef<string | null>(null);
  const shouldReduceMotion = useReducedMotion();

  const totalPages = useMemo(
    () => documents.reduce((sum, doc) => sum + doc.numPages, 0),
    [documents],
  );

  const insights = useMemo(() => {
    if (!documents.length) {
      return [
        'Upload up to five PDFs at once',
        'Local extraction keeps your data private',
        'Ask follow-up or multi-step questions',
      ];
    }

    const largest = [...documents].sort(
      (a, b) => b.text.length - a.text.length,
    )[0];
    return [
      `${documents.length} document${
        documents.length > 1 ? 's' : ''
      } indexed (${totalPages} pages)`,
      `Most detailed file: ${largest.name}`,
      'Ask for key findings, timelines, or definitions',
    ];
  }, [documents, totalPages]);

  const handleDocumentsAdded = useCallback(
    async (fileList: FileList | File[] | null) => {
      if (!fileList || fileList.length === 0) {
        return;
      }

      const files = Array.from(fileList).slice(0, 5);
      setUploadError(null);
      setIsUploading(true);

      const processed: UploadedDocument[] = [];

      for (const file of files) {
        if (!file.name.toLowerCase().endsWith('.pdf')) {
          setUploadError('Only PDF files are supported at this time.');
          continue;
        }

        const blobUrl = URL.createObjectURL(file);

        try {
          const { text, numPages } = await extractTextFromPdf(file);

          processed.push({
            id: createId(),
            name: file.name,
            text,
            numPages,
            url: blobUrl,
          });
        } catch (error) {
          console.error('PDF extraction error', error);
          URL.revokeObjectURL(blobUrl);
          setUploadError(
            `We couldn't extract text from ${file.name}. Please try a different PDF.`,
          );
        }
      }

      if (processed.length) {
        setDocuments((prev) => [...prev, ...processed]);
        setMessages((prev) => [
          ...prev,
          {
            id: createId(),
            role: 'agent',
            content: `✅ Successfully indexed ${processed.length} document${
              processed.length > 1 ? 's' : ''
            }. Ask anything like "What are the key conclusions?" or "Who are the stakeholders?"`,
            timestamp: new Date(),
          },
        ]);
      }

      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }

      setIsUploading(false);
    },
    [],
  );

  const handleSubmit = useCallback(async () => {
    const trimmed = question.trim();
    if (!trimmed || isThinking) {
      return;
    }

    const userMessage: Message = {
      id: createId(),
      role: 'user',
      content: trimmed,
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setQuestion('');
    setIsThinking(true);

    await new Promise((resolve) => setTimeout(resolve, 600));

    const agentMessage: Message = {
      id: createId(),
      role: 'agent',
      content: buildAnswer(documents, trimmed),
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, agentMessage]);
    setIsThinking(false);
  }, [documents, isThinking, question]);

  const openDocument = useCallback((doc: UploadedDocument) => {
    setSelectedDocument(doc);
    setCurrentPage(1);
  }, []);

  const closeDocument = useCallback(() => {
    setSelectedDocument(null);
    setCurrentPage(1);
    pdfInstanceRef.current?.destroy();
    pdfInstanceRef.current = null;
    pdfSourceRef.current = null;
  }, []);

  const removeDocument = useCallback((id: string) => {
    setDocuments((prev) => {
      const next = prev.filter((doc) => {
        if (doc.id === id) {
          URL.revokeObjectURL(doc.url);
          pdfInstanceRef.current?.destroy();
          pdfInstanceRef.current = null;
          pdfSourceRef.current = null;
        }
        return doc.id !== id;
      });

      if (selectedDocument?.id === id) {
        closeDocument();
      }

      return next;
    });
  }, [closeDocument, selectedDocument]);

  useEffect(
    () => () => {
      documents.forEach((doc) => URL.revokeObjectURL(doc.url));
    },
    [documents],
  );

  useEffect(() => {
    endOfChatRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isThinking]);

  useEffect(() => {
    const renderPage = async (
      doc: PDFDocumentProxy,
      pageNumber: number,
      canvas: HTMLCanvasElement,
    ) => {
      const page = await doc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1.35 });
      const context = canvas.getContext('2d');
      if (!context) return;

      const outputScale = window.devicePixelRatio || 1;
      canvas.width = viewport.width * outputScale;
      canvas.height = viewport.height * outputScale;
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;

      context.setTransform(outputScale, 0, 0, outputScale, 0, 0);
      await page.render({
        canvasContext: context,
        viewport,
      }).promise;
    };

    const canvas = canvasRef.current;

    if (!selectedDocument || !canvas) {
      return;
    }

    let cancelled = false;

    (async () => {
      if (pdfSourceRef.current !== selectedDocument.url) {
        pdfInstanceRef.current?.destroy();
        const pdfjs = await ensurePdfJs();
        pdfInstanceRef.current = await pdfjs
          .getDocument({
            url: selectedDocument.url,
            useSystemFonts: true,
          })
          .promise;
        pdfSourceRef.current = selectedDocument.url;
      }

      if (!pdfInstanceRef.current || cancelled) return;

      try {
        await renderPage(pdfInstanceRef.current, currentPage, canvas);
      } catch (error) {
        console.error('Failed to render page', error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [currentPage, selectedDocument]);

  const handleDrop = useCallback(
    async (event: React.DragEvent<HTMLLabelElement>) => {
      event.preventDefault();
      event.stopPropagation();
      const items = event.dataTransfer?.files ?? null;
      await handleDocumentsAdded(items);
    },
    [handleDocumentsAdded],
  );

  const handleDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
  }, []);

  const docTokens = useMemo(
    () =>
      documents.map((doc) => {
        const words = doc.text.split(/\s+/).filter(Boolean).length;
        return `${doc.name} · ${doc.numPages} page${
          doc.numPages > 1 ? 's' : ''
        } · ${words.toLocaleString()} words`;
      }),
    [documents],
  );

  return (
    <MotionConfig reducedMotion={shouldReduceMotion ? 'always' : 'never'}>
      <main className="relative min-h-screen pb-24">
        <div className="pointer-events-none absolute inset-0 -z-20 bg-mesh-gradient blur-3xl opacity-80" />
        <div className="absolute inset-0 -z-30 bg-gradient-to-b from-[#050505] via-[#050505] to-[#09090b]" />

        <div className="mx-auto flex w-full max-w-7xl flex-col gap-10 px-6 pt-12 lg:flex-row lg:px-10">
          <section className="w-full max-w-[410px] shrink-0 space-y-8">
            <header className="space-y-4">
              <div className="inline-flex items-center gap-2 rounded-full border border-violet-500/40 bg-violet-500/10 px-4 py-1 text-sm text-violet-200 shadow-glow">
                <Sparkles className="h-4 w-4 text-violet-300" />
                Papers, reports, playbooks — all parsed locally
              </div>
              <h1 className="text-3xl font-semibold leading-tight text-white md:text-4xl">
                Document Insight Studio
              </h1>
              <p className="text-sm leading-relaxed text-zinc-400">
                Upload PDFs, ask anything, and receive citation-rich answers in
                seconds. No cloud processing or external API calls — everything
                stays in your browser.
              </p>
            </header>

            <motion.label
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              whileHover={{ scale: shouldReduceMotion ? 1 : 1.01 }}
              className="group relative flex cursor-pointer flex-col items-center justify-center overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-950/70 p-8 text-center transition-all hover:border-violet-500/60 hover:bg-zinc-900/80"
            >
              <input
                type="file"
                ref={fileInputRef}
                accept="application/pdf"
                multiple
                className="hidden"
                onChange={(event) =>
                  handleDocumentsAdded(event.target.files ?? null)
                }
              />
              <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 transition-all group-hover:border-violet-500/60 group-hover:bg-zinc-900/80">
                {isUploading ? (
                  <Loader2 className="h-10 w-10 animate-spin text-violet-300" />
                ) : (
                  <UploadCloud className="h-10 w-10 text-violet-300 transition-all group-hover:text-violet-200" />
                )}
              </div>
              <div className="space-y-2">
                <p className="text-lg font-medium text-white">
                  Drop PDFs or browse your files
                </p>
                <p className="text-sm text-zinc-500">
                  We&apos;ll index up to five documents per upload cycle. Text
                  never leaves this session.
                </p>
              </div>
              <motion.span
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-6 inline-flex items-center gap-2 rounded-full bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-500 transition group-hover:bg-zinc-800"
              >
                <FilePlus2 className="h-4 w-4" />
                Supported: PDF
              </motion.span>
            </motion.label>

            {uploadError && (
              <div className="rounded-2xl border border-red-500/40 bg-red-500/10 px-5 py-4 text-sm text-red-200">
                {uploadError}
              </div>
            )}

            <div className="space-y-4 rounded-3xl border border-zinc-800 bg-zinc-950/70 p-6">
              <div className="flex items-center gap-3 text-sm font-medium text-zinc-300">
                <Sparkles className="h-4 w-4 text-violet-300" />
                Intelligent prompts
              </div>
              <ul className="space-y-3 text-sm text-zinc-500">
                <li>• “Summarize the main findings from each document.”</li>
                <li>• “Who are the key stakeholders mentioned?”</li>
                <li>• “Extract all dates and create a project timeline.”</li>
              </ul>
            </div>

            <div className="space-y-4 rounded-3xl border border-zinc-800 bg-zinc-950/60 p-6">
              <div className="flex items-center gap-3 text-sm font-medium text-zinc-300">
                <FileText className="h-4 w-4 text-violet-300" />
                Current index
              </div>
              {documents.length === 0 ? (
                <p className="text-sm text-zinc-500">
                  No documents yet. Upload PDFs to build a searchable knowledge
                  base.
                </p>
              ) : (
                <ul className="space-y-3 text-sm text-zinc-500">
                  {docTokens.map((token) => (
                    <li key={token} className="rounded-xl bg-zinc-900/60 px-3 py-2">
                      {token}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-3 rounded-3xl border border-violet-500/20 bg-violet-500/10 p-6 text-sm text-violet-100">
              <div className="flex items-center gap-3 text-sm font-semibold text-violet-200">
                <Sparkles className="h-4 w-4" />
                Quick insights
              </div>
              <ul className="space-y-2 text-violet-100/80">
                {insights.map((insight) => (
                  <li key={insight}>• {insight}</li>
                ))}
              </ul>
            </div>
          </section>

          <section className="flex-1 space-y-6">
            <div className="rounded-4xl relative flex h-[620px] flex-col overflow-hidden rounded-[36px] border border-zinc-800/80 bg-zinc-950/70 backdrop-blur">
              <div className="flex items-center justify-between border-b border-zinc-800/80 px-8 py-6">
                <div>
                  <p className="text-sm font-medium text-zinc-200">
                    Conversation
                  </p>
                  <p className="text-xs text-zinc-500">
                    Ask anything about your uploaded documents
                  </p>
                </div>
                <motion.span
                  key={documents.length}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="inline-flex items-center gap-2 rounded-full border border-violet-500/40 bg-violet-500/10 px-4 py-1.5 text-xs font-medium text-violet-200"
                >
                  <Sparkles className="h-4 w-4" />
                  {documents.length
                    ? `${documents.length} doc${
                        documents.length > 1 ? 's' : ''
                      } indexed`
                    : 'Waiting for documents'}
                </motion.span>
              </div>

              <div className="flex-1 space-y-4 overflow-y-auto px-8 py-6">
                {messages.map((message) => (
                  <motion.div
                    layout
                    key={message.id}
                    className={clsx('flex w-full gap-4', {
                      'justify-end': message.role === 'user',
                    })}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ type: 'spring', stiffness: 120, damping: 16 }}
                  >
                    {message.role === 'agent' && (
                      <div className="mt-2 h-8 w-8 shrink-0 rounded-full bg-gradient-to-br from-violet-500 to-sky-500 text-center text-sm font-semibold leading-8 text-white shadow-glow">
                        AI
                      </div>
                    )}

                    <div
                      className={clsx(
                        'max-w-[70%] rounded-3xl px-5 py-4 text-sm leading-relaxed',
                        message.role === 'user'
                          ? 'bg-violet-500 text-white'
                          : 'bg-zinc-900 text-zinc-200',
                      )}
                    >
                      <div className="space-y-3">
                        {splitParagraphs(message.content).map((paragraph) => (
                          <p key={paragraph} className="whitespace-pre-wrap">
                            {paragraph}
                          </p>
                        ))}
                      </div>
                      <div
                        className={clsx(
                          'mt-3 text-[11px]',
                          message.role === 'user'
                            ? 'text-violet-100/80'
                            : 'text-zinc-500',
                        )}
                      >
                        {formatTime(message.timestamp)}
                      </div>
                    </div>
                  </motion.div>
                ))}

                {isThinking && (
                  <motion.div
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex items-center gap-3 rounded-3xl bg-zinc-900 px-5 py-4 text-sm text-zinc-400"
                  >
                    <Loader2 className="h-4 w-4 animate-spin text-violet-300" />
                    Analyzing your documents...
                  </motion.div>
                )}
                <div ref={endOfChatRef} />
              </div>

              <form
                className="border-t border-zinc-800/80 px-8 py-6"
                onSubmit={(event) => {
                  event.preventDefault();
                  handleSubmit();
                }}
              >
                <div className="relative">
                  <textarea
                    value={question}
                    onChange={(event) => setQuestion(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault();
                        handleSubmit();
                      }
                    }}
                    placeholder="Ask anything about the uploaded documents... (e.g. What are the main conclusions? Who authored the proposal?)"
                    className="h-24 w-full resize-none rounded-3xl border border-zinc-800 bg-zinc-950/80 px-6 py-4 text-sm text-zinc-300 outline-none placeholder:text-zinc-500 focus:border-violet-500/60 focus:ring-0"
                  />
                  <button
                    type="submit"
                    disabled={!question.trim() || isThinking}
                    className="absolute bottom-4 right-4 flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-sky-500 text-white shadow-glow transition disabled:opacity-40"
                  >
                    {isThinking ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <ArrowUpRight className="h-5 w-5" />
                    )}
                  </button>
                </div>
              </form>
            </div>

            {documents.length > 0 && (
              <div className="grid gap-4 lg:grid-cols-3">
                {documents.map((doc) => (
                  <motion.div
                    key={doc.id}
                    whileHover={{ translateY: shouldReduceMotion ? 0 : -4 }}
                    className="rounded-3xl border border-zinc-800 bg-zinc-950/60 p-5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-zinc-100">
                          {doc.name}
                        </p>
                        <p className="text-xs text-zinc-500">
                          {doc.numPages} page{doc.numPages > 1 ? 's' : ''}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => openDocument(doc)}
                          className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-900 text-zinc-300 transition hover:bg-violet-500 hover:text-white"
                        >
                          <Sparkles className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => removeDocument(doc.id)}
                          className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-900 text-zinc-400 transition hover:bg-red-500 hover:text-white"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                    <p className="mt-4 max-h-24 overflow-hidden text-sm leading-relaxed text-zinc-500">
                      {doc.text.slice(0, 300) || 'Text extracted successfully.'}
                    </p>
                  </motion.div>
                ))}
              </div>
            )}
          </section>
        </div>

        <AnimatePresence>
          {selectedDocument && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4"
              onClick={closeDocument}
            >
              <motion.div
                initial={{ scale: 0.96, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.96, opacity: 0 }}
                transition={{ type: 'spring', damping: 20, stiffness: 200 }}
                className="relative flex w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-950"
                onClick={(event) => event.stopPropagation()}
              >
                <header className="flex items-center justify-between border-b border-zinc-800 px-6 py-4">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-zinc-200">
                      {selectedDocument.name}
                    </p>
                    <p className="text-xs text-zinc-500">
                      Page {currentPage} of {selectedDocument.numPages}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center rounded-full border border-zinc-800">
                      <button
                        onClick={() =>
                          setCurrentPage((prev) => Math.max(1, prev - 1))
                        }
                        disabled={currentPage === 1}
                        className="flex h-9 w-9 items-center justify-center text-zinc-400 transition hover:text-white disabled:opacity-40"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <span className="px-3 text-xs text-zinc-500">
                        {currentPage} / {selectedDocument.numPages}
                      </span>
                      <button
                        onClick={() =>
                          setCurrentPage((prev) =>
                            Math.min(selectedDocument.numPages, prev + 1),
                          )
                        }
                        disabled={currentPage === selectedDocument.numPages}
                        className="flex h-9 w-9 items-center justify-center text-zinc-400 transition hover:text-white disabled:opacity-40"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                    <button
                      onClick={closeDocument}
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-900 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </header>

                <div className="flex-1 overflow-hidden bg-zinc-900/70 p-6">
                  <div className="flex h-[620px] items-center justify-center overflow-auto rounded-3xl border border-zinc-800 bg-black">
                    <canvas ref={canvasRef} className="max-w-full" />
                  </div>
                </div>

                <footer className="flex items-center justify-between border-t border-zinc-800 px-6 py-4 text-xs text-zinc-500">
                  <span>
                    Rendered locally with pdf.js • Text extraction performed on
                    upload
                  </span>
                  <button
                    onClick={closeDocument}
                    className="inline-flex items-center gap-1 text-zinc-400 transition hover:text-zinc-200"
                  >
                    Close preview
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                </footer>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </MotionConfig>
  );
}

async function extractTextFromPdf(
  file: File,
): Promise<{ text: string; numPages: number }> {
  const arrayBuffer = await file.arrayBuffer();
  const pdfjs = await ensurePdfJs();
  const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;

  try {
    const chunks: string[] = [];

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item: any) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (pageText) {
        chunks.push(pageText);
      }
    }

    return {
      text: chunks.join('\n\n'),
      numPages: pdf.numPages,
    };
  } finally {
    pdf.cleanup();
    pdf.destroy();
  }
}

function buildAnswer(documents: UploadedDocument[], query: string): string {
  if (!documents.length) {
    return "I don't have any documents to analyze yet. Upload at least one PDF and I'll be ready to help.";
  }

  const cleanQuery = query.toLowerCase();
  const keywords = cleanQuery
    .split(/\W+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word));

  const highlights = rankSentences(documents, cleanQuery, keywords);

  if (!highlights.length) {
    return `I searched every uploaded document but couldn't find direct matches for "${query}".\n\nTry:\n• Asking about people, places, or dates\n• Requesting summaries of individual sections\n• Uploading additional context`;
  }

  const intro = `I've reviewed ${documents.length} document${
    documents.length > 1 ? 's' : ''
  } to answer "${query}":`;

  const bullets = highlights
    .map(
      ({ sentence, document }, index) =>
        `${index + 1}. ${sentence}${
          document ? ` — ${document.name}` : ''
        }`,
    )
    .join('\n\n');

  const outro =
    'Let me know if you want deeper analysis, comparisons, or follow-up calculations.';

  return `${intro}\n\n${bullets}\n\n${outro}`;
}

function rankSentences(
  documents: UploadedDocument[],
  query: string,
  keywords: string[],
) {
  if (!keywords.length) {
    return [];
  }

  const scored: { sentence: string; document: UploadedDocument; score: number }[] =
    [];

  documents.forEach((document) => {
    const sentences = document.text
      .split(/[.!?]+/)
      .map((sentence) => sentence.trim())
      .filter((sentence) => sentence.length > 24);

    sentences.forEach((sentence) => {
      const lower = sentence.toLowerCase();
      let score = 0;

      keywords.forEach((keyword) => {
        if (lower.includes(keyword)) {
          score += 1;
        }
      });

      if (lower.includes(query)) {
        score += 3;
      }

      if (score > 0) {
        scored.push({
          sentence,
          document,
          score: score / keywords.length,
        });
      }
    });
  });

  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, 3);
}
