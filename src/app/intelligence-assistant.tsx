"use client";

import { planIncludes } from "../domain/administration";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { attachmentLink, type AssistantSource, type Conversation } from "../domain/intelligence";
import { displayDate, Field, messageOf, readResult, RequestError, type ViewProps } from "./workspace-controls";

const starterQuestions = [
  "What needs attention around the house?",
  "What maintenance is due next?",
  "How much have I spent this year?",
  "Which warranties are recorded?",
  "Where can I find equipment manuals?",
];

function Sources({ items, navigateSource }: { items: AssistantSource[]; navigateSource: ViewProps["navigateSource"] }) {
  if (!items.length) return null;
  return (
    <details className="intelligence-sources">
      <summary>Sources · {items.length}</summary>
      <ul className="record-list">
        {items.map((source) => (
          <li key={source.id}>
            {source.document ? <a className="text-button" href={attachmentLink(source.document)}>{source.label}</a>
              : source.section && navigateSource ? <button className="text-button" type="button"
                onClick={() => navigateSource(source.section!, source.id.startsWith("review:") ? source.id.slice(7) : undefined)}>{source.label}</button>
                : <strong>{source.label}</strong>}
            {source.detail && <p className="muted small">{source.detail}</p>}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function AssistantView({ property, workspace, pending, submit, refresh, navigateSource }: ViewProps) {
  const [selectedId, setSelectedId] = useState("");
  const [recent, setRecent] = useState<Conversation>();
  const [question, setQuestion] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const [provider, setProvider] = useState(false);
  const [online, setOnline] = useState(false);
  const [shareExcerpts, setShareExcerpts] = useState(false);
  const [retry, setRetry] = useState<{ question: string; conversationId: string; turnId: string }>();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const streamEnd = useRef<HTMLDivElement>(null);
  const viewer = workspace.access?.role === "viewer";
  const canUseProvider = provider && planIncludes(workspace.access?.plan, "plus");
  const owner = !workspace.access || workspace.access.role === "owner";
  const propertyHistory = workspace.conversations.filter((item) => item.propertyId === property.id);
  const history = (recent && !propertyHistory.some((item) => item.id === recent.id) ? [...propertyHistory, recent] : propertyHistory)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const saved = history.find((item) => item.id === selectedId);
  const conversation = recent?.id === selectedId && (!saved || recent.turns.length > saved.turns.length) ? recent : saved;

  useEffect(() => {
    const abort = new AbortController();
    void fetch("/api/intelligence/assistant", { signal: abort.signal, cache: "no-store" })
      .then(readResult<{ onlineAvailable: boolean }>)
      .then((result) => { if (!abort.signal.aborted) setProvider(result.onlineAvailable); })
      .catch(() => undefined);
    return () => abort.abort();
  }, []);

  useEffect(() => {
    if (conversation?.turns.length) streamEnd.current?.scrollIntoView({ block: "nearest" });
  }, [conversation?.id, conversation?.turns.length]);

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const current = question.trim();
    if (!current || waiting || viewer) return;
    const turnId = retry?.question === current && retry.conversationId === selectedId ? retry.turnId : crypto.randomUUID();
    setRetry({ question: current, conversationId: selectedId, turnId });
    setWaiting(true);
    setError("");
    try {
      const { conversation: updated } = await readResult<{ conversation: Conversation }>(await fetch("/api/intelligence/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId: property.id, conversationId: selectedId || undefined,
          question: current, turnId, online: canUseProvider && online, shareExcerpts: canUseProvider && online && shareExcerpts }),
      }));
      setRecent(updated);
      setSelectedId(updated.id);
      setQuestion("");
      setOnline(false);
      setShareExcerpts(false);
      setRetry(undefined);
      await refresh();
    } catch (cause) {
      setError(messageOf(cause));
      if (cause instanceof RequestError && cause.status === 409) await refresh().catch(() => undefined);
    } finally {
      setWaiting(false);
    }
  }

  function choose(id: string) {
    setSelectedId(id);
    setQuestion("");
    setOnline(false);
    setShareExcerpts(false);
    setRetry(undefined);
    setError("");
  }

  async function remove() {
    if (!conversation || !window.confirm(`Delete the conversation “${conversation.title}”?`)) return;
    if (await submit({ type: "deleteConversation", propertyId: property.id, conversationId: conversation.id, confirmed: true },
      "Conversation deleted.")) {
      if (recent?.id === conversation.id) setRecent(undefined);
      choose("");
    }
  }

  return (
    <div className="intelligence-layout assistant-layout">
      <aside className="panel intelligence-history" aria-label="Conversation history">
        <div className="section-heading">
          <h2>Conversations</h2>
          {!viewer && <button className="button" type="button" disabled={pending || waiting} onClick={() => choose("")}>New chat</button>}
        </div>
        {history.length ? <ul className="record-list">
          {history.map((item) => <li key={item.id}>
            <button type="button" className="intelligence-history-item" aria-pressed={selectedId === item.id}
              disabled={waiting || pending} onClick={() => choose(item.id)}>
              <span>{item.title}</span>
              <small>{displayDate(item.updatedAt)}</small>
            </button>
          </li>)}
        </ul> : <p className="muted small">Saved chats for {property.name} will appear here.</p>}
      </aside>
      <section className="panel intelligence-chat" aria-label="Property assistant">
        <div className="intelligence-chat-heading">
          <div className="stack">
            <h2>{conversation?.title ?? `Ask about ${property.name}`}</h2>
            <p className="muted small">{conversation ? "Shared with this workspace." : "Ask about records for this property. Conversations are saved in the workspace."}</p>
          </div>
          {owner && conversation && <button className="text-button" type="button" disabled={waiting || pending}
            onClick={() => void remove()}>Delete chat</button>}
        </div>
        {conversation ? <div className="intelligence-transcript" aria-label="Conversation messages">
          {conversation.turns.map((turn) => (
            <div className="intelligence-turn" key={turn.id}>
              <div className="intelligence-question"><strong className="small">Question</strong><p>{turn.question}</p></div>
              <div className={`intelligence-answer${turn.answer.urgency ? " attention-panel" : ""}`}>
                <strong className="small">{turn.answer.urgency === "emergency" ? "Immediate safety"
                  : turn.answer.urgency === "professional" ? "Professional assessment"
                  : turn.answer.method === "openai" ? "Online answer" : "Workspace answer"}</strong>
                <p>{turn.answer.text}</p>
                {turn.answer.warning && <p className="muted small">{turn.answer.warning}</p>}
                <Sources items={turn.answer.sources} navigateSource={navigateSource} />
              </div>
            </div>
          ))}
          <div ref={streamEnd} />
        </div> : !viewer ? <div className="intelligence-starters">
          {starterQuestions.map((starter) => <button className="button" key={starter} type="button" disabled={waiting || pending}
            onClick={() => {
              setQuestion(starter);
              inputRef.current?.focus();
            }}>{starter}</button>)}
        </div> : <p className="muted">Choose a saved conversation to read it.</p>}
        {error && <p className="notice error" role="alert">{error}</p>}
        {!viewer && <form className="intelligence-composer" onSubmit={(event) => void ask(event)}>
          <Field label={conversation ? "Follow-up question" : "Your question"}>
            <textarea name="question" ref={inputRef} rows={3} maxLength={2000} required disabled={waiting || pending}
              value={question} onChange={(event) => setQuestion(event.target.value)} />
          </Field>
          {canUseProvider && <div className="stack intelligence-consent">
            <label>
              <input type="checkbox" checked={online} disabled={waiting || pending} onChange={(event) => {
                setOnline(event.target.checked);
                if (!event.target.checked) setShareExcerpts(false);
              }} />
              Use OpenAI for this question
            </label>
            {online && <>
              <p className="muted small">Sends this question, up to four recent questions, and matching record details to OpenAI.</p>
              <label>
                <input type="checkbox" checked={shareExcerpts} disabled={waiting || pending}
                  onChange={(event) => setShareExcerpts(event.target.checked)} />
                Include matching document excerpts
              </label>
            </>}
          </div>}
          <div className="actions">
            <button className="button primary" type="submit" disabled={waiting || pending || !question.trim()}>
              {waiting ? "Finding records…" : "Send question"}
            </button>
          </div>
          {waiting && <p className="muted small" role="status">Looking up records for {property.name}.</p>}
        </form>}
      </section>
    </div>
  );
}
