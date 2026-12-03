export const creatorId = "48e8022e-8b6a-4bde-bb93-89edc229f9c4";
export const creatorName = "Vineet Singh";
export const course = "B.Tech Computer Science";
export const demoId = (index: number) => `53f71d23-6af7-46d9-9cb7-${String(index).padStart(12, "0")}`;
export const folders = [
    { name: "Data Structures & Algorithms", pricePaise: 12900, description: "Build the habit of tracing an algorithm and justifying its cost. Includes worked exercises on search and graph traversal." },
    { name: "Database Systems", pricePaise: 11900, description: "Practice reasoning about data integrity and concurrent transactions with realistic university database examples." },
    { name: "Web Technology", pricePaise: null, description: "Follow a request through a web application, then apply the same reasoning to a small REST API." },
];

export type StudyPage = [heading: string, explanation: string];
export const notes: { folder: number; title: string; pricePaise: number; pages: [StudyPage, StudyPage]; format?: "doc" | "docx" }[] = [
    { folder: 0, title: "Binary Search and Boundary Cases", pricePaise: 7900, pages: [
        ["Work with a search interval", "Search the sorted array [2, 4, 4, 4, 9] for the first index whose value is at least 4. Start with the half-open interval [0, 5). The midpoint is 2. Since a[2] is 4, keep the left half by setting right = 2. Midpoint 1 also qualifies, so set right = 1. Index 0 is too small, so set left = 1. The interval is empty and the answer is 1."],
        ["Explain the edge cases", "For target 10 the algorithm returns 5, which is the length of the array. Treat that as an insertion position, never as a valid array index. A search for an exact match should check index < length and a[index] == target. Each round halves the interval, so this takes O(log n) time and O(1) extra space in the iterative version."],
    ] },
    { folder: 0, title: "Graph Traversal with BFS and DFS", pricePaise: 7900, pages: [
        ["Trace a breadth-first search", "Suppose A links to B and C, B links to D, and C links to D and E. Starting from A, enqueue B and C and mark them visited immediately. B discovers D, then C discovers E. The visit order is A, B, C, D, E. The shortest unweighted path from A to E uses two edges: A to C to E."],
        ["Choose the right traversal", "Use BFS when distance means number of edges, including shortest routes through an unweighted network. Use DFS when exploring a branch fully helps, such as building a topological order in a directed acyclic graph. Both use O(V + E) time with adjacency lists because each vertex and edge is considered a bounded number of times."],
    ] },
    { folder: 1, title: "Normalization from 1NF to 3NF", format: "docx", pricePaise: 6900, pages: [
        ["Identify the dependency", "Consider Enrollment(studentId, courseId, studentName, courseTitle, grade). The pair (studentId, courseId) identifies an enrollment. studentName depends on studentId alone, and courseTitle depends on courseId alone. These partial dependencies violate 2NF and cause names and titles to be repeated across every enrollment."],
        ["Decompose and check the result", "Separate Student(studentId, studentName), Course(courseId, courseTitle), and Enrollment(studentId, courseId, grade). If Course also stores departmentId and departmentName, departmentName depends on departmentId. Move it to Department(departmentId, departmentName) to remove that transitive dependency. Keep the foreign keys so the original information can be joined back."],
    ] },
    { folder: 1, title: "Transactions and Isolation Levels", pricePaise: 6900, pages: [
        ["Recognize a lost update", "Two sessions read a stock count of 10. One plans to subtract 2 and the other plans to subtract 3. If both compute a new value separately and then overwrite the row, the last write leaves 7 or 8. The correct result is 5. A database-side decrement like SET stock = stock - 2 avoids application-side read-modify-write for this simple case."],
        ["Protect a business rule", "When a rule depends on multiple rows, a single arithmetic update may be insufficient. Choose appropriate locking or serializable isolation and retry the transaction when serialization fails. Practice identifying the shared invariant first. In a transfer, the debit and credit must commit together even if either update fails."],
    ] },
    { folder: 2, title: "HTTP Requests, Sessions and Cookies", format: "doc", pricePaise: 6900, pages: [
        ["Follow a signed-in request", "After a successful sign-in, a server can issue a session identifier in a Set-Cookie response header. The browser includes the cookie on later requests according to its rules. The server uses the identifier to load the associated session. HTTP requests remain independent. The application maintains continuity through the session."],
        ["Understand cookie attributes", "Secure restricts cookie transmission to secure connections. HttpOnly keeps the cookie unavailable to JavaScript. SameSite controls when the browser sends the cookie in cross-site contexts. These attributes address different risks. Practice explaining why a logged-in browser can still send an HttpOnly cookie with an ordinary page request."],
    ] },
    { folder: 2, title: "REST API Design with Worked Examples", pricePaise: 6900, pages: [
        ["Plan a digital library", "A school library needs to catalog books and let students find them by title or author. Start by deciding what information each book record should hold. Give every book a permanent catalog number so students can still find the right record if its title is corrected."],
        ["Handle an interrupted reservation", "A student reserves a book, but the connection drops before the confirmation appears. If the student tries again, the library should show the existing reservation and keep the available copy count accurate."],
    ] },
];

