// Audit runtime imports, including lazy SSR chunks, against independently locked manifests.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../', import.meta.url));
const json = path => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
const packageRoot = name => name.startsWith('@') ? name.split('/').slice(0, 2).join('/') : name.split('/')[0];
function files(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
        ? files(resolve(dir, entry.name)) : [resolve(dir, entry.name)]);
}
function imports(file) {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const results = [];
    function visit(node) {
        if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
            const bindings = node.importClause?.namedBindings;
            if (!node.importClause?.name && bindings && ts.isNamedImports(bindings) &&
                bindings.elements.length && bindings.elements.every(element => element.isTypeOnly)) return;
            results.push(node.moduleSpecifier.text);
        } else if (ts.isExportDeclaration(node) && !node.isTypeOnly && node.moduleSpecifier) {
            results.push(node.moduleSpecifier.text);
        } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
            (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
            const argument = node.arguments[0];
            // The only computed server import loads the already audited Vite output.
            if (argument && ts.isStringLiteralLike(argument)) results.push(argument.text);
            else if (!(relative(root, file) === 'Backend/src/seo/web.ts' &&
                argument?.getText(source) === 'pathToFileURL(serverEntry).href')) {
                throw new Error(`Non-literal runtime import in ${relative(root, file)}: ${node.getText(source)}`);
            }
        }
        ts.forEachChild(node, visit);
    }
    visit(source);
    return results;
}
function verify(name, external, original, extra = []) {
    const manifest = json(`WebRuntime/${name}/package.json`);
    const lock = json(`WebRuntime/${name}/package-lock.json`);
    const originalLock = json(`${original}/package-lock.json`);
    const required = [...new Set([...external, ...extra])].sort();
    assert.deepEqual(Object.keys(manifest.dependencies).sort(), required, `${name} SSR runtime manifest drift`);
    assert.deepEqual(lock.packages[''].dependencies, manifest.dependencies);
    for (const dep of required) {
        assert.equal(manifest.dependencies[dep], originalLock.packages[`node_modules/${dep}`]?.version,
            `${name} SSR runtime version drift: ${dep}`);
    }
    console.log(`${name} SSR runtime imports: ${required.join(', ')}`);
}
const frontend = new Set();
for (const file of files(resolve(root, 'Frontend/dist-server')).filter(f => f.endsWith('.js'))) {
    for (const name of imports(file)) {
        if (isBuiltin(name) || name.startsWith('.')) continue;
        frontend.add(packageRoot(name));
    }
}
verify('frontend', frontend, 'Frontend');
if (!process.argv.includes('--frontend-only')) {
    const backend = new Set();
    const visited = new Set();
    function walk(file) {
        if (visited.has(file)) return;
        visited.add(file);
        for (const name of imports(file)) {
            if (isBuiltin(name)) continue;
            if (!name.startsWith('.')) { backend.add(packageRoot(name)); continue; }
            const target = resolve(dirname(file), name);
            const resolved = [target, target.replace(/\.js$/, '.ts'), target + '.ts'].find(existsSync);
            assert.ok(resolved, `Missing SSR source import: ${name} in ${file}`);
            walk(resolved);
        }
    }
    walk(resolve(root, 'Backend/src/seo/server.ts'));
    verify('backend', backend, 'Backend', ['tsx']);
    const dockerfile = readFileSync(resolve(root, 'Frontend/Dockerfile'), 'utf8');
    const sourceCopies = dockerfile.split('\n').filter(line => /^COPY --chown=orbix:orbix Backend\/src\//.test(line))
        .flatMap(line => line.split(/\s+/).slice(2, -1));
    for (const file of visited) {
        const path = relative(root, file);
        if (path.startsWith('Backend/')) assert.ok(sourceCopies.some(source => path === source || path.startsWith(source + '/')),
            `SSR source dependency not copied by Frontend/Dockerfile: ${path}`);
    }
    console.log('SSR Backend source closure:', [...visited].map(f => relative(root, f)).sort().join(', '));
}
