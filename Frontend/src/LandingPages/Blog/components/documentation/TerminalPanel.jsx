import { CopyCodeButton } from "../../../../components/CopyCodeButton";
import React, { } from 'react';
import { Terminal, } from 'lucide-react';

/**
 * Neo-Brutalist terminal command panel supporting environment distinction
 * and tactile Framer Motion clipboard copying.
 */
export function TerminalPanel({
  label = 'TERMINAL',
  commands = '',
  description = null,
  isLaptop = false,
  isSsh = false,
  className = '',
}) {

  const commandText = Array.isArray(commands) ? commands.join('\n') : String(commands).trim();

  let badgeBg = 'bg-[#fde047] text-black';
  if (isLaptop) {
    badgeBg = 'bg-[#67e8f9] text-black';
  } else if (isSsh) {
    badgeBg = 'bg-[#a6ff70] text-black';
  }

  return (
    <div
      className={`border-2 border-black dark:border-white bg-[#0e0f12] text-slate-100 shadow-[4px_4px_0px_#000000] dark:shadow-[4px_4px_0px_#ffffff] my-6 overflow-hidden ${className}`}
    >
      {/* Header bar */}
      <div className="flex items-center justify-between px-3 sm:px-4 py-2 bg-black border-b-2 border-black dark:border-zinc-800 text-xs">
        <div className="flex items-center gap-2 min-w-0 pr-2">
          <Terminal className="w-3.5 h-3.5 shrink-0 text-[#a6ff70] stroke-[2.5]" />
          <span
            className={`font-mono text-[10px] sm:text-[11px] uppercase font-bold tracking-wider px-2 py-0.5 border border-black truncate ${badgeBg}`}
          >
            {label}
          </span>
        </div>

        <CopyCodeButton
            text={commandText}
            label="Copy terminal commands"
        />
      </div>

      {/* Terminal Command Content */}
      <div className="p-4 font-mono text-xs sm:text-[13px] leading-relaxed overflow-x-auto custom-scrollbar bg-[#090a0d]">
        <pre className="m-0 p-0 bg-transparent text-[#a6ff70] whitespace-pre font-semibold">
          {commandText}
        </pre>
      </div>

      {/* Optional helper note below commands */}
      {description && (
        <div className="px-4 py-2 bg-[#18191f] border-t-2 border-black dark:border-zinc-800 text-[11px] font-mono text-slate-300">
          {description}
        </div>
      )}
    </div>
  );
}
