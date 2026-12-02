import { Link } from 'react-router-dom';

export function OrbixOverview() {
    return (
        <section aria-labelledby="orbix-overview" className="mx-auto max-w-5xl space-y-4 px-6 py-12">
            <h2 id="orbix-overview" className="text-2xl font-black sm:text-3xl">What is Orbix?</h2>
            <p className="max-w-3xl text-base leading-relaxed text-slate-700">
                Orbix, also known as The Orbix World, lets developers connect coding accounts like GitHub and LeetCode in one shareable profile. Use it to track coding progress, compare global and college rankings, find campus events, and explore educator notes.
            </p>
            <nav aria-label="Orbix features" className="flex flex-wrap gap-x-6 gap-y-3 text-sm font-bold underline underline-offset-4">
                <Link to="/platforms">Supported coding platforms</Link>
                <Link to="/events">Public campus events</Link>
                <Link to="/leaderboard">Global and college leaderboards</Link>
                <Link to="/about">About The Orbix World</Link>
            </nav>
        </section>
    );
}

export default function AboutPage() {
    return (
        <main className="max-w-5xl mx-auto p-6 py-16 space-y-8 bg-[#FAF6EE] min-h-screen">
            <Link to="/" className="inline-flex items-center gap-2 font-bold underline hover:text-neutral-700">
                ← Orbix home
            </Link>
            <h1 className="text-4xl font-black">About Orbix</h1>
            <p className="text-lg text-neutral-700 leading-relaxed font-medium">
                Orbix, also known as The Orbix World, is a web platform for developers, campus communities, and educators. The official website is <Link to="/" className="font-bold underline">theorbix.world</Link>.
            </p>
            <div className="grid gap-6 md:grid-cols-2 pt-4 text-neutral-700">
                <section className="space-y-2 rounded-2xl border-2 border-black bg-white p-5">
                    <h2 className="text-lg font-bold text-black">What can developers do on Orbix?</h2>
                    <p>Connect GitHub, LeetCode, Codeforces, and other supported accounts. Put projects and coding activity on a shareable profile, and use the contest calendar to find upcoming competitions.</p>
                    <Link to="/platforms" className="inline-block font-bold underline">See supported coding platforms</Link>
                </section>
                <section className="space-y-2 rounded-2xl border-2 border-black bg-white p-5">
                    <h2 className="text-lg font-bold text-black">How do Orbix leaderboards work?</h2>
                    <p>Orbix calculates scores using activity from verified coding accounts. Developers can compare their standings globally or with other developers at their college.</p>
                    <Link to="/leaderboard" className="mr-4 inline-block font-bold underline">View the leaderboards</Link>
                    <Link to="/docs/orbix-score-algorithm" className="inline-block font-bold underline">Read the Orbix Score guide</Link>
                </section>
                <section className="space-y-2 rounded-2xl border-2 border-black bg-white p-5">
                    <h2 className="text-lg font-bold text-black">What can campus communities do?</h2>
                    <p>Campus clubs can publish a profile, organize hackathons and workshops, coordinate their teams, and issue verifiable certificates. Students can browse events open to everyone.</p>
                    <Link to="/events" className="inline-block font-bold underline">Browse public campus events</Link>
                </section>
                <section className="space-y-2 rounded-2xl border-2 border-black bg-white p-5">
                    <h2 className="text-lg font-bold text-black">Where can I find educator notes?</h2>
                    <p>Sign in with a Personal account to browse the Notes Marketplace. Educators can create a public profile and submit notes for review before publishing them.</p>
                    <Link to="/notes" className="inline-block font-bold underline">Open the Notes Marketplace</Link>
                </section>
            </div>
            <nav aria-label="Explore Orbix" className="flex flex-wrap gap-5 pt-4 text-sm font-bold underline">
                <Link to="/docs">Documentation</Link>
                <Link to="/blogs">Engineering workbooks</Link>
                <Link to="/privacy">Privacy policy</Link>
            </nav>
        </main>
    );
}
