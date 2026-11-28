import { defineConfig, loadEnv } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import eslint from 'vite-plugin-eslint';

const directory = path.dirname(fileURLToPath(import.meta.url));

/* --- Self-contained local settings mechanics (no Skill imports). --- */
const SETTING_FILE = 'setting.js';
const CONFIG_KEYS = ['server', 'appUuid', 'pageId', 'accountToken'];
const PRIVATE_FILE_DENY = ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.seatable/**', '**/setting.js'];

function inside(root, file) {
  const relative = path.relative(root, file);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('File must stay inside the project.');
  }
  return relative;
}

function assertNoSymlinks(root, file) {
  inside(root, file);
  for (let current = file; current !== root; current = path.dirname(current)) {
    try {
      if (fs.lstatSync(current).isSymbolicLink()) throw new Error('Project files cannot pass through symbolic links.');
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error('Cannot safely access project file; check symbolic links and permissions.');
    }
  }
}

function assertIgnored(root, file) {
  const relative = inside(root, file);
  const git = spawnSync('git', ['-C', root, 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  if (git.status !== 0 || git.stdout.trim() !== 'true') return;
  const ignored = spawnSync('git', ['-C', root, 'check-ignore', '-q', '--', relative], { stdio: 'ignore' });
  const tracked = spawnSync('git', ['-C', root, 'ls-files', '--error-unmatch', '--', relative], { stdio: 'ignore' });
  if (ignored.status !== 0 || tracked.status === 0) {
    throw new Error('Local credential files must be Git-ignored and untracked before preview or generation.');
  }
}

function required(value, label) {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim() || ['\r', '\n', '\0'].some(char => value.includes(char)) ||
      /^(?:<.*>|\$\{.*\}|(?:YOUR|REPLACE|TODO|CHANGEME)(?:[_ -].*)?)$/i.test(value)) {
    throw new Error(`${label} must be a non-empty value, not a placeholder; do not paste credentials into chat.`);
  }
  return value;
}

function validateConfig(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config) ||
      Object.keys(config).some(key => !CONFIG_KEYS.includes(key))) {
    throw new Error('Local connection configuration must be a flat object with only server, appUuid, pageId and accountToken.');
  }
  for (const key of CONFIG_KEYS) required(config[key], key);
  let url;
  try {
    url = new URL(config.server);
  } catch {
    throw new Error('server must be a valid HTTP/HTTPS URL.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.search || url.hash) {
    throw new Error('server must be HTTP/HTTPS with no embedded credentials, query or fragment. Preserve the development-info path.');
  }
  return config;
}

function assertConfigPath(root) {
  for (const name of [SETTING_FILE, 'src/setting.js']) assertNoSymlinks(root, path.join(root, name));
  if (fs.existsSync(path.join(root, 'src/setting.js'))) {
    throw new Error('Legacy src/setting.js found. Migrate it explicitly to root setting.js and remove the legacy input before continuing; no credentials were copied.');
  }
}

function parseSetting(source) {
  const lexer = /\s+|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[A-Za-z_$][\w$]*|[{}:;,]/gy;
  const tokens = [];
  let offset = 0;
  const fail = () => {
    throw new Error('setting.js must export a static default object containing only the four connection strings; no imports or executable expressions. Contents were not displayed.');
  };
  while (offset < source.length) {
    lexer.lastIndex = offset;
    const match = lexer.exec(source);
    if (!match) return fail();
    offset = lexer.lastIndex;
    if (!/^\s|^\//.test(match[0])) tokens.push(match[0]);
  }
  let index = 0;
  const expect = token => {
    if (tokens[index++] !== token) fail();
  };
  const string = token => {
    if (!token || !['"', '\''].includes(token[0])) return fail();
    try {
      if (token[0] === '"') return JSON.parse(token);
      const body = token.slice(1, -1).replace(/\\[\s\S]|"/g, value => value === '\\\'' ? '\'' : value === '"' ? '\\"' : value);
      return JSON.parse(`"${body}"`);
    } catch {
      return fail();
    }
  };
  expect('export'); expect('default'); expect('{');
  const config = {};
  while (tokens[index] !== '}') {
    const token = tokens[index++];
    const key = token && /^[A-Za-z_$][\w$]*$/.test(token) ? token : string(token);
    if (!CONFIG_KEYS.includes(key) || Object.hasOwn(config, key)) fail();
    expect(':'); config[key] = string(tokens[index++]);
    if (tokens[index] === '}') break;
    expect(',');
  }
  expect('}');
  if (tokens[index] === ';') index++;
  if (index !== tokens.length || Object.keys(config).length !== CONFIG_KEYS.length) fail();
  return config;
}

function loadConfig(root) {
  assertConfigPath(root);
  const file = path.join(root, SETTING_FILE);
  assertIgnored(root, file);
  if (!fs.existsSync(file)) throw new Error('Local connection file is missing. Run setup-local.mjs, fill root setting.js locally, then confirm configuration complete.');
  let source;
  try {
    if (!fs.statSync(file).isFile()) throw new Error();
    source = fs.readFileSync(file, 'utf8');
  } catch {
    throw new Error('Cannot read setting.js. Contents were not displayed.');
  }
  return validateConfig(parseSetting(source));
}

function browserScript(config) {
  const json = JSON.stringify(config).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `window.__HTML_PAGE_DEV_CONFIG__ = Object.freeze(${json});`;
}

function privateRequestGuard(request, response, next) {
  let pathname;
  try { pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname).replace(/\\/g, '/'); }
  catch { response.writeHead(400); response.end('Invalid path.'); return; }
  const blocked = pathname.toLowerCase().split('/').some(part =>
    ['setting.js', 'setting.template.js', '.git', '.gitignore', '.seatable'].includes(part) || /^\.env(?:\.|$)/.test(part));
  if (!blocked) { next(); return; }
  response.writeHead(404, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain' });
  response.end('Not found.');
}

const setting = path.resolve(directory, SETTING_FILE);

function seatableDevPlugin() {
  return {
    name: 'seatable-local-settings',
    apply: 'serve',
    config(projectConfig) {
      return {
        server: {
          host: '127.0.0.1',
          cors: false,
          fs: { deny: [...(projectConfig.server?.fs?.deny || []), ...PRIVATE_FILE_DENY] },
        },
      };
    },
    configureServer(server) {
      loadConfig(directory);
      server.middlewares.use(privateRequestGuard);
      server.watcher.add(setting);
    },
    handleHotUpdate({ file, server }) {
      if (file === setting) {
        server.ws.send({ type: 'full-reload', path: '*' });
        return [];
      }
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const config = loadConfig(directory);
        if (!/<head\b[^>]*>/i.test(html) || /__HTML_PAGE_DEV_CONFIG__\s*=(?!=)/.test(html)) {
          throw new Error('Local settings injection needs one head and no existing SDK configuration.');
        }
        return html.replace(/<head\b[^>]*>/i, head => `${head}\n<script>${browserScript(config)}</script>`);
      },
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, directory, '');
  return {
    base: './',
    root: env.ESM === 'true' ? './src/esm' : './src/classic',
    envDir: directory,
    publicDir: path.resolve(directory, 'public'),
    build: {
      outDir: path.resolve(directory, 'dist'),
      emptyOutDir: true,
      rollupOptions: {
        output: {
          entryFileNames: '[name]-[hash].js',
          chunkFileNames: '[name]-[hash].js',
          assetFileNames: (assetInfo) => {
            if (assetInfo.names?.[0]?.endsWith('.css')) {
              return '[name]-[hash][extname]';
            }
            return 'assets/[name]-[hash][extname]';
          },
        },
      },
      assetsInlineLimit: 4 * 1024,
      chunkSizeWarningLimit: 1000,
    },
    plugins: [
      seatableDevPlugin(),
      eslint({
        cwd: directory,
        cache: false,
        lintOnStart: true,
        emitWarning: true,
        emitError: true,
        failOnError: false,
        include: ['src/**/*.{js,ts,vue,jsx,tsx}'],
        exclude: ['**/setting.js', '**/setting.template.js', 'node_modules/**'],
      }),
    ],
    server: {
      host: '127.0.0.1',
      cors: false,
      port: Number(env.VITE_DEV_PORT) || 3005,
      proxy: env.PROXY_PATH && env.PROXY_TARGET ? {
        [env.PROXY_PATH]: {
          target: env.PROXY_TARGET,
          changeOrigin: true,
        },
      } : {},
    },
    resolve: {
      alias: {
        '@': path.resolve(directory, './src'),
        '@components': path.resolve(directory, './src/components'),
        '@constants': path.resolve(directory, './src/constants'),
        '@utils': path.resolve(directory, './src/utils'),
      },
    },
  };
});
