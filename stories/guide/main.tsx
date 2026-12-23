import React, { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Icon } from './icons';
import mark from './mark.svg';
import './style.css';
import './site.css';
import Home from './Home';

const Examples = lazy(() => import('./ExamplesPage'));
const Docs = lazy(() => import('./Docs'));
function App() {
  const [route, setRoute] = useState(location.hash.slice(1));
  const page = !route || route === 'home' ? 'home' : route.split('/')[0] === 'docs' ? 'docs' : 'examples';
  useEffect(() => {
    function change() {
      setRoute(location.hash.slice(1));
      window.scrollTo(0, 0);
    }
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  useEffect(() => {
    if (page === 'home') document.title = 'Atlas · Deep zoom for the web';
  }, [page]);
  return (
    <>
      <header className="mast">
        <a className="brand" href="#home" aria-label="Atlas home">
          <img src={mark} alt="" />
          Atlas
        </a>
        <a href="#examples" aria-current={page === 'examples' ? 'page' : undefined}>
          Examples
        </a>
        <a href="#docs" aria-current={page === 'docs' ? 'page' : undefined}>
          Docs
        </a>
        <a href="https://github.com/atlas-viewer/atlas" className="repo">
          GitHub <Icon name="link" size={15} />
        </a>
      </header>
      <Suspense
        fallback={
          <div className="wait" role="status">
            Loading…
          </div>
        }
      >
        {page === 'home' ? <Home /> : page === 'docs' ? <Docs topic={route.split('/')[1]} /> : <Examples />}
      </Suspense>
      {page !== 'examples' && (
        <footer className="foot">
          <span>Atlas is free and open source under the MIT License.</span>
          <a href="#examples">Examples</a>
          <a href="#docs">Docs</a>
          <a href="./lab.html">Development stories</a>
          <a href="https://github.com/atlas-viewer/atlas">GitHub</a>
        </footer>
      )}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
