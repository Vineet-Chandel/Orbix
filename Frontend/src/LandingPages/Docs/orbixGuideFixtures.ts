import type { PublicEducator } from "../../../../shared/educatorWorkspace";
import type { ClubCredibilitySnapshot } from "../../api/clubCredibilityApi";
import type { ClubEvent } from "../../store/clubEventsSlice";
import type { CollegeClubItem } from "../../utils/clubProfileApi";
import type { ComprehensiveIntelligenceReport } from "../../utils/resumeIntelligenceApi";
import { demoClubUpcomingEvents } from "../../data/demoClubProfileData";
import { MOCK_CLUBS_DATA } from "../Main-Landing-Pages/Personal-Account-Landing-Pages/clubs/mockClubs";

const toSvgDataUri = (svg: string): string => {
    const clean = svg.replace(/&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g, "&amp;");
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(clean)}`;
};

/**
 * Generates an edge-to-edge 1200x500 (2.4:1) Neo-Brutalist event banner that matches
 * ClubEventCard's aspect-[2.4/1] cover container with zero cropping or black bars.
 */
function buildClubEventBannerDataUrl(options: {
    bg: string;
    gridColor: string;
    accent: string;
    secondaryAccent: string;
    eyebrow: string;
    titleLine1: string;
    titleLine2: string;
    meta: string;
    pills: readonly string[];
    terminalTitle: string;
    terminalLines: readonly string[];
}): string {
    const { bg, gridColor, accent, secondaryAccent, eyebrow, titleLine1, titleLine2, meta, pills, terminalTitle, terminalLines } = options;

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 500" width="1200" height="500">
  <defs>
    <pattern id="g" width="36" height="36" patternUnits="userSpaceOnUse">
      <path d="M 36 0 L 0 0 0 36" fill="none" stroke="${gridColor}" stroke-width="1.2" opacity="0.45"/>
      <circle cx="0" cy="0" r="1.5" fill="${accent}" opacity="0.55"/>
    </pattern>
  </defs>
  <rect width="1200" height="500" fill="${bg}"/>
  <rect width="1200" height="500" fill="url(#g)"/>

  <!-- Top & bottom accent rails -->
  <path d="M 0 420 L 420 420 L 475 365 L 820 365" fill="none" stroke="${accent}" stroke-width="2.5" stroke-dasharray="7 5" opacity="0.55"/>
  <circle cx="475" cy="365" r="5" fill="${accent}"/>

  <!-- Left Editorial Block -->
  <g transform="translate(62, 58)">
    <rect x="4" y="4" width="290" height="38" rx="11" fill="#000000"/>
    <rect x="0" y="0" width="290" height="38" rx="11" fill="${accent}" stroke="#000000" stroke-width="2.5"/>
    <text x="16" y="24" fill="#000000" font-family="system-ui,-apple-system,sans-serif" font-size="13" font-weight="900" letter-spacing="0.8">${eyebrow}</text>

    <text x="0" y="106" fill="#FFFFFF" font-family="system-ui,-apple-system,sans-serif" font-size="50" font-weight="900" letter-spacing="-1.2">${titleLine1}</text>
    <text x="0" y="164" fill="${accent}" font-family="system-ui,-apple-system,sans-serif" font-size="48" font-weight="900" letter-spacing="-1.2">${titleLine2}</text>

    <text x="0" y="208" fill="#CBD5E1" font-family="system-ui,-apple-system,sans-serif" font-size="18" font-weight="700">${meta}</text>

    <g transform="translate(0, 240)">
      ${pills.map((pill, i) => {
          const x = i * 168;
          const color = i === 0 ? secondaryAccent : i === 1 ? accent : "#FFFFFF";
          return `<rect x="${x}" y="0" width="154" height="34" rx="9" fill="#0F172A" stroke="${color}" stroke-width="2"/>
          <text x="${x + 14}" y="22" fill="${color}" font-family="monospace" font-size="13" font-weight="bold">${pill}</text>`;
      }).join("")}
    </g>
  </g>

  <!-- Right Architectural Card -->
  <g transform="translate(716, 62)">
    <rect x="10" y="10" width="424" height="320" rx="20" fill="#000000"/>
    <rect x="0" y="0" width="424" height="320" rx="20" fill="#111827" stroke="${accent}" stroke-width="3"/>
    <rect x="0" y="0" width="424" height="46" rx="20" fill="#1F2937"/>
    <rect x="0" y="24" width="424" height="22" fill="#1F2937"/>
    <circle cx="24" cy="23" r="6" fill="#EF4444"/>
    <circle cx="44" cy="23" r="6" fill="#F59E0B"/>
    <circle cx="64" cy="23" r="6" fill="#10B981"/>
    <text x="86" y="28" fill="#E2E8F0" font-family="monospace" font-size="12" font-weight="bold">${terminalTitle}</text>

    ${terminalLines.map((line, i) => {
        const y = 84 + i * 34;
        const fill = i === 0 ? accent : i === 3 ? secondaryAccent : "#E2E8F0";
        return `<text x="26" y="${y}" fill="${fill}" font-family="monospace" font-size="14" font-weight="bold">${line}</text>`;
    }).join("")}

    <rect x="26" y="232" width="372" height="12" rx="6" fill="#1F2937"/>
    <rect x="26" y="232" width="290" height="12" rx="6" fill="${accent}"/>

    <rect x="26" y="262" width="196" height="34" rx="10" fill="${accent}"/>
    <text x="44" y="284" fill="#000000" font-family="system-ui,sans-serif" font-size="12" font-weight="900">QR PASS + CERTIFICATES</text>
  </g>

  <!-- Bottom Strip -->
  <rect x="0" y="454" width="1200" height="46" fill="#000000"/>
  <line x1="0" y1="454" x2="1200" y2="454" stroke="${accent}" stroke-width="2.5"/>
  <text x="62" y="482" fill="${accent}" font-family="monospace" font-size="13" font-weight="bold">AWS SWG PSIT // VERIFIED ORBIX CLUB PORTAL EVENT</text>
</svg>`;

    return toSvgDataUri(svg);
}

const IMMERSION_BANNER = buildClubEventBannerDataUrl({
    bg: "#0B1220",
    gridColor: "#1E3A5F",
    accent: "#A2FF86",
    secondaryAccent: "#38BDF8",
    eyebrow: "CAMPUS EXCLUSIVE WORKSHOP",
    titleLine1: "AWS CLOUD",
    titleLine2: "IMMERSION DAY '26",
    meta: "PSIT Kanpur · Lab 5 · Multi-Tier VPC &amp; ECS Fargate",
    pills: ["#SolutionsArch", "#ECSFargate", "#AuroraDB"],
    terminalTitle: "club://aws-swg-psit/immersion-26",
    terminalLines: [
        "$ orbix event deploy --scope CAMPUS",
        "[OK] Lab 5 · 2-4 Member Teams",
        "[OK] QR Entry Pass &amp; Roster Sync",
        "[CERT] SHA-256 Verified Credential",
    ],
});

const SERVERLESS_BANNER = buildClubEventBannerDataUrl({
    bg: "#120B24",
    gridColor: "#3B1E6D",
    accent: "#FFE566",
    secondaryAccent: "#FF9933",
    eyebrow: "PAN-INDIA NATIONAL SPRINT",
    titleLine1: "SERVERLESS",
    titleLine2: "MICROSERVICES",
    meta: "Live Cloud Lab · AWS Lambda, EventBridge &amp; DynamoDB",
    pills: ["#AWSLambda", "#DynamoDB", "#PanIndia"],
    terminalTitle: "club://aws-swg-psit/serverless",
    terminalLines: [
        "$ orbix event publish --scope PAN_INDIA",
        "[OK] Open to Verified Campuses",
        "[OK] Single-Table Webhook Sprint",
        "[LIVE] 85+ Registered Builders",
    ],
});

const CLUB_LOGO_SVG = toSvgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">
  <rect width="120" height="120" rx="22" fill="#0B1220"/>
  <circle cx="60" cy="60" r="46" fill="none" stroke="#FFE566" stroke-width="5"/>
  <text x="60" y="54" text-anchor="middle" fill="#FFFFFF" font-family="system-ui,sans-serif" font-size="22" font-weight="900">AWS</text>
  <text x="60" y="79" text-anchor="middle" fill="#A2FF86" font-family="monospace" font-size="16" font-weight="bold">SWG</text>
</svg>`);

function normalizeLocationType(locationType: string): ClubEvent["locationType"] {
    if (locationType === "hybrid" || locationType === "in_person" || locationType === "virtual") {
        return locationType;
    }
    return "virtual";
}

export const guideClubEvents: ClubEvent[] = [
    {
        ...demoClubUpcomingEvents[0],
        id: "temp-guide-cloud-immersion",
        locationType: normalizeLocationType(demoClubUpcomingEvents[0].locationType),
        coverImageUrl: IMMERSION_BANNER,
        likesCount: 42,
        sharesCount: 16,
    },
    {
        ...demoClubUpcomingEvents[1],
        id: "temp-guide-serverless-sprint",
        locationType: normalizeLocationType(demoClubUpcomingEvents[1].locationType),
        coverImageUrl: SERVERLESS_BANNER,
        registrationUrl: "https://theorbix.world/events",
        likesCount: 64,
        sharesCount: 28,
    },
];

export const guideSampleClubCard: CollegeClubItem = {
    ...MOCK_CLUBS_DATA[0],
    logoUrl: CLUB_LOGO_SVG,
    coverImageUrl: IMMERSION_BANNER,
};

export const guideClubCredibilitySnapshot: ClubCredibilitySnapshot = {
    clubId: "demo-club-aws-swg-psit",
    currentScore: 94,
    lifetimeScore: 92,
    recentScore: 97,
    scoreLevel: "exceptional",
    confidenceLevel: "high",
    isProvisional: false,
    totalVerifiedEvents: 18,
    totalVerifiedIncidents: 0,
    successfulEventStreak: 14,
    totalEvidenceWeight: 26.4,
    dimensionalScores: {
        eventDelivery: 96,
        scheduleReliability: 94,
        communication: 92,
        participantExperience: 95,
        cancellationReliability: 98,
        certificateIntegrity: 96,
    },
    scoringVersion: "v2.4.0",
    lastCalculatedAt: "2026-11-28T10:00:00Z",
};

export const guideCreatorProfile: Omit<PublicEducator, "publicId"> = {
    creatorName: "Mira Rao",
    username: "mira-learns",
    category: "Computer Science",
    bio: "Systems & Algorithms educator publishing concise field notes, worked graph-theory exercises, and walkthroughs for university learners.",
    platform: {
        name: "youtube",
        url: "https://youtube.com/@mira-learns",
        verifiedAt: "2026-09-01T00:00:00Z",
    },
};

export const guideSampleResumeReport: ComprehensiveIntelligenceReport = {
    analyzerVersion: "v3.0.0",
    modelUsed: "Orbix Deterministic Engine v3.0.0",
    filename: "Vineet_Chandel_Resume.pdf",
    filesizeBytes: 1420000,
    createdAt: "2026-11-20T10:00:00Z",
    overallScore: 88,
    scoreGrade: "Top Tier",
    summary: "Strong systems and full-stack résumé backed by quantified throughput metrics (1.4M events/sec eBPF ringbuffer, 85k req/sec Raft store) and verified Guardian/Candidate Master coding profiles.",
    targetRoleDetected: "Backend & Distributed Systems Engineer",
    experienceLevel: "Entry-Level (0-2 yrs)",
    scoring: {
        overallScore: 88,
        scoreGrade: "Top Tier",
        formula: "Sum(dimensionScore * dimensionWeight) / totalAssessedWeight",
        scoringVersion: "v3.0.0",
        totalAssessedWeight: 1.0,
        resumeReadinessScore: 91,
        extractionConfidence: 96,
        analysisConfidence: 94,
        confidenceDefinitions: {
            readiness: "Measures weighted fulfillment across impact, depth, role alignment, ATS parseability, and verified evidence.",
            extraction: "Confidence in AST text extraction and structured fact provenance across PDF sections.",
            analysis: "Confidence in scoring stability with all 7 deterministic dimensions evaluated.",
        },
        explanationSummary: "Scored 88/100 across 7 deterministic dimensions with 100% assessed weight and verified coding platform matches.",
        dimensions: {
            impactAndMetrics: {
                dimensionKey: "impactAndMetrics",
                label: "Impact & Quantified Achievements",
                weight: 0.25,
                score: 86,
                assessed: true,
                subcriteria: [
                    { id: "quant-density", label: "Quantified Bullet Density", score: 88, maxScore: 100, weight: 0.5, evidence: "4 quantified throughput/latency benchmarks found", explanation: "Latency and QPS targets are anchored to specific systems." },
                    { id: "outcome-clarity", label: "Measurable Engineering Outcomes", score: 84, maxScore: 100, weight: 0.5, evidence: "Sub-15µs kernel overhead and P99 latency reported", explanation: "Could quantify team/user adoption on 1 project." },
                ],
                explanation: "Strong systems benchmarking across eBPF and RaftKV projects.",
                strengths: ["Clear latency & QPS figures"],
                weaknesses: ["Quantify business or user adoption on open-source tooling"],
            },
            technicalDepth: {
                dimensionKey: "technicalDepth",
                label: "Technical Depth & Evidence",
                weight: 0.20,
                score: 92,
                assessed: true,
                subcriteria: [
                    { id: "arch-depth", label: "Systems Architecture Signals", score: 92, maxScore: 100, weight: 1.0, evidence: "Go, eBPF, Raft consensus, ClickHouse, C++20, Rust WASM", explanation: "Deep alignment between listed stack and project implementations." },
                ],
                explanation: "High technical specificity across kernel telemetry and distributed storage.",
                strengths: ["Concrete protocol and runtime choices"],
                weaknesses: [],
            },
            targetRoleAlignment: {
                dimensionKey: "targetRoleAlignment",
                label: "Target Role Alignment",
                weight: 0.20,
                score: 87,
                assessed: true,
                subcriteria: [
                    { id: "role-match", label: "Systems / Backend Keyword Density", score: 87, maxScore: 100, weight: 1.0, evidence: "gRPC, Protobuf, OpenTelemetry, Raft, PostgreSQL", explanation: "Matches Backend & Distributed Systems requirements." },
                ],
                explanation: "Projects and coursework map tightly to Backend Systems roles.",
                strengths: ["Clear backend & distributed architecture trajectory"],
                weaknesses: ["Add observability/SLI terminology for SRE overlap"],
            },
            atsStructure: {
                dimensionKey: "atsStructure",
                label: "ATS Structure & Parseability",
                weight: 0.10,
                score: 92,
                assessed: true,
                subcriteria: [
                    { id: "ats-linear", label: "Single-Column Linear Flow", score: 92, maxScore: 100, weight: 1.0, evidence: "100% selectable text, canonical headings", explanation: "Clean reading order with zero OCR artifacts." },
                ],
                explanation: "Selectable text PDF parses cleanly without column collisions.",
                strengths: ["Clean canonical section headers"],
                weaknesses: [],
            },
            clarityAndActionWriting: {
                dimensionKey: "clarityAndActionWriting",
                label: "Clarity & Action Writing",
                weight: 0.10,
                score: 84,
                assessed: true,
                subcriteria: [
                    { id: "action-verbs", label: "Strong Engineering Verbs", score: 84, maxScore: 100, weight: 1.0, evidence: "Architected, Implemented, Benchmarked", explanation: "Concise bullets with low filler." },
                ],
                explanation: "Bullets lead with engineering ownership verbs.",
                strengths: ["Tight technical phrasing"],
                weaknesses: ["Trim 1 verbose project summary line"],
            },
            verifiedProfiles: {
                dimensionKey: "verifiedProfiles",
                label: "Verified Profiles & Work Evidence",
                weight: 0.10,
                score: 95,
                assessed: true,
                subcriteria: [
                    { id: "orbix-verified", label: "Cross-Platform Proof Links", score: 95, maxScore: 100, weight: 1.0, evidence: "GitHub (3,180 commits), LeetCode (2,340), Codeforces (2,045)", explanation: "Links match verified Orbix accounts." },
                ],
                explanation: "Externally verified against connected Orbix portals.",
                strengths: ["Verified GitHub and competitive ratings"],
                weaknesses: [],
            },
            contactAndCompleteness: {
                dimensionKey: "contactAndCompleteness",
                label: "Contact & Resume Completeness",
                weight: 0.05,
                score: 90,
                assessed: true,
                subcriteria: [
                    { id: "contact-check", label: "Header & Essential Links", score: 90, maxScore: 100, weight: 1.0, evidence: "Email, GitHub, LinkedIn, Location present", explanation: "All recruiter contact channels present." },
                ],
                explanation: "Complete contact header and portfolio links.",
                strengths: ["Direct GitHub & LinkedIn links"],
                weaknesses: [],
            },
        },
    },
    roleIntelligence: {
        primaryTargetRole: "Backend & Distributed Systems Engineer",
        secondaryTargetRole: "Full Stack Engineer",
        seniorityLevel: "Entry-Level (0-2 yrs)",
        estimatedYearsExperience: 1,
        roleConfidence: 93,
        reasoning: "Project evidence emphasizes Go, eBPF, Raft consensus, and ClickHouse streaming alongside strong algorithmic ratings.",
        evidenceHighlights: ["Hyperion Telemetry Mesh (Go + eBPF)", "RaftKV Distributed Key-Value Store"],
    },
    structuredFacts: {
        schemaVersion: "1.0",
        personal: {
            fullName: { value: "Vineet Chandel", sourceSection: "header", sourceText: "Vineet Chandel", extractionConfidence: 0.99, evidenceType: "explicitly_stated", verificationStatus: "verified" },
            links: [
                { platform: "github", url: "https://github.com/Vineet-Chandel", username: "Vineet-Chandel", evidenceType: "explicitly_stated", verificationStatus: "verified", verifiedAgainstOrbix: true },
                { platform: "leetcode", url: "https://leetcode.com/u/Vineet-Chandel", username: "Vineet-Chandel", evidenceType: "explicitly_stated", verificationStatus: "verified", verifiedAgainstOrbix: true },
            ],
        },
        education: [],
        experience: [],
        projects: [],
        competencies: { languages: [], frameworks: [], databasesAndStores: [], toolsAndCloud: [], engineeringConcepts: [], certifications: [] },
        quantifiedAchievements: [],
        parsingQuality: { pageCount: 1, wordCount: 448, characterCount: 3120, detectedSections: ["Experience", "Projects", "Skills", "Education"], hasSelectableText: true, isScanned: false, qualityScore: 96, parsingWarnings: [] },
    },
    profileSyncProposal: {
        proposedFields: [],
        totalEligibleFields: 0,
        hasMissingFields: false,
    },
    strengths: [
        { title: "Externally Verified Engineering Depth", description: "GitHub contributions and competitive ratings align with Orbix verified portals." },
        { title: "Quantified Systems Benchmarks", description: "Reports concrete event-per-second throughput and P99 latency numbers." },
    ],
    improvements: [
        {
            id: "imp-1",
            dimensionKey: "impactAndMetrics",
            category: "metrics",
            title: "Anchor open-source tooling to adoption or benchmark baselines",
            issue: "Algorithm Forge mentions 1,200+ implementations without execution speedup vs. baseline.",
            suggestion: "Add test suite runtime or SIMD speedup percentage using Google XYZ format.",
            exampleBefore: "Built a C++20 library with 1,200+ data structures and graph algorithms.",
            exampleAfter: "Engineered a C++20 algorithmic suite of 1,200+ structures, accelerating range-query benchmarks by 2.4x via cache-aligned layouts.",
            groundedContext: "Projects -> Algorithm Forge C++20",
        },
        {
            id: "imp-2",
            dimensionKey: "targetRoleAlignment",
            category: "role_alignment",
            title: "Surface SLO / fault-injection metrics on distributed store",
            issue: "RaftKV describes partition healing qualitatively.",
            suggestion: "State failover election time in milliseconds under simulated 3-node split.",
            exampleBefore: "Implemented automated leader election and partition healing in Go.",
            exampleAfter: "Implemented Raft leader election in Go, recovering from simulated node partitions within 180ms P99 while sustaining 85k req/sec.",
            groundedContext: "Projects -> RaftKV Distributed Key-Value Store",
        },
    ],
    checks: [
        { id: "ats-1", label: "Selectable Text Layer (No Image Scan)", dimensionKey: "atsStructure", status: "pass", score: 100, description: "PDF contains clean selectable Unicode text.", evidence: "448 words extracted cleanly.", recommendation: "Keep exporting directly from LaTeX or digital editors." },
        { id: "ats-2", label: "Verified Orbix Profile Links", dimensionKey: "verifiedProfiles", status: "pass", score: 95, description: "GitHub & LeetCode handles match verified Orbix accounts.", evidence: "github.com/Vineet-Chandel", recommendation: "Maintain active handle parity." },
        { id: "ats-3", label: "Role-Specific Observability Keywords", dimensionKey: "targetRoleAlignment", status: "warn", score: 75, description: "Adding explicit SLO/SLI or Kubernetes readiness terms boosts backend match.", evidence: "Prometheus present; SLO missing.", recommendation: "Mention SLO targets or readiness probes if practiced." },
    ],
    missingKeywords: ["SLO / Error Budgets", "Kubernetes", "Load Testing"],
    roleSpecificTips: ["Highlight P99 latency & failover recovery intervals first in systems bullets."],
    scoreBreakdown: {
        impactAndMetrics: 86,
        technicalDepth: 92,
        targetRoleAlignment: 87,
        atsParsability: 92,
        clarityAndStructure: 84,
        verifiedProfiles: 95,
        contactCompleteness: 90,
    },
    detectedSkills: {
        languages: ["Go", "TypeScript", "C++20", "Rust", "Python"],
        frameworks: ["React", "Next.js", "Node.js", "gRPC"],
        databasesAndTools: ["PostgreSQL", "ClickHouse", "Redis", "Docker", "Prometheus"],
        concepts: ["Distributed Systems", "Raft Consensus", "eBPF", "OpenTelemetry"],
    },
};
