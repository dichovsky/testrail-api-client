/**
 * Operator-only network opt-ins for the CLI: `TESTRAIL_ALLOW_PRIVATE_HOSTS`
 * and `TESTRAIL_ALLOW_INSECURE_HTTP`. Each maps to one SDK option, accepts only
 * `1`, `0`, or empty/unset, and fails before authentication on any other value.
 * The CLI also replaces SDK option hints, which a CLI user cannot apply, with
 * the environment variable names.
 */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCli } from '../src/cli/index.js';
import {
    ALLOW_INSECURE_HTTP_ENV_VAR,
    ALLOW_PRIVATE_HOSTS_ENV_VAR,
    resolveNetworkOptIns,
    rewriteNetworkHints,
} from '../src/cli/network-opt-ins.js';
import { TestRailClient } from '../src/client.js';
import type { TestRailConfig } from '../src/types.js';
import { makeStdin, MOCK_PROJECT, mockOk } from './helpers.js';

const AUTH_ENV = {
    TESTRAIL_BASE_URL: 'https://example.testrail.io',
    TESTRAIL_EMAIL: 'cli-test@example.invalid',
    TESTRAIL_API_KEY: 'test-only-api-key',
} as const;

const PUBLIC_ANSWER = [{ address: '93.184.216.34', family: 4 }];
const SDK_PRIVATE_HINT = 'allowPrivateHosts: true';
const SDK_INSECURE_HINT = 'allowInsecure: true';
const AGENT_PROHIBITION = 'Automated agents must not set it; report this error to the user.';

interface RunResult {
    readonly code: number;
    readonly stdout: string;
    readonly stderr: string;
    readonly configs: readonly TestRailConfig[];
}

type ClientFactory = (config: TestRailConfig) => TestRailClient;

async function run(
    argv: readonly string[],
    env: Readonly<Record<string, string | undefined>>,
    createClient: ClientFactory,
): Promise<RunResult> {
    const stdout: string[] = [];
    const stderr: string[] = [];
    const configs: TestRailConfig[] = [];
    const code = await runCli({
        argv,
        env,
        stdout: (chunk) => void stdout.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8')),
        stderr: (chunk) => void stderr.push(chunk),
        stdoutIsTTY: false,
        stdin: makeStdin(),
        createClient: (config) => {
            configs.push(config);
            return createClient(config);
        },
        platform: process.platform,
        lifetime: { onExit: () => undefined, offExit: () => undefined },
    });
    return { code, stdout: stdout.join(''), stderr: stderr.join(''), configs };
}

/** A real client whose transport is replaced; the DNS answer is injected so no test resolves a real name. */
function stubbedClient(answer: { address: string; family: number }[] = PUBLIC_ANSWER): ClientFactory {
    return (config) =>
        new TestRailClient({
            ...config,
            fetch: vi.fn().mockResolvedValue(mockOk(MOCK_PROJECT)),
            dnsLookup: () => Promise.resolve(answer),
        });
}

describe('resolveNetworkOptIns', () => {
    it.each([undefined, '', '0'])('leaves both opt-ins off for %j', (value) => {
        expect(
            resolveNetworkOptIns({ [ALLOW_PRIVATE_HOSTS_ENV_VAR]: value, [ALLOW_INSECURE_HTTP_ENV_VAR]: value }, false),
        ).toEqual({ ok: true, config: {} });
    });

    it('maps each variable set to exactly 1 to its SDK option', () => {
        expect(resolveNetworkOptIns({ [ALLOW_PRIVATE_HOSTS_ENV_VAR]: '1' }, false)).toEqual({
            ok: true,
            config: { allowPrivateHosts: true },
        });
        expect(resolveNetworkOptIns({ [ALLOW_INSECURE_HTTP_ENV_VAR]: '1' }, false)).toEqual({
            ok: true,
            config: { allowInsecure: true },
        });
        expect(
            resolveNetworkOptIns({ [ALLOW_PRIVATE_HOSTS_ENV_VAR]: '1', [ALLOW_INSECURE_HTTP_ENV_VAR]: '1' }, false),
        ).toEqual({ ok: true, config: { allowPrivateHosts: true, allowInsecure: true } });
    });

    it('rejects --base-url while the private-host opt-in is on', () => {
        // The operator chose a private server through TESTRAIL_BASE_URL. A flag
        // must not redirect the lifted guard to another internal host.
        const result = resolveNetworkOptIns({ [ALLOW_PRIVATE_HOSTS_ENV_VAR]: '1' }, true);
        expect(result.ok).toBe(false);
        expect(result.ok ? '' : result.error).toContain('--base-url');
        expect(result.ok ? '' : result.error).toContain('TESTRAIL_BASE_URL');
    });

    it('accepts --base-url when only the cleartext-HTTP opt-in is on, or when neither is on', () => {
        expect(resolveNetworkOptIns({ [ALLOW_INSECURE_HTTP_ENV_VAR]: '1' }, true)).toEqual({
            ok: true,
            config: { allowInsecure: true },
        });
        expect(resolveNetworkOptIns({}, true)).toEqual({ ok: true, config: {} });
    });

    it.each([ALLOW_PRIVATE_HOSTS_ENV_VAR, ALLOW_INSECURE_HTTP_ENV_VAR])(
        'rejects ambiguous values of %s and names the variable',
        (name) => {
            for (const value of ['true', 'yes', 'on', '2', ' 1', '1 ', 'TRUE']) {
                expect(resolveNetworkOptIns({ [name]: value }, false)).toEqual({
                    ok: false,
                    error: `${name} must be exactly '1', '0', or empty/unset.`,
                });
            }
        },
    );
});

describe('rewriteNetworkHints', () => {
    it('replaces the SDK private-host hint with the environment variable', () => {
        const message =
            'TestRail Validation Error: baseUrl resolves to a private/loopback host ("10.0.0.5"). ' +
            'Set allowPrivateHosts: true to allow on-premise deployments.';
        const rewritten = rewriteNetworkHints(message);
        expect(rewritten).toContain(`${ALLOW_PRIVATE_HOSTS_ENV_VAR}=1`);
        expect(rewritten).toContain('baseUrl resolves to a private/loopback host ("10.0.0.5").');
        expect(rewritten).toContain(AGENT_PROHIBITION);
        expect(rewritten).not.toContain(SDK_PRIVATE_HINT);
    });

    it('replaces the SDK cleartext-HTTP hint with the environment variable', () => {
        const message =
            'TestRail Validation Error: baseUrl must use HTTPS. HTTP sends credentials in cleartext. ' +
            'Set allowInsecure: true only in isolated development environments.';
        const rewritten = rewriteNetworkHints(message);
        expect(rewritten).toContain(`${ALLOW_INSECURE_HTTP_ENV_VAR}=1`);
        expect(rewritten).toContain(AGENT_PROHIBITION);
        expect(rewritten).not.toContain(SDK_INSECURE_HINT);
    });

    it('leaves unrelated messages unchanged', () => {
        expect(rewriteNetworkHints('TestRail API Error: 404 Not Found')).toBe('TestRail API Error: 404 Not Found');
    });
});

describe('CLI network opt-ins', () => {
    it.each([ALLOW_PRIVATE_HOSTS_ENV_VAR, ALLOW_INSECURE_HTTP_ENV_VAR])(
        'rejects an invalid %s before authentication',
        async (name) => {
            // No credentials: a missing-auth error would prove the check ran too late.
            const result = await run(['project', 'get', '1'], { [name]: 'yes' }, stubbedClient());
            expect(result.code).toBe(1);
            expect(result.stderr).toContain(`${name} must be exactly '1', '0', or empty/unset.`);
            expect(result.stderr).not.toContain('Missing auth');
            expect(result.configs).toHaveLength(0);
        },
    );

    it('rejects an invalid value before it reads an API key from stdin', async () => {
        const read = vi.fn(() => 'piped-api-key');
        const stdout: string[] = [];
        const stderr: string[] = [];
        const createClient = vi.fn(stubbedClient());
        const code = await runCli({
            argv: ['project', 'get', '1', '--api-key-stdin'],
            env: {
                TESTRAIL_BASE_URL: AUTH_ENV.TESTRAIL_BASE_URL,
                TESTRAIL_EMAIL: AUTH_ENV.TESTRAIL_EMAIL,
                [ALLOW_PRIVATE_HOSTS_ENV_VAR]: 'yes',
            },
            stdout: (chunk) => void stdout.push(String(chunk)),
            stderr: (chunk) => void stderr.push(chunk),
            stdoutIsTTY: false,
            stdin: makeStdin({ isTTY: false, read }),
            createClient,
            platform: process.platform,
            lifetime: { onExit: () => undefined, offExit: () => undefined },
        });
        expect(code).toBe(1);
        expect(stderr.join('')).toContain(`${ALLOW_PRIVATE_HOSTS_ENV_VAR} must be exactly`);
        expect(read).not.toHaveBeenCalled();
        expect(createClient).not.toHaveBeenCalled();
    });

    it('rejects --base-url before authentication while the private-host opt-in is on', async () => {
        const env = { ...AUTH_ENV, [ALLOW_PRIVATE_HOSTS_ENV_VAR]: '1' };
        const result = await run(['project', 'get', '1', '--base-url', 'https://10.0.0.5:8443'], env, stubbedClient());
        expect(result.code).toBe(1);
        expect(result.stderr).toContain('--base-url');
        expect(result.stderr).toContain('TESTRAIL_BASE_URL');
        expect(result.configs).toHaveLength(0);
    });

    it('rejects an empty inline --base-url= while the private-host opt-in is on', async () => {
        const env = { ...AUTH_ENV, [ALLOW_PRIVATE_HOSTS_ENV_VAR]: '1' };
        const result = await run(['project', 'get', '1', '--base-url='], env, stubbedClient());
        expect(result.code).toBe(1);
        expect(result.stderr).toContain('--base-url cannot be used');
        expect(result.configs).toHaveLength(0);
    });

    it('ignores the variables for --help', async () => {
        const result = await run(['--help'], { [ALLOW_PRIVATE_HOSTS_ENV_VAR]: 'yes' }, stubbedClient());
        expect(result.code).toBe(0);
        expect(result.stdout).toContain(`${ALLOW_PRIVATE_HOSTS_ENV_VAR}=1|0`);
    });

    it('applies the cleartext-HTTP block to a dry run, and lifts it with the variable', async () => {
        const argv = ['project', 'add', '--dry-run', '--data', '{"name":"x"}'];
        const env = { ...AUTH_ENV, TESTRAIL_BASE_URL: 'http://example.testrail.io' };

        const blocked = await run(argv, env, stubbedClient());
        expect(blocked.code).toBe(1);
        expect(blocked.stderr).toContain(`${ALLOW_INSECURE_HTTP_ENV_VAR}=1`);

        const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
        let allowed: RunResult;
        try {
            allowed = await run(argv, { ...env, [ALLOW_INSECURE_HTTP_ENV_VAR]: '1' }, stubbedClient());
        } finally {
            warn.mockRestore();
        }
        expect(allowed.code).toBe(0);
        expect(allowed.stdout).toContain('"name": "x"');
    });

    it('passes neither SDK option when both variables are unset', async () => {
        const result = await run(['project', 'get', '1'], AUTH_ENV, stubbedClient());
        expect(result.code).toBe(0);
        expect(result.configs[0]).not.toHaveProperty('allowPrivateHosts');
        expect(result.configs[0]).not.toHaveProperty('allowInsecure');
    });

    it('passes both SDK options when both variables are 1', async () => {
        const env = { ...AUTH_ENV, [ALLOW_PRIVATE_HOSTS_ENV_VAR]: '1', [ALLOW_INSECURE_HTTP_ENV_VAR]: '1' };
        const result = await run(['project', 'get', '1'], env, stubbedClient());
        expect(result.code).toBe(0);
        expect(result.configs[0]).toMatchObject({ allowPrivateHosts: true, allowInsecure: true });
    });

    it('names the private-host variable when the base URL is a private literal', async () => {
        const env = { ...AUTH_ENV, TESTRAIL_BASE_URL: 'https://10.0.0.5' };
        const result = await run(['project', 'get', '1'], env, stubbedClient());
        expect(result.code).toBe(1);
        expect(result.stderr).toContain(`${ALLOW_PRIVATE_HOSTS_ENV_VAR}=1`);
        expect(result.stderr).not.toContain(SDK_PRIVATE_HINT);
    });

    it('names the private-host variable when DNS answers with a private address', async () => {
        const result = await run(
            ['project', 'get', '1'],
            AUTH_ENV,
            stubbedClient([{ address: '10.0.0.5', family: 4 }]),
        );
        expect(result.code).toBe(1);
        expect(result.stderr).toContain('"example.testrail.io" -> "10.0.0.5"');
        expect(result.stderr).toContain(`${ALLOW_PRIVATE_HOSTS_ENV_VAR}=1`);
        expect(result.stderr).not.toContain(SDK_PRIVATE_HINT);
    });

    it('names the cleartext-HTTP variable when the base URL uses http', async () => {
        const env = { ...AUTH_ENV, TESTRAIL_BASE_URL: 'http://example.testrail.io' };
        const result = await run(['project', 'get', '1'], env, stubbedClient());
        expect(result.code).toBe(1);
        expect(result.stderr).toContain(`${ALLOW_INSECURE_HTTP_ENV_VAR}=1`);
        expect(result.stderr).not.toContain(SDK_INSECURE_HINT);
    });
});

describe('CLI network opt-ins against a loopback server', () => {
    let server: Server | undefined;

    afterEach(async () => {
        vi.restoreAllMocks();
        const open = server;
        server = undefined;
        if (open) await new Promise<void>((resolve) => open.close(() => resolve()));
    });

    async function startServer(): Promise<{ baseUrl: string; requests: IncomingMessage[] }> {
        const requests: IncomingMessage[] = [];
        const started = createServer((request, response) => {
            requests.push(request);
            response.writeHead(200, { 'Content-Type': 'application/json' });
            response.end(JSON.stringify(MOCK_PROJECT));
        });
        server = started;
        await new Promise<void>((resolve) => started.listen(0, '127.0.0.1', resolve));
        const { port } = started.address() as AddressInfo;
        return { baseUrl: `http://127.0.0.1:${port}`, requests };
    }

    // The real transport, with no fetch or DNS replacement: this proves the
    // opt-ins lift the guard end to end, not only that a flag reaches the SDK.
    const realClient: ClientFactory = (config) => new TestRailClient(config);

    it('reaches a plain-HTTP loopback server when both variables are 1', async () => {
        const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
        const { baseUrl, requests } = await startServer();
        const env = {
            ...AUTH_ENV,
            TESTRAIL_BASE_URL: baseUrl,
            [ALLOW_PRIVATE_HOSTS_ENV_VAR]: '1',
            [ALLOW_INSECURE_HTTP_ENV_VAR]: '1',
        };

        const result = await run(['project', 'get', '1'], env, realClient);

        expect(result.stderr).toBe('');
        expect(result.code).toBe(0);
        expect(JSON.parse(result.stdout)).toMatchObject({ id: MOCK_PROJECT.id, name: MOCK_PROJECT.name });
        expect(requests).toHaveLength(1);
        expect(requests[0]?.url).toBe('/index.php?/api/v2/get_project/1');
        // The SDK still warns that cleartext HTTP exposes the API key.
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('allowInsecure is enabled'));
    });

    it('sends nothing to the loopback server without the variables', async () => {
        const { baseUrl, requests } = await startServer();
        const result = await run(
            ['project', 'get', '1'],
            { ...AUTH_ENV, TESTRAIL_BASE_URL: baseUrl, [ALLOW_INSECURE_HTTP_ENV_VAR]: '1' },
            realClient,
        );

        expect(result.code).toBe(1);
        expect(result.stderr).toContain(`${ALLOW_PRIVATE_HOSTS_ENV_VAR}=1`);
        expect(requests).toHaveLength(0);
    });
});
