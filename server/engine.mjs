import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createConnection } from 'node:net';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { InputError, tiers } from './schema.mjs';

export const executable = process.env.GEOMETRY_BINARY || fileURLToPath(
  new URL(process.platform === 'win32' ? '../build/geometry.exe' : '../build/geometry', import.meta.url),
);
const deadlineMs = 4000;
const workerSocket = process.env.OJ_GEOMETRY_SOCKET;
const maxReplyBytes = 512 * 1024;
let active = 0;

function parseReply(stdout) {
  try { return JSON.parse(stdout); }
  catch (cause) { throw new Error('几何计算响应无效', { cause }); }
}

function runChildWorker(text, precision, timeout) {
  return new Promise((resolve, reject) => {
    const child = execFile(executable, [], { timeout, maxBuffer: maxReplyBytes, windowsHide: true }, (error, stdout) => {
      if (error) {
        if (error.killed || error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
          resolve({ status: 'RESOURCE_LIMIT', precision });
          return;
        }
        reject(new Error('几何计算进程异常', { cause: error }));
        return;
      }
      try { resolve(parseReply(stdout)); }
      catch (error) { reject(error); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(precision + ' ' + text);
  });
}

function runSocketWorker(text, precision, timeout) {
  return new Promise((resolve, reject) => {
    const socket = createConnection(workerSocket);
    const chunks = [];
    let bytes = 0;
    function limit() {
      resolve({ status: 'RESOURCE_LIMIT', precision });
      socket.destroy();
    }
    const timer = setTimeout(limit, timeout);
    socket.once('connect', () => socket.write(precision + ' ' + text));
    socket.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > maxReplyBytes) limit();
      else chunks.push(chunk);
    });
    socket.once('end', () => {
      try { resolve(parseReply(Buffer.concat(chunks).toString('utf8'))); }
      catch (error) { reject(error); }
    });
    socket.once('error', cause => reject(new Error('几何计算进程异常', { cause })));
    socket.once('close', () => clearTimeout(timer));
  });
}

export async function replay(text, limits, budget = deadlineMs) {
  if (!workerSocket && !existsSync(executable)) throw new Error('请先运行 node scripts/build.mjs');
  if (active >= 4) throw new InputError('几何计算正忙，请稍后重试', 503);
  active++;
  try {
    const start = performance.now();
    let result;
    const runWorker = workerSocket ? runSocketWorker : runChildWorker;
    for (const precision of tiers.filter(value => value >= limits.start && value <= limits.max)) {
      const remaining = Math.floor(budget - (performance.now() - start));
      if (remaining <= 0) return { status: 'RESOURCE_LIMIT', precision: result?.precision || precision };
      result = await runWorker(text, precision, remaining);
      if (result.status !== 'UNCERTAIN') return result;
    }
    return result;
  } finally {
    active--;
  }
}
