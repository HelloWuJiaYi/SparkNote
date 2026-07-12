import net from 'node:net';
import { spawn } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();

function isFree(port) {
  return new Promise(resolve => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, '127.0.0.1');
  });
}

async function findFreePort(start) {
  for (let port = start; port < start + 20; port += 1) {
    if (await isFree(port)) return port;
  }
  throw new Error(`No free port found from ${start} to ${start + 19}`);
}

function run(name, command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: options.cwd || root,
    env: { ...process.env, ...options.env },
    shell: process.platform === 'win32',
    stdio: ['ignore', 'pipe', 'pipe']
  });

  const prefix = `[${name}]`;
  child.stdout.on('data', chunk => {
    process.stdout.write(`${prefix} ${chunk}`);
  });
  child.stderr.on('data', chunk => {
    process.stderr.write(`${prefix} ${chunk}`);
  });
  child.on('exit', code => {
    if (shuttingDown) return;
    console.error(`${prefix} exited with code ${code}`);
    shutdown(code || 1);
  });
  return child;
}

let shuttingDown = false;
let children = [];

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) child.kill();
  }
  setTimeout(() => process.exit(code), 250);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

const backendPort = Number(process.env.PORT || await findFreePort(4010));
const frontendPort = Number(process.env.SPARKNOTE_FRONTEND_PORT || await findFreePort(5173));
const backendUrl = `http://127.0.0.1:${backendPort}`;
const backendWatchArgs = process.platform === 'linux'
  ? ['--watch', 'backend/src/server.js']
  : ['--watch', '--watch-path=backend/src', 'backend/src/server.js'];

console.log(`SparkNote local dev`);
console.log(`Backend:  ${backendUrl}`);
console.log(`Frontend: http://127.0.0.1:${frontendPort}`);

children = [
  run('api', 'node', backendWatchArgs, {
    env: {
      HOST: '127.0.0.1',
      PORT: String(backendPort)
    }
  }),
  run('web', 'node', ['node_modules/vite/bin/vite.js', '--host', '0.0.0.0', '--port', String(frontendPort)], {
    cwd: path.join(root, 'frontend'),
    env: {
      SPARKNOTE_BACKEND_URL: backendUrl,
      SPARKNOTE_FRONTEND_PORT: String(frontendPort)
    }
  })
];
