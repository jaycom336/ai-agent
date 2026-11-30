"use client";

import { useState, useRef, useEffect, FormEvent, ChangeEvent, useCallback } from "react";

type MessageContent = string | Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }>;

type Message = { role: "user" | "assistant"; content: MessageContent };

const STORAGE_KEY = "thex_chat_history";

function loadHistory(): Message[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function saveHistory(messages: Message[]) {
  if (typeof window === "undefined") return;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(messages)); } catch { /* ignore */ }
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function getTextContent(content: MessageContent): string {
  if (typeof content === "string") return content;
  return content
    .filter((c): c is { type: "text"; text: string } => c.type === "text")
    .map((c) => c.text)
    .join("");
}

function renderMarkdown(content: MessageContent): React.ReactNode {
  // If content is an array (multimodal), extract text and render images
  if (Array.isArray(content)) {
    return (
      <div className="prose prose-invert max-w-none">
        {content.map((part, i) => {
          if (part.type === "text") {
            return <div key={i}>{renderMarkdown(part.text)}</div>;
          }
          if (part.type === "image_url") {
            return (
              <div key={i} className="my-2">
                <img
                  src={part.image_url.url}
                  alt="Uploaded image"
                  className="max-w-full h-auto rounded-lg border border-[var(--border)]"
                  loading="lazy"
                  style={{ maxWidth: '100%', maxHeight: '400px', objectFit: 'contain' }}
                />
              </div>
            );
          }
          return null;
        })}
      </div>
    );
  }

  const lines = content.split('\n');
  const elements: React.ReactNode[] = [];
  let inCodeBlock = false;
  let codeBuffer: string[] = [];
  let codeLang = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.startsWith('```')) {
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeLang = line.slice(3).trim();
        codeBuffer = [];
      } else {
        inCodeBlock = false;
        elements.push(
          <pre key={`code-${i}`}><code className={codeLang ? `language-${codeLang}` : ''}>{codeBuffer.join('\n')}</code></pre>
        );
      }
      continue;
    }

    if (inCodeBlock) {
      codeBuffer.push(line);
      continue;
    }

    if (line.startsWith('### ')) {
      elements.push(<h3 key={i} className="text-lg font-semibold mt-3 mb-1.5">{line.slice(4)}</h3>);
    } else if (line.startsWith('## ')) {
      elements.push(<h2 key={i} className="text-xl font-semibold mt-4 mb-2">{line.slice(3)}</h2>);
    } else if (line.startsWith('# ')) {
      elements.push(<h1 key={i} className="text-2xl font-bold mt-4 mb-2">{line.slice(2)}</h1>);
    }
    else if (line.trim() === '---' || line.trim() === '***') {
      elements.push(<hr key={i} className="my-3 border-[var(--border)]" />);
    }
    else if (line.startsWith('> ')) {
      elements.push(<blockquote key={i} className="border-l-3 border-[var(--accent)] pl-3 my-2 text-[var(--fg-muted)] italic">{line.slice(2)}</blockquote>);
    }
    else if (line.match(/^[\-\*\+]\s/)) {
      elements.push(<li key={i} className="ml-4 mb-1">{parseInline(line.slice(2).trim())}</li>);
    }
    else if (line.match(/^\d+\.\s/)) {
      elements.push(<li key={i} className="ml-4 mb-1 list-decimal">{parseInline(line.replace(/^\d+\.\s/, ''))}</li>);
    }
    else if (line.trim() !== '') {
      elements.push(<p key={i} className="my-2">{parseInline(line)}</p>);
    }
  }

  if (inCodeBlock && codeBuffer.length > 0) {
    elements.push(
      <pre key="code-unclosed"><code className={codeLang ? `language-${codeLang}` : ''}>{codeBuffer.join('\n')}</code></pre>
    );
  }

  return <div className="prose prose-invert max-w-none">{elements}</div>;
}

function parseInline(text: string): React.ReactNode {
  const parts = text.split(/(\*\*.*?\*\*|\*.*?\*|`.*?`|\[.*?\]\(.*?\))/);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && !part.startsWith('**')) {
      return <em key={i}>{part.slice(1, -1)}</em>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return <code key={i} className="px-1.5 py-0.5 rounded text-sm bg-[var(--accent-dim)] font-mono">{part.slice(1, -1)}</code>;
    }
    const linkMatch = part.match(/^\[(.*?)\]\((.*?)\)$/);
    if (linkMatch) {
      return <a key={i} href={linkMatch[2]} target="_blank" rel="noopener noreferrer" className="underline hover:text-[var(--accent-hover)]">{linkMatch[1]}</a>;
    }
    return <span key={i}>{part}</span>;
  });
}

export default function ChatPage() {
  const [messages, setMessages] = useState<Message[]>(() => loadHistory());
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState<boolean>(true);
  const [model, setModel] = useState<string>('auto');
  // Model selector - supports any FreeLLM gateway model
  // 'auto' routes to FreeLLM gateway default model (usually gpt-oss-120b or equivalent)
  // Type any FreeLLM model name available in the gateway catalog
  const [mounted, setMounted] = useState(false);
  const [showEntrance, setShowEntrance] = useState(true);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  
  useEffect(() => {
    setMounted(true);
    const savedDarkMode = localStorage.getItem("thex_dark_mode");
    if (savedDarkMode !== null) {
      setDarkMode(savedDarkMode === "true");
    } else if (typeof window !== "undefined") {
      // Default to dark mode, but respect system preference if no saved preference
      setDarkMode(!window.matchMedia('(prefers-color-scheme: light)').matches);
    }
  }, []);

  useEffect(() => {
    if (!mounted) return;
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    saveHistory(messages);
    localStorage.setItem("thex_dark_mode", String(darkMode));
    if (darkMode) document.documentElement.classList.add("dark");
    else document.documentElement.classList.remove("dark");
  }, [messages, darkMode, mounted]);

  // Entrance animation - hide after 1.2s
  useEffect(() => {
    if (!mounted) return;
    const timer = setTimeout(() => setShowEntrance(false), 1200);
    return () => clearTimeout(timer);
  }, [mounted]);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 200)}px`;
    }
  }, [input]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if ((!input.trim() && !imageFile) || loading) return;

    // Build user message content (text + optional image)
    let userContent: MessageContent = input.trim();
    if (imageFile) {
      const base64 = await fileToBase64(imageFile);
      userContent = [
        { type: "text", text: input.trim() },
        { type: "image_url", image_url: { url: base64 } },
      ];
    }

    const userMessage: Message = { role: "user", content: userContent };

    // Update state with user message
    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setImagePreview(null);
    setImageFile(null);
    setLoading(true);
    setError(null);
  };

  const sendRequest = useCallback(async (messagesToSend: Message[]) => {
    abortRef.current = new AbortController();
    const signal = abortRef.current.signal;

    try {
      // Send full multimodal content (text + images) to API
      const apiMessages = messagesToSend.map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: apiMessages, model: model }),
        signal,
      });

      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.error ?? "Gagal mengirim pesan");
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error("Tidak ada response stream");

      const decoder = new TextDecoder();
      let assistantContent = "";

      // Add empty assistant message - it will be the last message
      setMessages((prev) => [...prev, { role: "assistant", content: "" }]);

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split("\n\n");

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const data = line.slice(6).trim();
            if (data === "[DONE]") continue;
            try {
              const parsed = JSON.parse(data);
              if (parsed.error) throw new Error(parsed.error);
              if (parsed.content) {
                assistantContent += parsed.content;
                setMessages((prev) => {
                  const next = [...prev];
                  // The assistant message is always the last one
                  next[next.length - 1] = { role: "assistant", content: assistantContent };
                  return next;
                });
              }
            } catch {
              // ignore parse errors for incomplete chunks
            }
          }
        }
      }
    } catch (err: any) {
      if (err.name === "AbortError") return;
      setError(err.message ?? "Terjadi kesalahan");
      // Remove the last message (which would be the empty assistant message)
      setMessages((prev) => prev.slice(0, -1));
    } finally {
      setLoading(false);
      abortRef.current = null;
    }
  }, [model]);

  // Trigger API request after state updates
  useEffect(() => {
    if (loading && messages.length > 0 && messages[messages.length - 1].role === "user") {
      sendRequest(messages);
    }
  }, [loading, messages, sendRequest]);

  const handleStop = () => {
    abortRef.current?.abort();
    setLoading(false);
  };

  const handleClearHistory = () => {
    setMessages([]);
    localStorage.removeItem(STORAGE_KEY);
  };

  const handleRetry = () => {
    if (messages.length === 0) return;
    const lastUserIndex = messages.findLastIndex((m) => m.role === "user");
    if (lastUserIndex === -1) return;
    const retryMessages = messages.slice(0, lastUserIndex + 1);
    setMessages(retryMessages);
    setInput(getTextContent(messages[lastUserIndex].content));
  };

  const handleDeleteMessage = (index: number) => {
    setMessages((prev) => prev.filter((_, i) => i !== index));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e as unknown as FormEvent);
    }
  };

  const handleImageSelect = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Hanya file gambar yang diperbolehkan");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("Ukuran file maksimal 10MB");
      return;
    }
    setImageFile(file);
    const preview = URL.createObjectURL(file);
    setImagePreview(preview);
  };

  const handleImageRemove = () => {
    setImagePreview(null);
    setImageFile(null);
  };

  if (!mounted) {
    return (
      <div className="app-shell" style={{ background: '#0d0c0b', minHeight: '100vh' }}>
        <div className="entrance-screen" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh' }}>
          <div className="entrance-logo" style={{ fontSize: '4rem', fontWeight: '700', color: '#d4a843', letterSpacing: '-0.02em' }}>the x</div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      {/* Entrance Animation Overlay */}
      {showEntrance && (
        <div className="entrance-overlay" aria-hidden="true">
          <div className="entrance-content">
            <div className="entrance-logo" onAnimationEnd={() => setShowEntrance(false)}>
          the x
        </div>
            <div className="entrance-subtitle">by Fajar Wijaya</div>
          </div>
        </div>
      )}

      <header className="header">
        <div className="header-inner">
          <div className="brand">
            <span className="brand-text">the x</span>
            <span className="model-badge">GPT-OSS 120B</span>
          </div>
          <div className="header-actions">
            <button
              onClick={() => setDarkMode((prev) => !prev)}
              className="icon-btn"
              aria-label={darkMode ? "Light mode" : "Dark mode"}
              title={darkMode ? "Light mode" : "Dark mode"}
            >
              {darkMode ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="5" />
                  <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </button>
            <button
              onClick={handleClearHistory}
              disabled={messages.length === 0}
              className="icon-btn"
              aria-label="Clear chat history"
              title="Clear chat history"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      <main className="main" role="log" aria-live="polite" aria-label="Chat messages">
        <div className="messages">
          {messages.length === 0 && !showEntrance && (
            <div className="empty-state animate-fade-in">
              <svg className="empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <text x="50%" y="55%" dominant-baseline="middle" text-anchor="middle" font-size="28" font-weight="bold">x</text>
              </svg>
              <h2 className="empty-title">the x</h2>
              <p className="empty-desc">Ketik pesan untuk mulai mengobrol</p>
            </div>
          )}

          {messages.map((msg, idx) => (
            <div key={idx} className={`message ${msg.role}`}>
              <div className="message-avatar" aria-hidden="true">
                {msg.role === "user" ? (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                ) : (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <text x="50%" y="58%" dominant-baseline="middle" text-anchor="middle" font-size="16" font-weight="bold">x</text>
                  </svg>
                )}
              </div>
              <div className="message-bubble">
                <div className="message-content">
                  {renderMarkdown(msg.content)}
                </div>
                <div className="message-actions">
                  {msg.role === "assistant" && (
                    <>
                      <button
                        onClick={() => navigator.clipboard.writeText(getTextContent(msg.content))}
                        className="action-btn"
                        aria-label="Copy message"
                        title="Copy"
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                        </svg>
                      </button>
                      <button
                        onClick={() => handleDeleteMessage(idx)}
                        className="action-btn destructive"
                        aria-label="Delete message"
                        title="Delete"
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <polyline points="3 6 5 6 21 6" />
                          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                        </svg>
                      </button>
                    </>
                  )}
                  {msg.role === "user" && idx === messages.length - 1 && (
                    <button
                      onClick={handleRetry}
                      className="action-btn"
                      aria-label="Retry"
                      title="Retry"
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M23 4v6h-6" />
                        <path d="M1 20v-6h6" />
                        <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                      </svg>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}

          {loading && (
            <div className="typing-indicator animate-fade-in">
              <div className="message-avatar" aria-hidden="true">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <text x="50%" y="58%" dominant-baseline="middle" text-anchor="middle" font-size="16" font-weight="bold">x</text>
                </svg>
              </div>
              <div className="typing-bubble">
                <div className="typing-dot" />
                <div className="typing-dot" />
                <div className="typing-dot" />
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </main>

      {error && (
        <div className="toast" role="alert">
          <span className="text-sm">{error}</span>
          <button
            onClick={() => setError(null)}
            className="toast-close"
            aria-label="Dismiss error"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      )}

      <footer className="footer">
        <div className="footer-inner">
          <form onSubmit={handleSubmit} className="input-wrapper">
            {/* Image Preview */}
            {imagePreview && (
              <div className="image-preview" style={{ position: 'relative', marginBottom: '0.5rem', maxWidth: '200px' }}>
                <img src={imagePreview} alt="Preview" style={{ width: '100%', height: 'auto', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', maxHeight: '200px', objectFit: 'contain' }} />
                <button
                  type="button"
                  onClick={handleImageRemove}
                  className="icon-btn"
                  style={{ position: 'absolute', top: '-8px', right: '-8px', width: '24px', height: '24px', background: 'var(--card)', border: '1px solid var(--border)' }}
                  aria-label="Remove image"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
            )}

            {/* File input for image upload */}
            <input
              type="file"
              accept="image/*"
              onChange={handleImageSelect}
              style={{ display: 'none' }}
              id="image-upload"
              ref={imageInputRef}
            />

            <div className="textarea-container" style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-end' }}>
                <textarea
                  ref={textareaRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={loading ? "Menunggu respons..." : "Ketik pesan... (Shift+Enter untuk baris baru)"}
                  disabled={loading}
                  className="chat-textarea"
                  aria-label="Chat input"
                  style={{ flex: 1, minHeight: '48px' }}
                />
                <label htmlFor="image-upload" className="icon-btn" style={{ flexShrink: 0 }} title="Upload gambar" aria-label="Upload gambar">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M21 19V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2z" />
                    <line x1="17" y1="21" x2="7" y2="21" />
                    <line x1="12" y1="17" x2="12" y2="7" />
                  </svg>
                </label>
              </div>
            </div>
            <div className="flex flex-col gap-2" style={{ alignSelf: 'flex-end' }}>
              <button
                type="submit"
                disabled={(!input.trim() && !imageFile) || loading}
                className="send-btn primary"
                aria-label={loading ? "Sending..." : "Send message"}
              >
                {loading ? (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="animate-spin">
                    <circle cx="12" cy="12" r="10" strokeOpacity="0.25" />
                    <path d="M12 2a10 10 0 0 1 10 10" strokeOpacity="1" />
                  </svg>
                ) : (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <line x1="22" y1="2" x2="11" y2="13" />
                    <polygon points="22 2 15 22 11 13 2 9 22 2" />
                  </svg>
                )}
              </button>
              {loading && (
                <button
                  type="button"
                  onClick={handleStop}
                  className="send-btn secondary"
                  aria-label="Stop generation"
                >
                  Stop
                </button>
              )}
              <div style={{ alignSelf: 'flex-end', marginTop: '0.5rem', fontSize: '0.75rem', color: 'var(--fg-muted)' }}>
                <span>Model: </span>
                <select
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  style={{ marginLeft: '0.5rem', borderRadius: 'var(--radius)', border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--fg)', padding: '0.25rem 0.5rem' }}
                >
                  <option value="auto">auto (gateway default)</option>
                  <option value="gpt-oss-120b">gpt-oss-120b</option>
                </select>
              </div>
            </div>
          </form>
          <p className="footer-hint">
            Tekan <kbd>Enter</kbd> untuk kirim, <kbd>Shift+Enter</kbd> untuk baris baru
          </p>
          <p className="credit">Dibuat oleh Fajar Wijaya</p>
        </div>
      </footer>
    </div>
  );
}