import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiPost } from '../lib/api';
import { useAuth, type Role } from '../lib/auth';

interface DraftAction {
  kind: 'BOOKING' | 'CANCEL_BOOKING' | 'CHALLENGE';
  label: string;
  details: string;
  token: string;
}

interface ChatMessage {
  id: string;
  from: 'user' | 'bot';
  text: string;
  links?: Array<{ label: string; to: string }>;
  actions?: DraftAction[];
  sources?: Array<{ title: string; heading: string | null }>;
  error?: boolean;
}

const QUICK_PROMPTS: Record<Role, string[]> = {
  PLAYER: [
    'Which cricket grounds are available tomorrow?',
    'Who challenged my team?',
    'What is my current ranking?',
    'How do I cancel a booking?',
  ],
  FACULTY: ['What matches are assigned to me?', 'How do I submit a match result?', 'Which matches need a report?'],
  OWNER: ['How many booking requests are pending?', 'How do I block a slot?', 'What is my revenue?'],
  ADMIN: ['Give me the platform overview', 'How many disputes are open?', 'How do I provision faculty?'],
};

const GREETING: Record<Role, string> = {
  PLAYER: 'Hi! I can find courts, check slots, explain rules and prepare challenges.',
  FACULTY: 'Hi! I can show your assigned matches and explain the reporting steps.',
  OWNER: 'Hi! I can check your grounds, booking requests and earnings.',
  ADMIN: 'Hi! I can give platform counts and point you to the right admin screen.',
};

export function Robot() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [confirming, setConfirming] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const role = (user?.role ?? 'PLAYER') as Role;

  useEffect(() => {
    if (open && messages.length === 0) {
      setMessages([{ id: 'greeting', from: 'bot', text: GREETING[role] }]);
    }
  }, [open, messages.length, role]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, busy]);

  if (!user) return null;

  async function send(text: string) {
    if (!text.trim() || busy) return;
    const userMessage: ChatMessage = { id: `u-${Date.now()}`, from: 'user', text: text.trim() };
    setMessages((current) => [...current, userMessage]);
    setInput('');
    setBusy(true);
    try {
      const data = await apiPost<{
        reply: {
          answer: string;
          links: Array<{ label: string; to: string }>;
          actions: DraftAction[];
          sources: Array<{ title: string; heading: string | null }>;
        };
        sessionId: string;
      }>('/ai/chat', { message: text.trim(), sessionId });
      setSessionId(data.sessionId);
      setMessages((current) => [
        ...current,
        {
          id: `b-${Date.now()}`,
          from: 'bot',
          text: data.reply.answer,
          links: data.reply.links,
          actions: data.reply.actions,
          sources: data.reply.sources,
        },
      ]);
    } catch (error) {
      setMessages((current) => [
        ...current,
        {
          id: `e-${Date.now()}`,
          from: 'bot',
          text: error instanceof Error ? error.message : 'I could not reach the server. Try again.',
          error: true,
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  async function confirm(action: DraftAction) {
    setConfirming(action.token);
    try {
      const result = await apiPost<{ ok: boolean; kind: string; link: string }>('/ai/confirm', { token: action.token });
      setMessages((current) => [
        ...current,
        {
          id: `c-${Date.now()}`,
          from: 'bot',
          text: `Done: ${action.label}. You can open the record to see it.`,
          links: [{ label: 'Open the record', to: result.link }],
        },
      ]);
    } catch (error) {
      setMessages((current) => [
        ...current,
        {
          id: `ce-${Date.now()}`,
          from: 'bot',
          text: error instanceof Error ? error.message : 'That action failed.',
          error: true,
        },
      ]);
    } finally {
      setConfirming(null);
    }
  }

  return (
    <>
      {open ? (
        <div className="fixed bottom-24 right-4 z-50 flex h-[70vh] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl sm:right-6">
          <div className="flex items-center justify-between bg-gradient-to-r from-pitch-600 to-pitch-700 px-4 py-3 text-white">
            <div className="flex items-center gap-2">
              <RobotFace small />
              <div>
                <p className="text-sm font-bold">ArenaX assistant</p>
                <p className="text-[11px] text-pitch-100">Signed in as {role.toLowerCase()}</p>
              </div>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close assistant" className="rounded-lg px-2 py-1 text-white/80 hover:bg-white/10">
              ✕
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-3">
            {messages.map((message) => (
              <div key={message.id} className={message.from === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                <div
                  className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm ${
                    message.from === 'user'
                      ? 'bg-pitch-600 text-white'
                      : message.error
                        ? 'border border-rose-200 bg-rose-50 text-rose-800'
                        : 'border border-slate-200 bg-white text-slate-800'
                  }`}
                >
                  {message.text}
                  {message.actions?.length ? (
                    <div className="mt-2 space-y-2">
                      {message.actions.map((action) => (
                        <button
                          key={action.token}
                          type="button"
                          disabled={confirming === action.token}
                          onClick={() => void confirm(action)}
                          className="w-full rounded-xl border border-pitch-300 bg-pitch-50 px-3 py-2 text-left text-xs text-pitch-800 hover:bg-pitch-100 disabled:opacity-60"
                        >
                          <span className="block font-semibold">{action.label}</span>
                          <span className="block text-[11px] text-pitch-700">{action.details}</span>
                          <span className="mt-1 block font-semibold underline">Confirm</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {message.links?.length ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {message.links.slice(0, 4).map((link) => (
                        <Link
                          key={link.to}
                          to={link.to}
                          onClick={() => setOpen(false)}
                          className="rounded-full bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
                        >
                          {link.label}
                        </Link>
                      ))}
                    </div>
                  ) : null}
                  {message.sources?.length ? (
                    <p className="mt-2 text-[10px] text-slate-500">
                      Source: {message.sources.map((source) => source.title).slice(0, 2).join(', ')}
                    </p>
                  ) : null}
                </div>
              </div>
            ))}
            {busy ? (
              <div className="flex justify-start">
                <div className="flex gap-1 rounded-2xl border border-slate-200 bg-white px-3 py-2" aria-label="Assistant is typing">
                  <span className="h-2 w-2 animate-bounce rounded-full bg-pitch-500 [animation-delay:-0.2s]" />
                  <span className="h-2 w-2 animate-bounce rounded-full bg-pitch-500 [animation-delay:-0.1s]" />
                  <span className="h-2 w-2 animate-bounce rounded-full bg-pitch-500" />
                </div>
              </div>
            ) : null}
            <div ref={endRef} />
          </div>

          <div className="border-t border-slate-200 bg-white p-3">
            <div className="mb-2 flex flex-wrap gap-1.5">
              {QUICK_PROMPTS[role].slice(0, 2).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void send(prompt)}
                  className="rounded-full bg-slate-100 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-200"
                >
                  {prompt}
                </button>
              ))}
            </div>
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void send(input);
              }}
            >
              <input
                className="input"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="Ask about grounds, slots, matches..."
                aria-label="Message the assistant"
                maxLength={500}
              />
              <button type="submit" className="btn-primary px-3" disabled={busy || !input.trim()}>
                Send
              </button>
            </form>
          </div>
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="fixed bottom-5 right-4 z-50 flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-pitch-500 to-pitch-700 text-white shadow-xl transition hover:scale-105 focus-visible:ring-4 sm:right-6"
        aria-label={open ? 'Close the ArenaX assistant' : 'Open the ArenaX assistant'}
      >
        <span className="animate-[float_3s_ease-in-out_infinite]">
          <RobotFace />
        </span>
      </button>
      <style>{`@keyframes float {0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}`}</style>
    </>
  );
}

function RobotFace({ small = false }: { small?: boolean }) {
  const size = small ? 28 : 40;
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden>
      <rect x="6" y="10" width="28" height="22" rx="9" fill="white" />
      <circle cx="15" cy="20" r="3" fill="#0f766e" />
      <circle cx="25" cy="20" r="3" fill="#0f766e" />
      <path d="M15 27c2.5 1.6 7.5 1.6 10 0" stroke="#0f766e" strokeWidth="2" strokeLinecap="round" />
      <path d="M20 10V6" stroke="white" strokeWidth="2" strokeLinecap="round" />
      <circle cx="20" cy="5" r="2.2" fill="#f97316" />
    </svg>
  );
}
