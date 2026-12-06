import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { STATIC_PAGES } from '../../../shared/seo/routes';
import { ArrowLeft } from 'lucide-react';

export function StandaloneShowcase({ path, children }: { path: string; children: ReactNode }) {
    const page = STATIC_PAGES.find(item => item.path === path);
    return (
        <main className="bg-[#FAF6EE] min-h-screen font-sans text-black">
            <header className="max-w-[1540px] mx-auto px-4 sm:px-6 lg:px-8 pt-7 sm:pt-10 pb-2 space-y-4">
                <nav aria-label="Primary navigation" className="flex items-center">
                    <Link
                        to="/"
                        className="inline-flex items-center gap-2 rounded-full border-2 border-black bg-white px-4 py-1.5 text-xs sm:text-sm font-black uppercase tracking-wider text-black shadow-[3px_3px_0px_#000] transition-all hover:bg-[#a2ff86] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[2px_2px_0px_#000]"
                    >
                        <ArrowLeft className="w-4 h-4 shrink-0 text-black" />
                        <span>Orbix home</span>
                    </Link>
                </nav>
                <div className="space-y-2 border-b-2 border-black/15 pb-5">
                    <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight text-black leading-[1.1]">
                        {page?.title.split(' | ')[0]}
                    </h1>
                    <p className="max-w-3xl text-base sm:text-lg font-semibold text-neutral-800 leading-relaxed">
                        {page?.description}
                    </p>
                </div>
            </header>
            {children}
        </main>
    );
}
