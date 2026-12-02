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
