import os from "node:os";
import readline from "node:readline/promises";

const DISALLOWED_PASSWORD_FLAGS = new Set([
    "--password",
    "-p",
    "--pass",
    "--confirm-password",
    "--new-password",
]);

export function assertNoPlaintextPasswordArgs(argv: string[]): void {
    for (const arg of argv) {
        const flagName = arg.split("=")[0]?.trim().toLowerCase() || "";
        if (DISALLOWED_PASSWORD_FLAGS.has(flagName)) {
            throw new Error(
                `Security error: Passwords must never be passed via command-line arguments (${flagName}). Use the masked interactive prompt instead.`,
            );
        }
    }
}

export function parseSafeCliArgs(argv: string[]): {
    flags: Map<string, string | boolean>;
    positional: string[];
} {
    assertNoPlaintextPasswordArgs(argv);
    const flags = new Map<string, string | boolean>();
    const positional: string[] = [];

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i]!;
        if (arg.startsWith("--")) {
            const eqIdx = arg.indexOf("=");
            if (eqIdx !== -1) {
                const key = arg.slice(2, eqIdx).trim();
                const value = arg.slice(eqIdx + 1);
                flags.set(key, value);
            } else {
                const key = arg.slice(2).trim();
                const next = argv[i + 1];
                if (next && !next.startsWith("--")) {
                    flags.set(key, next);
                    i++;
                } else {
                    flags.set(key, true);
                }
            }
        } else {
            positional.push(arg);
        }
    }

    return { flags, positional };
}

export function resolveCliOperator(): string {
    try {
        const user = process.env.ORBIX_OPERATOR || process.env.USER || process.env.LOGNAME || os.userInfo().username;
        return user ? `cli:${String(user).slice(0, 64)}` : "cli:operator";
    } catch {
        return "cli:operator";
    }
}

export async function promptLine(label: string): Promise<string> {
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
    });
    try {
        const answer = await rl.question(label);
        return answer.trim();
    } finally {
        rl.close();
    }
}

export async function promptMaskedPassword(label: string): Promise<string> {
    if (!process.stdin.isTTY) {
        const line = await promptLine(label);
        return line;
    }

    return new Promise((resolve, reject) => {
        const stdin = process.stdin;
        const stdout = process.stdout;
        let buffer = "";

        stdout.write(label);
        const wasRaw = stdin.isRaw;
        stdin.setRawMode(true);
        stdin.resume();
        stdin.setEncoding("utf8");

        const cleanup = () => {
            stdin.removeListener("data", onData);
            try {
                stdin.setRawMode(Boolean(wasRaw));
            } catch {
                // ignore
            }
            stdin.pause();
        };

        const onData = (chunk: string) => {
            for (const ch of chunk) {
                const code = ch.charCodeAt(0);
                // Ctrl+C
                if (code === 3) {
                    cleanup();
                    stdout.write("\n");
                    reject(new Error("Operation cancelled by operator."));
                    return;
                }
                // Enter / Return
                if (ch === "\r" || ch === "\n") {
                    cleanup();
                    stdout.write("\n");
                    resolve(buffer);
                    return;
                }
                // Backspace / DEL
                if (code === 127 || code === 8) {
                    if (buffer.length > 0) {
                        buffer = buffer.slice(0, -1);
                        stdout.write("\b \b");
                    }
                    continue;
                }
                // Ignore other control characters / escape sequences
                if (code < 32) {
                    continue;
                }
                buffer += ch;
                stdout.write("•");
            }
        };

        stdin.on("data", onData);
    });
}
