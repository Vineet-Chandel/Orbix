// Check the actual TypeScript import closure, including test sources and shared modules.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
const frontend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const backend = path.resolve(frontend, '../Backend');
const configPath = path.join(frontend, 'tsconfig.app.json');
const config = ts.readConfigFile(configPath, ts.sys.readFile);
if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, frontend);
if (parsed.errors.length) throw new Error(ts.formatDiagnosticsWithColorAndContext(parsed.errors, { getCurrentDirectory: () => frontend, getCanonicalFileName: x => x, getNewLine: () => '\n' }));
const program = ts.createProgram(parsed.fileNames, parsed.options);
const forbidden = program.getSourceFiles().filter(file => {
    const relative = path.relative(backend, path.resolve(file.fileName));
    return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
});
if (forbidden.length) {
    console.error('Frontend TypeScript import closure must not include Backend source or dependencies:');
    for (const file of forbidden) console.error(file.fileName);
    process.exitCode = 1;
} else console.log('PASS: Frontend TypeScript import closure has no Backend source or dependencies');
