import React from 'react';
import Prism from 'prismjs';
import 'prismjs/components/prism-typescript';
import 'prismjs/components/prism-jsx';
import 'prismjs/components/prism-tsx';

// Render token text through React. The clipboard always gets the untouched source.
function render(token: Prism.TokenStream): React.ReactNode {
  if (typeof token === 'string') return token;
  if (Array.isArray(token)) return token.map((part, i) => <React.Fragment key={i}>{render(part)}</React.Fragment>);
  return <span className={'token ' + token.type}>{render(token.content)}</span>;
}

export default function Code({ source, tsx }: { source: string; tsx: boolean }) {
  return <>{render(Prism.tokenize(source, tsx ? Prism.languages.tsx : Prism.languages.javascript))}</>;
}
