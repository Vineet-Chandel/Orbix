import "../src/config/loadEnv.js";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import type { PoolClient } from "pg";
import { noteFolderKey, type NoteFormat } from "../../shared/educatorNotes.js";
import { prepareNoteUpload } from "../src/services/educators/notePreview.js";

const apply = process.argv.includes("--apply");
const { PDFDocument, StandardFonts, rgb }: typeof import("pdf-lib") = createRequire(import.meta.url)("pdf-lib");

const PREFIX = "7a91c4e2-3d58-4b1a-9f60";
const folderUuid = (index: number) => `${PREFIX}-${String(index).padStart(12, "0")}`;
const noteUuid = (index: number) => `${PREFIX}-${String(100_000_000_000 + index).padStart(12, "0")}`;
const shareUuid = (index: number) => `${PREFIX}-${String(200_000_000_000 + index).padStart(12, "0")}`;

type FolderLifecycle =
    | "draft"
    | "pending"
    | "rejected"
    | "verified"
    | "published"
    | "unpublished-after-publish";

type NoteLifecycle =
    | "draft"
    | "uploaded"
    | "pending"
    | "rejected"
    | "verified"
    | "published"
    | "unpublished-after-publish"
    | "replacement-pending";

type StudyPage = [heading: string, body: string];

interface NoteSeedSpec {
    title: string;
    course: string;
    pricePaise: number;
    format: NoteFormat;
    lifecycle: NoteLifecycle;
    excerptOnly?: boolean;
    sample?: string;
    description: string;
    likes?: number;
    hoursAgo?: number;
    pages: StudyPage[];
}

interface FolderSeedSpec {
    name: string;
    description: string;
    pricePaise: number | null;
    listed: boolean;
    lifecycle: FolderLifecycle;
    likes?: number;
    shares?: number;
    hoursAgo?: number;
    notes: NoteSeedSpec[];
}

const seedFolders: FolderSeedSpec[] = [
    // =========================================================================
    // GROUP A: LISTED FOLDERS (is_listed = true) — Folders 1 to 10
    // =========================================================================
    {
        name: "System Design & Distributed Architecture",
        description: "End-to-end notes on consistent hashing, CAP trade-offs, caching layers, message queues, and rate limiters with architecture diagrams and interview prompts.",
        pricePaise: 29900,
        listed: true,
        lifecycle: "published",
        likes: 5,
        shares: 4,
        hoursAgo: 4,
        notes: [
            {
                title: "Consistent Hashing & Virtual Nodes",
                course: "B.Tech Computer Science",
                pricePaise: 9900,
                format: "pdf",
                lifecycle: "published",
                likes: 4,
                hoursAgo: 4,
                description: "**Consistent Hashing.** Learn how hash rings minimize key movement during node scaling.\n\n- Ring partitioning and virtual node weighting\n- Hot-shard mitigation strategies\n- Real-world Dynamo and Cassandra examples",
                pages: [
                    ["Hash Ring Foundations", "Modulo hashing (hash(key) % N) remaps almost every key when N changes. Consistent hashing places both servers and keys on a [0, 2^32 - 1] ring so adding or removing a node only shifts keys owned by its immediate neighbor."],
                    ["Virtual Nodes & Load Balance", "Assigning each physical server K virtual tokens spreads partitions uniformly across the ring. With 150–200 virtual nodes per machine, standard deviation of shard load drops below 10% even on small clusters."],
                    ["Failure & Rebalancing Drills", "Trace what happens when Node B goes offline: only keys between A and B move to C. Practice computing replication preference lists while skipping co-located virtual tokens on the same physical host."],
                ],
            },
            {
                title: "Rate Limiting: Token Bucket vs Sliding Window",
                course: "Backend Engineering",
                pricePaise: 11900,
                format: "pdf",
                lifecycle: "published",
                likes: 3,
                hoursAgo: 8,
                description: "**API Protection.** Compare fixed windows, sliding logs, leaky buckets, and distributed Redis Lua rate limiters.\n\n- Burst tolerance vs strict smoothing\n- Atomic Redis Lua scripts\n- HTTP 429 & Retry-After headers",
                pages: [
                    ["Token Bucket Mechanics", "A token bucket refills at rate r up to capacity b. Requests consume 1 token; bursts up to b pass immediately while long-term throughput stays capped at r."],
                    ["Leaky Bucket Queuing", "A leaky bucket smooths spiky traffic into a constant egress rate. Compare memory usage and latency overhead when choosing between shaping and dropping."],
                    ["Fixed Window Boundary Spike", "A fixed 1-minute counter allows 2x traffic across a minute boundary (e.g. 00:59 and 01:00). Sliding window counters blend the previous and current bucket weights in O(1) space."],
                    ["Distributed Redis Implementation", "Store tokens and last-refill timestamp in a single Redis hash updated atomically via EVALSHA so concurrent API gateways never race on remaining quota."],
                    ["Production Edge Cases", "Handle clock skew across nodes, per-tenant tier overrides, fail-open vs fail-closed circuit breakers, and standard X-RateLimit-* response headers."],
                ],
            },
            {
                title: "Caching Strategies: Write-Through, Write-Back & Stampedes",
                course: "",
                pricePaise: 7900,
                format: "pdf",
                lifecycle: "published",
                likes: 2,
                hoursAgo: 12,
                description: "**Distributed Caching.** Practical patterns for Redis/Memcached hit ratio optimization, TTL jitter, and cache stampede defense.",
                pages: [
                    ["Cache-Aside vs Write-Through", "Cache-aside populates lazily on misses and handles arbitrary query shapes, while write-through keeps the cache synchronous with database writes at the cost of extra write latency."],
                    ["Preventing Cache Stampedes", "Combine single-flight request coalescing with randomized TTL jitter and probabilistic early expiration so thousands of concurrent readers never dogpile the primary database."],
                ],
            },
            {
                title: "Event-Driven Messaging with Kafka Partitions",
                course: "System Design",
                pricePaise: 8900,
                format: "docx",
                lifecycle: "published",
                likes: 2,
                hoursAgo: 15,
                description: "**Streaming Pipelines.** Partition ordering guarantees, consumer group rebalancing, and idempotent outbox delivery.",
                sample: "Partition keys guarantee per-entity ordering inside Kafka topics while consumer groups scale horizontally up to the partition count. Pair transactional outbox tables with idempotent consumers to achieve effectively-once processing.",
                pages: [
                    ["Partition Keys & Ordering", "Messages sharing the same partition key land on the same append-only log, preserving strict FIFO order per entity while allowing parallel consumption across partitions."],
                    ["Transactional Outbox Pattern", "Write domain state and outbox events inside the same database transaction, then relay uncommitted outbox rows reliably to the broker without dual-write anomalies."],
                ],
            },
            {
                title: "CAP Theorem, PACELC & Quorum Reads",
                course: "B.Tech Computer Science",
                pricePaise: 9900,
                format: "pdf",
                lifecycle: "verified",
                description: "**Consistency Models.** Linearizability vs eventual consistency, R + W > N quorums, and vector clocks.",
                pages: [
                    ["PACELC Beyond CAP", "CAP applies during network partitions, whereas PACELC captures normal-operation latency vs consistency trade-offs when no partition exists."],
                    ["Sloppy vs Strict Quorums", "With N replicas, choosing W + R > N guarantees read-your-writes overlap when nodes are reachable; hinted handoff trades strictness for write availability."],
                ],
            },
        ],
    },
    {
        name: "C++ STL & Competitive Coding Cheatsheets",
        description: "Compact high-yield reference sheets for C++20 STL containers, bitmask tricks, and complexity bounds.",
        pricePaise: 4900,
        listed: true,
        lifecycle: "published",
        likes: 3,
        shares: 2,
        hoursAgo: 18,
        notes: [
            {
                title: "C++20 Bitwise & Popcount Quick Card",
                course: "Competitive Programming",
                pricePaise: 100,
                format: "pdf",
                lifecycle: "published",
                likes: 2,
                hoursAgo: 18,
                description: "**Minimum Price Starter Sheet.** Single-page reference for `<bit>` utilities, Kernighan's trick, and subset enumeration.",
                pages: [
                    ["Standard <bit> Functions", "Use std::popcount, std::countl_zero, std::bit_width, and std::has_single_bit in C++20 for portable single-instruction bit manipulation. Iterate submasks of m with for (int s = m; s; s = (s - 1) & m)."],
                ],
            },
            {
                title: "Ordered Set, Policy-Based Tree & Fenwick Tree",
                course: "DSA Interview Prep",
                pricePaise: 2900,
                format: "pdf",
                lifecycle: "published",
                likes: 1,
                hoursAgo: 20,
                description: "**Range Queries & Order Statistics.** Implement Fenwick trees and GNU pbds order_of_key in under 15 lines.",
                pages: [
                    ["Binary Indexed Tree (Fenwick)", "Point updates and prefix sums run in O(log n) using lowbit(i) = i & -i. Build in O(n) by propagating each index i to i + (i & -i)."],
                    ["Policy-Based Order Statistic Tree", "tree<int, null_type, less<int>, rb_tree_tag, tree_order_statistics_node_update> supports find_by_order(k) and order_of_key(x) in O(log n)."],
                ],
            },
            {
                title: "Segment Tree Lazy Propagation Draft",
                course: "Competitive Programming",
                pricePaise: 2500,
                format: "pdf",
                lifecycle: "draft",
                description: "**Draft Outline.** Upcoming walkthrough covering range add/assign lazy tags and segment tree binary search.",
                pages: [
                    ["Placeholder", "Draft content"],
                ],
            },
        ],
    },
    {
        name: "GATE CS Complete Revision Cluster",
        description: "Multi-stage GATE Computer Science revision sheets spanning verified, pending, rejected, excerpt-only, and replacement-review notes.",
        pricePaise: 149900,
        listed: true,
        lifecycle: "published",
        likes: 4,
        shares: 3,
        hoursAgo: 24,
        notes: [
            {
                title: "Pipelining Hazards & CPI Calculations",
                course: "GATE CS 2027",
                pricePaise: 29900,
                format: "pdf",
                lifecycle: "published",
                likes: 3,
                hoursAgo: 24,
                description: "**Computer Organization.** Structural, data, and control hazards, forwarding paths, and speedup formulas with solved GATE PYQs.",
                pages: [
                    ["Classic 5-Stage RISC Pipeline", "Instruction Fetch, Decode, Execute, Memory, and Write-Back stages overlap execution. Ideal CPI approaches 1.0 before stall cycles."],
                    ["RAW Data Hazards & Forwarding", "EX-to-EX and MEM-to-EX bypass paths eliminate stalls for ALU dependencies; load-use dependencies still incur 1 stall cycle without scheduling."],
                    ["Branch Prediction & Penalties", "Delayed branches, 2-bit saturating predictors, and branch target buffers cut average control stall penalty per taken branch."],
                    ["Worked Numerical Drill", "Given 20% branches (60% taken, 2-cycle penalty) and 25% loads (40% followed by dependent ALU op), effective CPI = 1 + 0.2*0.6*2 + 0.25*0.4*1 = 1.34."],
                ],
            },
            {
                title: "Virtual Memory, TLB & Page Replacement (Excerpt Preview)",
                course: "GATE CS 2027",
                pricePaise: 24900,
                format: "pdf",
                lifecycle: "published",
                excerptOnly: true,
                likes: 1,
                hoursAgo: 28,
                description: "**Operating Systems Memory.** Multi-level page tables, TLB effective access time, and Belady's anomaly proofs.",
                sample: "Effective Memory Access Time (EMAT) with a TLB hit ratio h, TLB lookup time t, and RAM access time m is: EMAT = h*(t + m) + (1 - h)*(t + 2m) for single-level paging. Page-fault service time dominates RAM latency by orders of magnitude, so keeping fault rate p below 10^-6 is critical.",
                pages: [
                    ["Page Table Sizing & Multi-Level Split", "For a 48-bit virtual address and 4 KB pages (12-bit offset), a 4-level 9-9-9-9 table avoids allocating gigabytes of contiguous page table entries."],
                    ["TLB Effective Access Time", "Compute EMAT with separate instruction/data TLBs and inverted page tables."],
                    ["Belady's Anomaly & Stack Algorithms", "LRU and Optimal satisfy the inclusion property and never suffer Belady's anomaly, whereas FIFO can increase faults when given more frames."],
                ],
            },
            {
                title: "B+ Trees & Index Fanout Sizing",
                course: "GATE CS 2027",
                pricePaise: 19900,
                format: "pdf",
                lifecycle: "verified",
                description: "**DBMS Indexing.** Calculate order p and p_leaf from block size, key bytes, and record/block pointers.",
                pages: [
                    ["Internal vs Leaf Node Capacity", "An internal node of order p stores p block pointers and p - 1 search keys, maximizing tree fanout so 3–4 levels index millions of rows."],
                    ["Leaf Linked List Range Scans", "Leaf nodes hold data pointers plus a sibling pointer, turning range predicates BETWEEN a AND b into sequential block reads."],
                ],
            },
            {
                title: "Context-Free Grammars & Pumping Lemma",
                course: "GATE CS 2027",
                pricePaise: 19900,
                format: "pdf",
                lifecycle: "pending",
                description: "**Theory of Computation.** Closure properties of regular, CFL, and recursive languages with counterexamples.",
                pages: [
                    ["Chomsky Normal Form Conversion", "Eliminate epsilon, unit, and useless productions before converting terminals and long bodies into A -> BC or A -> a."],
                    ["Applying the CFL Pumping Lemma", "Pick string z = a^n b^n c^n and prove every split uvwxy with |vwx| <= n and |vx| >= 1 breaks balance when pumped."],
                ],
            },
            {
                title: "Dijkstra & Bellman-Ford Edge Cases",
                course: "GATE CS 2027",
                pricePaise: 19900,
                format: "pdf",
                lifecycle: "rejected",
                description: "**Graph Algorithms.** Negative weights, negative cycle detection, and priority-queue vs Fibonacci-heap bounds.",
                pages: [
                    ["Why Dijkstra Fails on Negative Edges", "Once a vertex is popped as minimum, Dijkstra assumes future paths cannot shorten it—an invariant broken by negative-weight edges."],
                    ["Bellman-Ford V-1 Relaxations", "Running a V-th relaxation pass detects any negative cycle reachable from the source in O(VE) time."],
                ],
            },
            {
                title: "TCP Congestion Control & AIMD Curves (Updated Edition)",
                course: "GATE CS 2027",
                pricePaise: 22900,
                format: "pdf",
                lifecycle: "replacement-pending",
                hoursAgo: 32,
                description: "**Computer Networks.** Slow start, congestion avoidance, fast retransmit, and BDP window sizing (new revision under review while buyers keep v1 access).",
                pages: [
                    ["Slow Start & ssthresh", "cwnd doubles per RTT during slow start until reaching ssthresh, then grows linearly by 1 MSS per RTT in congestion avoidance."],
                    ["3 Duplicate ACKs vs Timeout", "Fast recovery halves cwnd on 3 dup-ACKs (TCP Reno), whereas a retransmission timeout resets cwnd back to 1 MSS."],
                ],
            },
        ],
    },
    {
        name: "Linux Kernel & Shell Internals",
        description: "Practical notes on POSIX processes, virtual filesystem inodes, signals, and shell job control.",
        pricePaise: 19900,
        listed: true,
        lifecycle: "published",
        likes: 1,
        shares: 1,
        hoursAgo: 36,
        notes: [
            {
                title: "Fork, Exec, Copy-on-Write & Zombie Processes",
                course: "Operating Systems",
                pricePaise: 12900,
                format: "pdf",
                lifecycle: "published",
                likes: 1,
                hoursAgo: 36,
                description: "**Unix Process Lifecycle.** Deep dive into page-table CoW flags, waitpid reaping, and orphan adoption.",
                pages: [
                    ["Copy-on-Write Page Sharing", "fork() duplicates page table entries marked read-only; physical frames are copied lazily only when parent or child mutates a page."],
                    ["Execve & File Descriptor Inheritance", "execve() replaces the address space while preserving open descriptors lacking FD_CLOEXEC—the foundation of shell pipes."],
                    ["Reaping Zombies with SIGCHLD", "A terminated child remains in the process table until its parent calls waitpid(); catching SIGCHLD in a WNOHANG loop prevents leaks."],
                ],
            },
            {
                title: "Bash Redirections, FIFOs & Subshells",
                course: "Operating Systems",
                pricePaise: 9900,
                format: "doc",
                lifecycle: "uploaded",
                excerptOnly: true,
                description: "**Shell Mechanics.** Order of fd duplication (`2>&1`), named pipes, and process substitution `<(...)`.",
                sample: "Redirections are evaluated left-to-right: `cmd > out.log 2>&1` points fd 1 to out.log first, then aliases fd 2 to fd 1's open file description. Reversing the order leaves stderr attached to the terminal.",
                pages: [
                    ["Left-to-Right Descriptor Binding", "Order matters when combining stdout and stderr redirections in POSIX shells."],
                    ["Subshell Variable Scope", "Pipelines run stages in subshells, so variable assignments inside a right-hand while-read loop do not persist in the parent shell."],
                ],
            },
        ],
    },
    {
        name: "Computer Networks & TCP/IP Mastery",
        description: "Verified bundle ready to publish: covers subnetting, BGP routing, TLS 1.3 handshake, and HTTP/3 QUIC.",
        pricePaise: 24900,
        listed: true,
        lifecycle: "verified",
        likes: 2,
        shares: 0,
        hoursAgo: 42,
        notes: [
            {
                title: "CIDR Subnetting & Longest Prefix Match",
                course: "B.Tech Computer Science",
                pricePaise: 9900,
                format: "pdf",
                lifecycle: "published",
                likes: 1,
                hoursAgo: 42,
                description: "**IPv4 & IPv6 Addressing.** Fast VLSM allocation tables and trie-based forwarding lookups.",
                pages: [
                    ["VLSM Subnet Allocation", "Always allocate largest host blocks first, rounding requested hosts + 2 up to the next power of two so aligned prefixes never overlap."],
                    ["Longest Prefix Match Routing", "Routers pick the most specific matching route entry using binary or multibit prefix tries in hardware TCAM."],
                    ["NAT & Port Translation", "Understand SNAT/DNAT state tables, hairpinning, and why UDP hole punching works for peer-to-peer WebRTC."],
                ],
            },
            {
                title: "TLS 1.3 1-RTT Handshake & Forward Secrecy",
                course: "B.Tech Computer Science",
                pricePaise: 9900,
                format: "pdf",
                lifecycle: "published",
                hoursAgo: 48,
                description: "**Transport Security.** Ephemeral ECDHE key exchange, HKDF key schedule, and 0-RTT replay caveats.",
                pages: [
                    ["1-RTT Key Exchange", "ClientHello carries key_share guesses upfront, letting the server respond with ServerHello, encrypted extensions, certificate, and Finished in a single round trip."],
                    ["0-RTT Early Data Risks", "Early data lacks forward secrecy guarantees against replay attacks; restrict 0-RTT strictly to idempotent GET requests."],
                ],
            },
            {
                title: "QUIC Streams & Head-of-Line Elimination",
                course: "B.Tech Computer Science",
                pricePaise: 8900,
                format: "pdf",
                lifecycle: "verified",
                description: "**HTTP/3 Transport.** Multiplexed UDP streams, connection migration IDs, and independent loss recovery.",
                pages: [
                    ["Stream-Level Isolation", "Unlike TCP where one lost packet stalls every HTTP/2 stream, QUIC tracks stream offsets independently over encrypted UDP datagrams."],
                    ["Connection ID Migration", "Switching from Wi-Fi to cellular keeps the same 64-bit Connection ID so active downloads never tear down."],
                ],
            },
        ],
    },
    {
        name: "Compiler Design & Automata Theory",
        description: "Submitted folder bundle currently awaiting Orbix review: lexical analysis, LL(1)/LALR(1) parsing, and SSA optimization.",
        pricePaise: 21900,
        listed: true,
        lifecycle: "pending",
        shares: 1,
        hoursAgo: 54,
        notes: [
            {
                title: "Thompson Construction & DFA Minimization",
                course: "Theory of Computation",
                pricePaise: 8900,
                format: "pdf",
                lifecycle: "verified",
                description: "**Lexical Frontends.** Regex to epsilon-NFA, subset construction, and Hopcroft equivalence partitioning.",
                pages: [
                    ["Regex to Epsilon-NFA", "Build inductive NFA fragments for concatenation, alternation, and Kleene star with O(|r|) states."],
                    ["Myhill-Nerode & Hopcroft Minimization", "Split state partitions by distinguishing transitions until a fixed point yields the unique minimal DFA."],
                ],
            },
            {
                title: "FIRST, FOLLOW & LL(1) Table Construction",
                course: "Theory of Computation",
                pricePaise: 9900,
                format: "pdf",
                lifecycle: "published",
                hoursAgo: 54,
                description: "**Top-Down Parsing.** Left-recursion elimination, left factoring, and conflict resolution in predictive parsers.",
                pages: [
                    ["Computing FIRST and FOLLOW Sets", "Propagate nullable symbols carefully when computing FIRST(alpha) for multi-symbol productions and FOLLOW sets from right-hand neighbors."],
                    ["Eliminating Left Recursion", "Rewrite A -> A alpha | beta into A -> beta A' and A' -> alpha A' | epsilon to unlock recursive-descent parsing."],
                ],
            },
            {
                title: "SSA Form & Dominance Frontiers",
                course: "Compilers",
                pricePaise: 7900,
                format: "pdf",
                lifecycle: "pending",
                description: "**IR Optimization.** Static Single Assignment phi-node placement, constant propagation, and dead-code elimination.",
                pages: [
                    ["Why SSA Simplifies Dataflow", "Each variable has exactly one static definition, turning sparse constant propagation and value numbering into clean graph passes."],
                    ["Computing Dominance Frontiers", "Insert phi functions at the iterated dominance frontier DF+(defs(v)) where distinct control-flow paths merge."],
                ],
            },
        ],
    },
    {
        name: "Cloud Computing & Kubernetes Patterns",
        description: "Listed folder whose bundle review needs updates: covers Kubernetes scheduling, Helm charts, and observability.",
        pricePaise: 34900,
        listed: true,
        lifecycle: "rejected",
        hoursAgo: 60,
        notes: [
            {
                title: "Kubernetes Pod Scheduling, Taints & Affinity",
                course: "Cloud Native Engineering",
                pricePaise: 14900,
                format: "pdf",
                lifecycle: "verified",
                description: "**Cluster Scheduling.** Understand kube-scheduler filtering/scoring, nodeAffinity, podAntiAffinity, and PodDisruptionBudgets.",
                pages: [
                    ["Filtering & Scoring Phases", "kube-scheduler eliminates infeasible nodes via predicates (resource requests, taints) then ranks survivors by spread and bin-packing weights."],
                    ["PodDisruptionBudgets", "Specify minAvailable or maxUnavailable so voluntary node drains never drop below quorum."],
                ],
            },
            {
                title: "Control Loops, Informers & Custom Operators",
                course: "Cloud Native Engineering",
                pricePaise: 12900,
                format: "pdf",
                lifecycle: "rejected",
                description: "**Kubernetes Internals.** Level-triggered reconciliation loops, SharedInformer caches, and workqueue rate limiting.",
                pages: [
                    ["Level-Triggered Reconciliation", "Controllers observe desired spec vs live status continuously so missed edge events still converge safely."],
                    ["Informer Reflector & DeltaFIFO", "Watch streams update a local thread-safe indexer cache and enqueue object keys into a deduplicating workqueue."],
                ],
            },
            {
                title: "Service Mesh mTLS & Envoy Filters Draft",
                course: "Cloud Native Engineering",
                pricePaise: 11900,
                format: "pdf",
                lifecycle: "draft",
                description: "**Draft Plan.** Notes in progress for sidecar traffic splitting, circuit breaking, and SPIFFE identities.",
                pages: [["Draft", "Draft placeholder"]],
            },
        ],
    },
    {
        name: "Discrete Mathematics & Graph Theory",
        description: "Individual-notes-only subject folder (no bundle pricing): combinatorics, recurrences, planar graphs, and lattices.",
        pricePaise: null,
        listed: true,
        lifecycle: "draft",
        likes: 2,
        shares: 2,
        hoursAgo: 70,
        notes: [
            {
                title: "Generating Functions & Recurrence Relations",
                course: "Mathematics",
                pricePaise: 7900,
                format: "pdf",
                lifecycle: "published",
                likes: 2,
                hoursAgo: 70,
                description: "**Combinatorics.** Solve linear and non-homogeneous recurrences plus Catalan counts with ordinary generating functions.",
                pages: [
                    ["Ordinary Generating Functions", "Encode sequence (a_n) as sum a_n x^n so shifts multiply by x and convolutions become polynomial products."],
                    ["Partial Fractions & Closed Forms", "Decompose rational generating functions into geometric series terms to extract exact n-th coefficients."],
                    ["Catalan Number Applications", "Count balanced parentheses, full binary trees, and triangulations of convex polygons via C_n = (1/(n+1)) * C(2n, n)."],
                ],
            },
            {
                title: "Euler Formula, Planarity & Graph Coloring",
                course: "Mathematics",
                pricePaise: 6900,
                format: "pdf",
                lifecycle: "published",
                likes: 1,
                hoursAgo: 74,
                description: "**Graph Theory.** Prove K5 and K3,3 non-planarity using v - e + f = 2 and chromatic polynomial shortcuts.",
                pages: [
                    ["Euler Characteristic on Connected Planar Graphs", "For any connected planar embedding, v - e + f = 2 implies e <= 3v - 6 (and e <= 2v - 4 when triangle-free)."],
                    ["Kuratowski Characterization", "A finite graph is planar iff it contains no subgraph homeomorphic to K5 or K3,3."],
                ],
            },
            {
                title: "Posets, Hasse Diagrams & Boolean Lattices",
                course: "Mathematics",
                pricePaise: 8900,
                format: "pdf",
                lifecycle: "published",
                hoursAgo: 78,
                description: "**Order Theory.** Partial orders, maximal/minimal elements, meets, joins, and distributive lattice identities.",
                pages: [
                    ["Constructing Hasse Diagrams", "Drop reflexive self-loops and transitive edges from a poset digraph, ordering elements bottom-to-top by cover relations."],
                    ["Lattices & Complemented Elements", "A poset is a lattice when every pair (a, b) has both a least upper bound (join) and greatest lower bound (meet)."],
                    ["Stone Representation Intuition", "Every finite Boolean algebra is isomorphic to the power set lattice P(S) ordered by subset inclusion."],
                    ["Practice Problems", "Check whether divisibility on {1, 2, 3, 4, 6, 12} forms a lattice and identify its atoms."],
                ],
            },
        ],
    },
    {
        name: "Cybersecurity & Cryptography Lab",
        description: "Listed individual-notes folder whose listings are all currently in draft, uploaded, pending, or rejected stages (0 published yet).",
        pricePaise: null,
        listed: true,
        lifecycle: "draft",
        notes: [
            {
                title: "OWASP Top 10 & CSRF Defense Checklist",
                course: "AppSec",
                pricePaise: 9900,
                format: "pdf",
                lifecycle: "draft",
                description: "**Web Security Draft.** Practical mitigation patterns for broken access control, SSRF, and SameSite cookies.",
                pages: [["Draft", "Draft placeholder"]],
            },
            {
                title: "AES-GCM Authenticated Encryption Walk-Through",
                course: "Applied Cryptography",
                pricePaise: 10900,
                format: "pdf",
                lifecycle: "uploaded",
                description: "**AEAD Modes.** Counter mode encryption combined with GHASH authentication tags and nonce uniqueness rules.",
                pages: [
                    ["Why Nonce Reuse Breaks GCM", "Reusing a 96-bit IV with the same key leaks the XOR of plaintexts and exposes the GHASH authentication key H."],
                    ["Associated Data Binding", "Authenticate unencrypted headers (AAD) alongside ciphertext so attackers cannot tamper with routing metadata."],
                ],
            },
            {
                title: "RSA Padding, OAEP & Signature Pitfalls",
                course: "Applied Cryptography",
                pricePaise: 11900,
                format: "pdf",
                lifecycle: "pending",
                description: "**Asymmetric Crypto.** Why textbook RSA is insecure and how OAEP / PSS prevent chosen-ciphertext attacks.",
                pages: [
                    ["Bleichenbacher & Textbook Attacks", "Deterministic RSA fails semantic security; always use randomized OAEP padding for encryption and PSS for signatures."],
                    ["Small Exponent Pitfalls", "Sending the same message to e recipients with small e=3 allows cube-root recovery via Chinese Remainder Theorem."],
                ],
            },
            {
                title: "JWT Algorithm Confusion & Key Rotation",
                course: "AppSec",
                pricePaise: 12900,
                format: "pdf",
                lifecycle: "rejected",
                description: "**Token Security.** Hardening JWKS verification, kid header validation, and short-lived refresh rotation.",
                pages: [
                    ["Pinned Algorithm Verification", "Never trust the unverified JWT alg header alone; enforce asymmetric RS256/EdDSA explicitly in verifier options."],
                    ["Refresh Token Reuse Detection", "Store hashed refresh token families and revoke the entire family immediately if a rotated token is replayed."],
                ],
            },
        ],
    },
    {
        name: "Quantum Computing Foundations",
        description: "Listed empty subject folder with bundle pricing configured, awaiting its first study notes.",
        pricePaise: 19900,
        listed: true,
        lifecycle: "draft",
        notes: [],
    },

    // =========================================================================
    // GROUP B: UNLISTED FOLDERS (is_listed = false) — Folders 11 to 20
    // =========================================================================
    {
        name: "Robotics & Embedded C Notes",
        description: "",
        pricePaise: null,
        listed: false,
        lifecycle: "draft",
        notes: [],
    },
    {
        name: "Microprocessors & 8086 Assembly",
        description: "Unlisted empty folder pre-configured with bundle pricing for upcoming lab handouts and interrupt timing charts.",
        pricePaise: 14900,
        listed: false,
        lifecycle: "draft",
        notes: [],
    },
    {
        name: "Software Engineering & UML Design",
        description: "Unlisted folder containing metadata-only draft notes before document upload.",
        pricePaise: 12900,
        listed: false,
        lifecycle: "draft",
        notes: [
            {
                title: "SOLID Principles & Refactoring Smells",
                course: "B.Tech Computer Science",
                pricePaise: 5900,
                format: "pdf",
                lifecycle: "draft",
                description: "**Object-Oriented Design.** Practical Java/TypeScript examples illustrating Dependency Inversion and Liskov substitution.",
                pages: [["Draft", "Draft placeholder"]],
            },
            {
                title: "UML Sequence, State & Component Diagrams",
                course: "B.Tech Computer Science",
                pricePaise: 6900,
                format: "pdf",
                lifecycle: "draft",
                description: "**System Modeling.** Notation guide for asynchronous messages, lifelines, guard conditions, and swimlanes.",
                pages: [["Draft", "Draft placeholder"]],
            },
            {
                title: "Test Pyramid, Mocks & Property-Based Tests",
                course: "",
                pricePaise: 7900,
                format: "pdf",
                lifecycle: "draft",
                description: "**Quality Engineering.** Choosing between fakes, stubs, integration containers, and fuzz invariants.",
                pages: [["Draft", "Draft placeholder"]],
            },
        ],
    },
    {
        name: "Frontend Architecture & React Patterns",
        description: "Unlisted individual-notes workspace with uploaded PDF and DOCX documents not yet submitted for verification.",
        pricePaise: null,
        listed: false,
        lifecycle: "draft",
        notes: [
            {
                title: "React Rendering, Reconciliation & Keys",
                course: "Web Development",
                pricePaise: 8900,
                format: "pdf",
                lifecycle: "uploaded",
                description: "**React Internals.** Fiber commit phases, referential stability, and why array indices break stateful lists.",
                pages: [
                    ["Render vs Commit Phase", "React computes fiber diffs purely during render, then mutates the DOM and runs layout effects synchronously in commit."],
                    ["State Preservation & Keys", "Changing a component's key forces unmount/remount, resetting internal state cleanly without imperative cleanup effects."],
                    ["When Memoization Actually Helps", "Profile flamegraphs first; moving state down and passing children as props often beats scattered useMemo wrappers."],
                ],
            },
            {
                title: "Core Web Vitals: LCP, INP & CLS Playbook",
                course: "Web Development",
                pricePaise: 7900,
                format: "pdf",
                lifecycle: "uploaded",
                description: "**Web Performance.** Preload critical hero assets, yield long tasks, and reserve aspect-ratio boxes.",
                pages: [
                    ["Optimizing INP Under 200ms", "Break up heavy event handlers with scheduler.yield() or micro-chunks so browser paint frames are never blocked."],
                    ["Zero Layout Shift (CLS)", "Always include explicit width/height or aspect-ratio CSS on images, embeds, and async skeleton slots."],
                ],
            },
            {
                title: "Accessible Modals, Focus Traps & ARIA Roles",
                course: "Web Development",
                pricePaise: 9900,
                format: "docx",
                lifecycle: "uploaded",
                excerptOnly: true,
                description: "**Web Accessibility.** Native `<dialog>` top-layer behavior, Escape dismissal, and focus restoration.",
                sample: "Using native HTML <dialog>.showModal() provides built-in top-layer stacking, inert background handling, and Escape key cancellation. Always restore focus to the triggering control when the dialog closes.",
                pages: [
                    ["Native Top-Layer Dialogs", "Prefer native <dialog> over portal z-index hacks to get browser-managed backdrop and inertness."],
                    ["Keyboard Navigation Contracts", "Ensure roving tabindex for toolbars/tabs and clear :focus-visible rings with sufficient contrast."],
                ],
            },
        ],
    },
    {
        name: "Artificial Intelligence & Search Heuristics",
        description: "Unlisted folder with notes currently queued in Orbix verification (folder itself still in draft).",
        pricePaise: 25900,
        listed: false,
        lifecycle: "draft",
        notes: [
            {
                title: "A* Search, Admissibility & Consistency",
                course: "AI & ML",
                pricePaise: 10900,
                format: "pdf",
                lifecycle: "pending",
                description: "**Informed Search.** Prove A* optimality under admissible heuristics and monotonic triangle inequality.",
                pages: [
                    ["Admissible vs Consistent Heuristics", "Every consistent heuristic h(n) <= c(n, a, n') + h(n') is automatically admissible and avoids re-expanding closed nodes."],
                    ["Weighted A* & Anytime Variants", "Scaling h by w > 1 trades bounded suboptimality for dramatic expansion speedups in large grid maps."],
                ],
            },
            {
                title: "Minimax, Alpha-Beta Pruning & MCTS",
                course: "AI & ML",
                pricePaise: 12900,
                format: "pdf",
                lifecycle: "pending",
                description: "**Adversarial Search.** Move ordering heuristics, killer moves, and UCB1 exploration in Monte Carlo Tree Search.",
                pages: [
                    ["Alpha-Beta Cutoff Bounds", "Prune subtrees whenever beta <= alpha; optimal move ordering reduces effective branching factor from b to sqrt(b)."],
                    ["Iterative Deepening & Transposition Tables", "Cache evaluated board states by Zobrist hash to reuse deeper bounds across iterative depth passes."],
                    ["Monte Carlo Tree Search", "Balance UCB1 exploitation and exploration across selection, expansion, rollout, and backpropagation phases."],
                ],
            },
            {
                title: "Constraint Satisfaction & Arc Consistency",
                course: "AI & ML",
                pricePaise: 8900,
                format: "pdf",
                lifecycle: "draft",
                description: "**CSP Solvers Draft.** AC-3 propagation, MRV variable ordering, and forward checking.",
                pages: [["Draft", "Draft placeholder"]],
            },
        ],
    },
    {
        name: "Deep Learning & Neural Networks",
        description: "Unlisted bundle currently submitted for Orbix folder verification, containing verified and pending notes.",
        pricePaise: 39900,
        listed: false,
        lifecycle: "pending",
        notes: [
            {
                title: "Backpropagation, Jacobians & Gradient Clipping",
                course: "M.Tech AI & ML",
                pricePaise: 14900,
                format: "pdf",
                lifecycle: "verified",
                description: "**Optimization Fundamentals.** Reverse-mode autodiff, vanishing gradients, residual skips, and AdamW decoupled weight decay.",
                pages: [
                    ["Reverse-Mode Autodiff Graph", "Propagate vector-Jacobian products backward in one pass regardless of parameter count—the backbone of PyTorch autograd."],
                    ["Residual Connections & LayerNorm", "Skip pathways keep gradient norms near 1.0 across dozens of blocks; pre-norm stabilizes early transformer training."],
                    ["AdamW & Cosine Schedules", "Decouple L2 decay from adaptive moment scaling and warm up learning rates linearly before cosine decay."],
                ],
            },
            {
                title: "Multi-Head Self-Attention & KV Caching",
                course: "M.Tech AI & ML",
                pricePaise: 12900,
                format: "pdf",
                lifecycle: "verified",
                description: "**Transformers.** Scaled dot-product attention, RoPE positional encodings, and autoregressive KV cache memory math.",
                pages: [
                    ["Scaled Dot-Product Attention", "Dividing QK^T by sqrt(d_k) keeps softmax inputs out of saturation zones as head dimension grows."],
                    ["KV Cache Arithmetic", "Compute memory per token across layers, GQA/MQA heads, and bf16 precision for LLM serving."],
                ],
            },
            {
                title: "FlashAttention Tiling & Memory Hierarchy",
                course: "M.Tech AI & ML",
                pricePaise: 13900,
                format: "pdf",
                lifecycle: "pending",
                description: "**GPU Kernels.** IO-aware online softmax tiling inside SRAM without materializing N x N attention matrices in HBM.",
                pages: [
                    ["HBM vs SRAM Bottlenecks", "Standard attention is memory-bandwidth bound on O(N^2) intermediate matrices; tiling keeps activations in fast on-chip SRAM."],
                    ["Online Softmax Rescaling", "Maintain running block max and exponential sum across tiles to compute exact attention outputs in a single fused kernel."],
                ],
            },
        ],
    },
    {
        name: "Big Data & Apache Spark Pipelines",
        description: "Unlisted bundle whose folder verification was rejected for editorial polish before listing.",
        pricePaise: 29900,
        listed: false,
        lifecycle: "rejected",
        notes: [
            {
                title: "Spark Catalyst Optimizer & Narrow vs Wide Stages",
                course: "Data Engineering",
                pricePaise: 11900,
                format: "pdf",
                lifecycle: "verified",
                description: "**Distributed Execution.** Logical-to-physical query plans, shuffle stage boundaries, and Tungsten memory layouts.",
                pages: [
                    ["Shuffle Boundaries", "map/filter stay inside narrow pipelined stages, while groupByKey/repartition trigger wide network shuffles across executors."],
                    ["Adaptive Query Execution", "AQE dynamically coalesces post-shuffle partitions and switches sort-merge joins to broadcast joins at runtime."],
                ],
            },
            {
                title: "Skewed Joins & Salting Techniques",
                course: "Data Engineering",
                pricePaise: 10900,
                format: "pdf",
                lifecycle: "rejected",
                description: "**Handling Hot Keys.** Detect straggler tasks in Spark UI and apply deterministic key salting.",
                pages: [
                    ["Diagnosing Partition Skew", "When 99% of tasks finish in 5s and one task runs 40 minutes, inspect shuffle read records per task."],
                    ["Salted Broadcast & Join Patterns", "Append a random bucket 0..k-1 to the skewed key while replicating the smaller dimension table k times."],
                ],
            },
            {
                title: "Parquet Columnar Compression Cheatsheet",
                course: "Data Engineering",
                pricePaise: 9900,
                format: "pdf",
                lifecycle: "uploaded",
                description: "**Storage Formats.** Row groups, dictionary encoding, RLE bit-packing, and min/max predicate pushdown.",
                pages: [
                    ["Row Groups & Page Statistics", "Footer min/max stats let query engines skip entire Parquet row groups without decompressing data pages."],
                ],
            },
        ],
    },
    {
        name: "Distributed Databases & Raft Consensus",
        description: "Unlisted folder that is already Orbix-verified and ready to move public and publish anytime.",
        pricePaise: 49900,
        listed: false,
        lifecycle: "verified",
        notes: [
            {
                title: "Raft Leader Election & Log Replication",
                course: "Distributed Systems",
                pricePaise: 17900,
                format: "pdf",
                lifecycle: "verified",
                description: "**Consensus Protocols.** Term numbers, RequestVote restrictions, commitIndex safety, and log matching invariants.",
                pages: [
                    ["Leader Election Safety", "Randomized election timeouts (150–300ms) split ties; RequestVote rejects candidates whose log is less up-to-date than the voter."],
                    ["Commitment Rule for Current Term", "A leader only advances commitIndex once an entry from its current term is replicated on a majority."],
                    ["Linearizable Reads via ReadIndex", "Avoid stale reads from partitioned leaders by confirming majority leadership via ReadIndex heartbeat round."],
                ],
            },
            {
                title: "LSM Trees, SSTables & Compaction Amplification",
                course: "Distributed Systems",
                pricePaise: 15900,
                format: "pdf",
                lifecycle: "verified",
                description: "**Storage Engines.** Memtables, WAL durability, Bloom filters, and leveled vs size-tiered compaction.",
                pages: [
                    ["Write Path & WAL", "Append mutations sequentially to the Write-Ahead Log and insert into an in-memory skip-list MemTable for high write throughput."],
                    ["Leveled vs Tiered Compaction", "Leveled compaction (RocksDB) minimizes space and point-read amplification, while tiered compaction minimizes write amplification."],
                ],
            },
            {
                title: "Two-Phase Commit & Spanner TrueTime",
                course: "Distributed Systems",
                pricePaise: 14900,
                format: "docx",
                lifecycle: "verified",
                excerptOnly: true,
                description: "**Distributed Transactions.** Blocking coordinators in 2PC, Paxos-backed participants, and bounded clock uncertainty.",
                sample: "Classic 2PC blocks if the coordinator crashes after participants vote YES. Wrapping both coordinator and shard state inside Paxos/Raft groups eliminates single-machine coordinator blocking, while TrueTime wait intervals preserve external consistency.",
                pages: [
                    ["Coordinator Blocking Problem", "Participants holding locks after Phase 1 cannot safely abort or commit unilaterally until the coordinator recovers."],
                    ["Commit Wait & External Consistency", "Waiting out bounded clock uncertainty guarantees T2's commit timestamp strictly exceeds T1's when T2 starts after T1 finishes."],
                ],
            },
        ],
    },
    {
        name: "SQL Query Optimization & Indexing",
        description: "Previously published bundle temporarily taken offline (unlisted after publication) while adding new PostgreSQL 17 material.",
        pricePaise: 17900,
        listed: false,
        lifecycle: "unpublished-after-publish",
        likes: 2,
        shares: 1,
        hoursAgo: 96,
        notes: [
            {
                title: "PostgreSQL EXPLAIN ANALYZE Reading Guide",
                course: "Database Engineering",
                pricePaise: 7900,
                format: "pdf",
                lifecycle: "published",
                likes: 2,
                hoursAgo: 96,
                description: "**Query Tuning.** Interpret Buffers shared hit/read, Hash Join vs Nested Loop, and row estimate mismatches.",
                pages: [
                    ["Reading Plan Nodes Bottom-Up", "Actual time reports milliseconds per loop; multiply by loops count to spot inner-side Nested Loop bottlenecks."],
                    ["Estimated vs Actual Row Counts", "Order-of-magnitude row estimation errors indicate stale ANALYZE stats or correlated columns needing extended statistics."],
                ],
            },
            {
                title: "Composite B-Tree Indexes & Covering INCLUDE",
                course: "Database Engineering",
                pricePaise: 8900,
                format: "pdf",
                lifecycle: "published",
                likes: 1,
                hoursAgo: 100,
                description: "**Index Design.** Equality-then-range column order, index-only scans, and partial/GIN indexes.",
                pages: [
                    ["Equality Before Range Columns", "Index (tenant_id, created_at DESC) serves WHERE tenant_id = $1 AND created_at > $2 cleanly without a trailing sort."],
                    ["Index-Only Scans & Visibility Maps", "Use INCLUDE (payload_col) to satisfy projections straight from index leaf pages when visibility map bits are set."],
                ],
            },
            {
                title: "VACUUM, MVCC Tuples & XID Wraparound",
                course: "Database Engineering",
                pricePaise: 6900,
                format: "pdf",
                lifecycle: "verified",
                description: "**Postgres Internals.** Dead tuple bloat, HOT updates, autovacuum cost limits, and transaction ID freezing.",
                pages: [
                    ["Heap-Only Tuple (HOT) Updates", "When an UPDATE touches only unindexed columns and free space exists on the same page, PostgreSQL skips index writes."],
                    ["Autovacuum & Wraparound Freeze", "Tune autovacuum_vacuum_scale_factor per large table so dead tuples and XID age never spike abruptly."],
                ],
            },
        ],
    },
    {
        name: "Full Stack TypeScript & PostgreSQL Mastery",
        description: "Comprehensive unlisted high-tier cluster (₹2,499 bundle) mixing draft, uploaded, pending, rejected, and verified notes.",
        pricePaise: 249900,
        listed: false,
        lifecycle: "draft",
        notes: [
            {
                title: "TypeScript Discriminated Unions & Branded Types",
                course: "Full Stack Engineering",
                pricePaise: 49900,
                format: "pdf",
                lifecycle: "draft",
                description: "**Type Safety Draft.** Exhaustive never checks, nominal ID branding, and strict API boundary parsing.",
                pages: [["Draft", "Draft placeholder"]],
            },
            {
                title: "Express Security: CSRF, Cookies & Rate Limits",
                course: "Full Stack Engineering",
                pricePaise: 54900,
                format: "pdf",
                lifecycle: "uploaded",
                description: "**Backend Security.** Cookie hardening, Redis sliding-window limiters, and constant-time HMAC validation.",
                pages: [
                    ["SameSite & HttpOnly Defense", "Pair HttpOnly, Secure, SameSite=Lax cookies with custom header checks on state-changing routes."],
                    ["Atomic Redis Rate Limiting", "Use sliding windows or Lua token buckets so concurrent requests cannot race past quota thresholds."],
                ],
            },
            {
                title: "PostgreSQL Row-Level Locking & Advisory Locks",
                course: "Full Stack Engineering",
                pricePaise: 59900,
                format: "pdf",
                lifecycle: "pending",
                description: "**Concurrency Control.** FOR UPDATE SKIP LOCKED job queues, deadlock ordering, and pg_advisory_xact_lock.",
                pages: [
                    ["Job Queues with SKIP LOCKED", "Workers dequeue pending rows cleanly without blocking each other via SELECT ... FOR UPDATE SKIP LOCKED LIMIT 1."],
                    ["Preventing Deadlocks", "Lock parent and child resources in a consistent canonical order and keep network calls outside open transactions."],
                    ["Advisory Transaction Locks", "Serialize per-tenant or per-order workflows via pg_advisory_xact_lock(hashtextextended(key, 0))."],
                ],
            },
            {
                title: "Zero-Downtime Schema Migrations Playbook",
                course: "Full Stack Engineering",
                pricePaise: 54900,
                format: "doc",
                lifecycle: "rejected",
                excerptOnly: true,
                description: "**Production Migrations.** Expand-and-contract patterns, CONCURRENTLY index builds, and lock_timeout guards.",
                sample: "Always set lock_timeout = '2s' before DDL on hot tables so waiting ALTER TABLE statements never queue behind long reads and block traffic. Build new indexes with CREATE INDEX CONCURRENTLY and validate constraints using NOT VALID followed by VALIDATE CONSTRAINT.",
                pages: [
                    ["Expand & Contract Phases", "Deploy backward-compatible additive columns first, backfill in batches, switch reads/writes, and drop legacy columns last."],
                    ["Safe Index & Constraint Rollout", "Use CREATE INDEX CONCURRENTLY and NOT VALID check constraints to avoid AccessExclusive locks on live traffic."],
                ],
            },
            {
                title: "End-to-End Observability & Structured Logging",
                course: "Full Stack Engineering",
                pricePaise: 64900,
                format: "pdf",
                lifecycle: "verified",
                description: "**Production Telemetry.** Correlation IDs, p95/p99 latency histograms, PII scrubbing, and health readiness probes.",
                pages: [
                    ["Structured JSON Event Logs", "Emit single-line JSON logs with requestId, route, status, and durationMs while redacting tokens and PII fields."],
                    ["Liveness vs Readiness Probes", "Liveness checks process responsiveness; readiness verifies PostgreSQL and Redis connectivity before receiving load balancer traffic."],
                    ["Tail Latency & Connection Pools", "Monitor pg pool waitingCount alongside DB query p95 to spot saturation before timeouts cascade."],
                    ["Graceful Shutdown Drain", "Stop accepting new HTTP requests on SIGTERM, wait for active transactions, then close pool and Redis connections cleanly."],
                ],
            },
        ],
    },
];

async function makePdf(courseLabel: string, title: string, pages: StudyPage[]): Promise<Buffer> {
    const pdf = await PDFDocument.create();
    pdf.setTitle(title);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

    for (const [index, [heading, body]] of pages.entries()) {
        const page = pdf.addPage([595, 842]);
        page.drawRectangle({ x: 0, y: 0, width: 595, height: 842, color: rgb(0.996, 0.988, 0.965) });
        page.drawRectangle({ x: 0, y: 830, width: 595, height: 12, color: rgb(0.635, 1, 0.525) });
        page.drawText(courseLabel || "Orbix Study Notes", { x: 48, y: 774, size: 12, font, color: rgb(0.25, 0.25, 0.25) });
        page.drawText(title, { x: 48, y: 722, size: 21, font: bold, maxWidth: 499, lineHeight: 27, color: rgb(0.06, 0.06, 0.06) });
        page.drawLine({ start: { x: 48, y: 668 }, end: { x: 547, y: 668 }, color: rgb(0.76, 0.78, 0.74) });
        page.drawText(heading, { x: 48, y: 620, size: 16, font: bold, maxWidth: 499, color: rgb(0.08, 0.08, 0.08) });
        page.drawText(body, { x: 48, y: 582, size: 13.5, font, maxWidth: 499, lineHeight: 22, color: rgb(0.15, 0.15, 0.15) });
        page.drawText(`Orbix Creator Cluster Seed                                      Page ${index + 1} of ${pages.length}`, {
            x: 48,
            y: 44,
            size: 10,
            font,
            color: rgb(0.35, 0.35, 0.35),
        });
    }
    return Buffer.from(await pdf.save());
}

function makeWordDocument(title: string, pages: StudyPage[], format: "doc" | "docx"): Buffer {
    const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const sections = pages.map(([heading, body]) => `<h2>${escape(heading)}</h2><p>${escape(body)}</p>`).join("");
    const result = spawnSync("textutil", ["-convert", format, "-stdin", "-stdout", "-format", "html"], {
        input: `<html><meta charset="UTF-8"><body><h1>${escape(title)}</h1>${sections}</body></html>`,
    });
    if (result.status !== 0 || !result.stdout?.length) {
        throw new Error(`Failed generating ${format.toUpperCase()} document via macOS textutil.`);
    }
    return result.stdout;
}

interface PreparedSource {
    source: Buffer;
    format: NoteFormat;
    pageCount: number;
    pages: Buffer[];
}

async function prepareDocuments(): Promise<Map<number, PreparedSource>> {
    const prepared = new Map<number, PreparedSource>();
    let globalNoteIndex = 0;

    for (const folder of seedFolders) {
        for (const note of folder.notes) {
            globalNoteIndex += 1;
            if (note.lifecycle === "draft") continue;

            const pdfBuffer = await makePdf(note.course || folder.name, note.title, note.pages);
            const pdfRendered = await prepareNoteUpload(pdfBuffer, "pdf");
            const source = note.format === "pdf"
                ? pdfBuffer
                : makeWordDocument(note.title, note.pages, note.format);

            prepared.set(globalNoteIndex, {
                source,
                format: note.format,
                pageCount: pdfRendered.pageCount,
                pages: note.excerptOnly ? [] : pdfRendered.pages,
            });
        }
    }
    return prepared;
}

function validateSeedSpec() {
    if (seedFolders.length !== 20) {
        throw new Error(`Expected exactly 20 folders, got ${seedFolders.length}.`);
    }
    const keys = new Set<string>();
    let totalNotes = 0;
    for (const folder of seedFolders) {
        if (folder.name.length < 2 || folder.name.length > 80) {
            throw new Error(`Folder name out of bounds: ${folder.name}`);
        }
        if (folder.description.length > 300) {
            throw new Error(`Folder description exceeds DB 300-char limit (${folder.description.length}): ${folder.name}`);
        }
        const key = noteFolderKey(folder.name);
        if (keys.has(key)) throw new Error(`Duplicate folder key: ${key}`);
        keys.add(key);

        for (const note of folder.notes) {
            totalNotes += 1;
            if (note.title.length < 3 || note.title.length > 120) {
                throw new Error(`Note title out of bounds: ${note.title}`);
            }
            if (note.description.length < 20 || note.description.length > 2000) {
                throw new Error(`Note description out of bounds: ${note.title}`);
            }
            if (note.pricePaise < 100 || note.pricePaise > 1_000_000) {
                throw new Error(`Note price out of bounds: ${note.title}`);
            }
        }
    }
    return { folderCount: seedFolders.length, totalNotes };
}

async function seedNoteLifecycle(
    client: PoolClient,
    owner: string,
    id: string,
    folderName: string,
    note: NoteSeedSpec,
    prepared: PreparedSource | undefined,
    notesService: typeof import("../src/services/educators/notes.js"),
) {
    const { createNote, storeNoteSource, changeNoteStatus, readNoteDetails } = notesService;
    const listing = await createNote(client, owner, id, readNoteDetails({
        title: note.title,
        subject: folderName,
        course: note.course,
        description: note.description,
        sample: note.sample ?? note.pages[0]?.[1] ?? "",
        pricePaise: note.pricePaise,
    }));

    if (note.lifecycle === "draft" || !prepared) return;

    const uploaded = await storeNoteSource(
        client,
        owner,
        id,
        listing.revision,
        prepared.source,
        prepared.format,
        prepared.pages,
        prepared.pageCount,
    );
    if (!uploaded) throw new Error(`Failed storing source for ${note.title}`);
    if (note.lifecycle === "uploaded") return;

    await changeNoteStatus(client, owner, id, uploaded.revision, "request-verification", false);
    if (note.lifecycle === "pending") return;

    if (note.lifecycle === "rejected") {
        await client.query(
            `UPDATE public.educator_notes
             SET verification_requested_at = NULL,
                 verification_rejected_at = now()
             WHERE id = $1 AND educator_id = $2`,
            [id, owner],
        );
        return;
    }

    const { rows: [verifiedRow] } = await client.query<{ revision: number }>(
        `UPDATE public.educator_notes
         SET verified = true
         WHERE id = $1 AND educator_id = $2
         RETURNING revision`,
        [id, owner],
    );
    if (note.lifecycle === "verified") return;

    const published = await changeNoteStatus(client, owner, id, verifiedRow!.revision, "publish", true);
    if (!published) throw new Error(`Failed publishing note ${note.title}`);

    if (note.hoursAgo) {
        await client.query(
            `UPDATE public.educator_notes
             SET first_published_at = now() - make_interval(hours => $3::integer),
                 rights_confirmed_at = now() - make_interval(hours => $3::integer)
             WHERE id = $1 AND educator_id = $2`,
            [id, owner, note.hoursAgo],
        );
    }

    if (note.lifecycle === "published") return;

    if (note.lifecycle === "unpublished-after-publish") {
        await changeNoteStatus(client, owner, id, published.revision, "unlist", false);
        return;
    }

    if (note.lifecycle === "replacement-pending") {
        // Upload a revised PDF; trigger saves original bytes in educator_note_approved_sources and resets to unlisted.
        const revisedPdf = await makePdf(note.course || folderName, `${note.title} (v2 Revision)`, note.pages);
        const revisedRendered = await prepareNoteUpload(revisedPdf, "pdf");
        const replaced = await storeNoteSource(
            client,
            owner,
            id,
            published.revision,
            revisedPdf,
            "pdf",
            revisedRendered.pages,
            revisedRendered.pageCount,
        );
        if (!replaced) throw new Error(`Failed replacing source for ${note.title}`);
        await changeNoteStatus(client, owner, id, replaced.revision, "request-verification", false);
    }
}

async function seedFolderLifecycle(
    client: PoolClient,
    owner: string,
    id: string,
    folder: FolderSeedSpec,
    foldersService: typeof import("../src/services/educators/noteFolders.js"),
) {
    const { changeNoteFolderStatus, readFolderDetails } = foldersService;
    if (folder.lifecycle === "draft") return;

    const current = await readFolderDetails(owner, id, client);
    await changeNoteFolderStatus(client, owner, id, current.revision!, "submit", false);
    if (folder.lifecycle === "pending") return;

    if (folder.lifecycle === "rejected") {
        await client.query(
            `UPDATE public.educator_note_folders
             SET verification_requested_at = NULL,
                 verification_rejected_at = now()
             WHERE id = $1 AND educator_id = $2`,
            [id, owner],
        );
        return;
    }

    const { rows: [verifiedRow] } = await client.query<{ revision: number }>(
        `UPDATE public.educator_note_folders
         SET verified = true
         WHERE id = $1 AND educator_id = $2
         RETURNING revision`,
        [id, owner],
    );
    if (folder.lifecycle === "verified") return;

    const published = await changeNoteFolderStatus(client, owner, id, verifiedRow!.revision, "publish", true);
    if (folder.hoursAgo) {
        await client.query(
            `UPDATE public.educator_note_folders
             SET first_published_at = now() - make_interval(hours => $3::integer),
                 rights_confirmed_at = now() - make_interval(hours => $3::integer)
             WHERE id = $1 AND educator_id = $2`,
            [id, owner, folder.hoursAgo],
        );
    }

    if (folder.lifecycle === "unpublished-after-publish") {
        await changeNoteFolderStatus(client, owner, id, published.folder!.revision!, "unlist", false);
    }
}

async function main() {
    const { folderCount, totalNotes } = validateSeedSpec();
    if (apply && (process.env.NODE_ENV !== "development" || process.env.RAZORPAY_KEY_ID?.startsWith("rzp_live_"))) {
        throw new Error("Apply this seed only in development mode without live Razorpay credentials.");
    }

    const preparedDocs = await prepareDocuments();
    console.log(`Prepared ${folderCount} folders, ${totalNotes} notes, and ${preparedDocs.size} binary documents.`);
    if (!apply) {
        console.log("Dry run complete. Re-run with --apply to seed the development database.");
        return;
    }

    const { pool, activeDbConfig } = await import("../src/database/client.js");
    const notesService = await import("../src/services/educators/notes.js");
    const foldersService = await import("../src/services/educators/noteFolders.js");

    console.log(`Target DB: ${activeDbConfig.environment} (${activeDbConfig.parsed.host}:${activeDbConfig.parsed.port}/${activeDbConfig.parsed.database})`);

    try {
        const client = await pool.connect();
        try {
            await client.query("BEGIN");

            const { rows: accounts } = await client.query<{ id: string; username: string; publicId: string }>(
                `SELECT e.id, e.username, p.public_id AS "publicId"
                 FROM public.educator_accounts e
                 JOIN public.educator_public_profiles p ON p.educator_id = e.id
                 WHERE e.status = 'active'
                   AND e.deactivated_at IS NULL
                   AND e.email_verified_at IS NOT NULL
                   AND p.visible IS TRUE
                 ORDER BY e.created_at ASC
                 FOR UPDATE OF e`,
            );
            if (accounts.length === 0) {
                throw new Error("No active public creator account found in the database.");
            }
            const account = accounts.find((row) => row.username === "vineetsinghbitu") ?? accounts[0]!;
            if (accounts.length > 1) {
                console.log(`Multiple creator accounts found; resolved target @${account.username} (${account.id}).`);
            }
            const owner = account.id;

            const { rows: personalUsers } = await client.query<{ id: string }>(
                `SELECT id
                 FROM public.users
                 WHERE account_type = 'personal'
                   AND is_email_verified = true
                   AND username NOT ILIKE '%vineet%'
                 ORDER BY created_at ASC
                 LIMIT 6`,
            );

            const { rows: [existingUsage] } = await client.query<{ count: number }>(
                `SELECT count(*)::int AS count
                 FROM public.educator_notes n
                 JOIN public.educator_note_folders f ON f.id = n.folder_id
                 WHERE n.educator_id = $1 AND n.deleted_at IS NULL AND f.deleted_at IS NULL`,
                [owner],
            );

            let newNoteCount = 0;
            let globalNoteIdx = 0;
            for (const folder of seedFolders) {
                for (const _note of folder.notes) {
                    globalNoteIdx += 1;
                    const id = noteUuid(globalNoteIdx);
                    const { rowCount } = await client.query("SELECT 1 FROM public.educator_notes WHERE id = $1", [id]);
                    if (!rowCount) newNoteCount += 1;
                }
            }
            if ((existingUsage?.count ?? 0) + newNoteCount > 100) {
                throw new Error(`Seeding ${newNoteCount} new notes would exceed the 100-listing workspace limit (currently ${existingUsage?.count ?? 0}).`);
            }

            const newFolders = new Set<number>();
            for (const [index, folder] of seedFolders.entries()) {
                const id = folderUuid(index + 1);
                const key = noteFolderKey(folder.name);
                // Insert initially listed if it needs a publish cycle (e.g. unpublished-after-publish) or if listed=true.
                const initialListed = folder.lifecycle === "unpublished-after-publish" ? true : folder.listed;

                const { rows: [existingById] } = await client.query<{ educator_id: string; name: string }>(
                    "SELECT educator_id, name FROM public.educator_note_folders WHERE id = $1",
                    [id],
                );
                if (existingById) {
                    if (existingById.educator_id !== owner || existingById.name !== folder.name) {
                        throw new Error(`Seed folder UUID ${id} already belongs to another folder (${existingById.name}).`);
                    }
                    continue;
                }

                await client.query(
                    `INSERT INTO public.educator_note_folders (id, educator_id, folder_key, name, description, price_paise, is_listed, status)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, 'unlisted')`,
                    [id, owner, key, folder.name, folder.description, folder.pricePaise, initialListed],
                );
                newFolders.add(index);
            }

            let noteCursor = 0;
            let shareCursor = 0;
            for (const [folderIndex, folder] of seedFolders.entries()) {
                const fId = folderUuid(folderIndex + 1);
                for (const note of folder.notes) {
                    noteCursor += 1;
                    const nId = noteUuid(noteCursor);
                    const { rows: [existingNote] } = await client.query<{ educator_id: string; title: string }>(
                        "SELECT educator_id, title FROM public.educator_notes WHERE id = $1",
                        [nId],
                    );
                    if (existingNote) {
                        if (existingNote.educator_id !== owner || existingNote.title !== note.title) {
                            throw new Error(`Seed note UUID ${nId} already belongs to another note.`);
                        }
                        continue;
                    }

                    await seedNoteLifecycle(
                        client,
                        owner,
                        nId,
                        folder.name,
                        note,
                        preparedDocs.get(noteCursor),
                        notesService,
                    );

                    const likeCount = Math.min(note.likes ?? 0, personalUsers.length);
                    for (let i = 0; i < likeCount; i += 1) {
                        await client.query(
                            `INSERT INTO public.educator_note_likes (note_id, user_id)
                             VALUES ($1, $2) ON CONFLICT DO NOTHING`,
                            [nId, personalUsers[i]!.id],
                        );
                    }
                }

                if (newFolders.has(folderIndex)) {
                    await seedFolderLifecycle(client, owner, fId, folder, foldersService);

                    const folderLikes = Math.min(folder.likes ?? 0, personalUsers.length);
                    for (let i = 0; i < folderLikes; i += 1) {
                        await client.query(
                            `INSERT INTO public.educator_note_folder_likes (folder_id, user_id)
                             VALUES ($1, $2) ON CONFLICT DO NOTHING`,
                            [fId, personalUsers[i]!.id],
                        );
                    }

                    const folderShares = folder.shares ?? 0;
                    for (let s = 0; s < folderShares; s += 1) {
                        shareCursor += 1;
                        await client.query(
                            `INSERT INTO public.educator_note_folder_shares (folder_id, request_id)
                             VALUES ($1, $2) ON CONFLICT DO NOTHING`,
                            [fId, shareUuid(shareCursor)],
                        );
                    }
                    if (folderShares > 0) {
                        await client.query(
                            `UPDATE public.educator_note_folders
                             SET share_count = (SELECT count(*)::int FROM public.educator_note_folder_shares WHERE folder_id = $1)
                             WHERE id = $1`,
                            [fId],
                        );
                    }
                }
            }

            await client.query("COMMIT");
            console.log(
                `Seeded ${newFolders.size} new folders (${seedFolders.length} total in cluster) and ${newNoteCount} new notes for @${account.username} (publicId: ${account.publicId}).`,
            );
        } catch (error) {
            await client.query("ROLLBACK").catch(() => {});
            throw error;
        } finally {
            client.release();
        }
    } finally {
        await pool.end();
    }
}

main().catch((error: unknown) => {
    const code = (error as NodeJS.ErrnoException)?.code;
    console.error(code ? `Cluster seed failed (${code}): ${error instanceof Error ? error.message : ""}` : `Cluster seed failed: ${error instanceof Error ? error.message : "unknown error"}`);
    process.exitCode = 1;
});
