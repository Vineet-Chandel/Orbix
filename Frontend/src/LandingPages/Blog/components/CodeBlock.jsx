import { CopyCodeButton } from "../../../components/CopyCodeButton";
import React, { useMemo } from 'react';
import Prism from 'prismjs';

import 'prismjs/components/prism-bash';
import 'prismjs/components/prism-json';
import 'prismjs/components/prism-yaml';
import 'prismjs/components/prism-python';
import 'prismjs/components/prism-docker';
import 'prismjs/components/prism-sql';
import 'prismjs/components/prism-markdown';
import 'prismjs/components/prism-javascript';

function normalizeLanguage(lang) {
  if (!lang) return 'plaintext';
  const l = lang.toLowerCase().trim();
  if (l === 'js') return 'javascript';
  if (l === 'ts') return 'javascript';
  if (l === 'sh' || l === 'shell' || l === 'zsh') return 'bash';
  if (l === 'yml') return 'yaml';
  if (l === 'docker') return 'docker';
  if (l === 'dockerfile') return 'docker';
  if (l === 'py') return 'python';
  return l;
}

export function CodeBlock({ code, language = 'plaintext', className = '' }) {
  const normalizedLang = normalizeLanguage(language);

  const highlightedHtml = useMemo(() => {
    const rawCode = String(code || '').replace(/\n$/, '');
    const grammar = Prism.languages[normalizedLang] || Prism.languages.plaintext;
    try {
      return Prism.highlight(rawCode, grammar, normalizedLang);
    } catch {
      return Prism.highlight(rawCode, Prism.languages.plaintext, 'plaintext');
    }
  }, [code, normalizedLang]);

  return (
    <div
      className={`my-6 border-2 border-black dark:border-white bg-[#0e0f12] text-zinc-100 shadow-[4px_4px_0px_#000000] dark:shadow-[4px_4px_0px_#ffffff] overflow-hidden ${className}`}
    >
      {/* Code Header Bar */}
      <div className="flex items-center justify-between px-3 sm:px-4 py-2 bg-black border-b-2 border-black dark:border-zinc-800 text-xs">
        <span className="font-mono text-xs font-bold uppercase tracking-wider text-black bg-[#fde047] px-2 py-0.5 border border-black select-none">
          {language || 'code'}
        </span>
        <CopyCodeButton
            text={String(code || '').replace(/\n$/, '')}
            label="Copy code"
        />
      </div>

      {/* Code Body */}
      <div className="overflow-x-auto p-4 text-[13px] leading-relaxed font-mono bg-[#090a0d]">
        <pre className="m-0 p-0 bg-transparent">
          <code
            dangerouslySetInnerHTML={{ __html: highlightedHtml }}
            className={`language-${normalizedLang}`}
          />
        </pre>
      </div>
    </div>
  );
}
