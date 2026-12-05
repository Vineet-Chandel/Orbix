import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
const [file, route] = process.argv.slice(2);
const start = performance.now();
const module = await import(pathToFileURL(file).href);
const imported = performance.now();
const data = { events: [], clubs: [], page: 1, hasNext: false };
const cold = await module.renderPublicPage(route, data);
const finish = performance.now();
const warm = [];
for (let i = 0; i < 3; i++) {
  const t = performance.now();
  await module.renderPublicPage(route, data);
  warm.push(performance.now() - t);
}
console.log(JSON.stringify({route, importMs: imported-start, coldMs: finish-start, warmMs: warm, htmlBytes: Buffer.byteLength(cold)}));
