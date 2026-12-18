import React, { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import Code from './Code';
import type { Example } from './examples';
import { listings } from 'virtual:atlas-listings';
import { downloadExample, exampleDocument } from './runnable';
import './source.css';

const tabs = ['JSX', 'JavaScript'] as const;
type Language = (typeof tabs)[number];
export function Listing({ story, initial = 'JSX' }: { story: Example; initial?: Language }) {
  const [tab, setTab] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem('atlas:language');
      if (saved === 'JSX' || saved === 'JavaScript') return saved;
    } catch {
      /* Storage may be disabled. */
    }
    return initial;
  });
  const [preview, run] = useState(false);
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState('');
  const sections = listings[story.id][tab];
  const key = story.id + '/' + tab;
  const source = sections.map((part) => part.source).join('\n\n') + '\n';
  useEffect(() => {
    if (!preview) return;
    let current = true;
    exampleDocument(key, source).then(
      (doc) => {
        if (current) setHtml(doc);
      },
      () => {
        if (current) setError('Unable to run this example.');
      }
    );
    return () => {
      current = false;
    };
  }, [preview, key, source]);
  const select = (key: Language) => {
    if (key === tab) return;
    try {
      localStorage.setItem('atlas:language', key);
    } catch {
      /* Session only. */
    }
    setHtml('');
    setError('');
    setTab(key);
    setCopied('');
  };
  return (
    <div className="listing">
      <div className="languages">
        <div role="tablist" aria-label="Code format">
          {tabs.map((key) => (
            <button
              role="tab"
              key={key}
              id={'tab-' + key}
              aria-selected={key === tab}
              aria-controls="snippet"
              tabIndex={key === tab ? 0 : -1}
              onClick={() => select(key)}
              onKeyDown={(e) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
                e.preventDefault();
                const next =
                  tabs[
                    e.key === 'Home'
                      ? 0
                      : e.key === 'End'
                      ? tabs.length - 1
                      : (tabs.indexOf(key) + (e.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length
                  ];
                select(next);
                document.getElementById('tab-' + next)?.focus();
              }}
            >
              {key}
            </button>
          ))}
        </div>
        <div className="source-actions">
          <button
            aria-pressed={preview}
            onClick={() => {
              setError('');
              run(!preview);
            }}
          >
            {preview ? 'View code' : 'Run example'}
          </button>
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                await downloadExample(key, source);
              } catch {
                setError('Download failed. Try again.');
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Preparing…' : 'Download HTML'}
          </button>
          <button
            className="copy"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(source);
                setCopied('Copied');
              } catch {
                setCopied('Select text to copy');
              }
            }}
          >
            <Icon name="copy" size={15} />
            {copied || 'Copy code'}
          </button>
        </div>
      </div>
      {error && <div role="alert">{error}</div>}
      <div
        className={preview ? 'runner' : 'screen'}
        id="snippet"
        key={tab}
        tabIndex={0}
        role="tabpanel"
        aria-labelledby={'tab-' + tab}
      >
        {preview ? (
          html ? (
            <iframe title={story.title + ' ' + tab} srcDoc={html} />
          ) : (
            !error && <span role="status">Loading example…</span>
          )
        ) : (
          sections.map(({ label, source }, i) => {
            const code = (
              <pre key={i}>
                <code>
                  <Code source={source} tsx={tab === 'JSX'} />
                </code>
              </pre>
            );
            return label ? (
              <details key={i}>
                <summary>
                  {label} <small>{source.split('\n').length} lines</small>
                </summary>
                {code}
              </details>
            ) : (
              code
            );
          })
        )}
      </div>
      <footer>
        {preview
          ? 'Running the ' + tab + ' example. Downloads include Atlas. Remote tiles require a connection.'
          : tab === 'JSX'
          ? 'React · TSX · Mount inside a sized parent.'
          : 'JavaScript · ESM · Give #viewer a height before mounting.'}
        {!preview && sections.some((s) => s.label) && <span>Copy includes folded data.</span>}
      </footer>
    </div>
  );
}
export default function Source({ story, close }: { story: Example; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      onClose={close}
      aria-label="Example code"
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current.close();
      }}
    >
      <article>
        <header>
          <Icon name="code" />
          <strong>{story.title}</strong>
          <button aria-label="Close" onClick={() => dialog.current?.close()}>
            <Icon name="close" />
          </button>
        </header>
        <Listing story={story} />
      </article>
    </dialog>
  );
}
