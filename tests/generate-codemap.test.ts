import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { buildCodemap, runCli } from '../scripts/generate-codemap.js';
import { parseSource, ts } from '../scripts/ts-source.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..');
const FIXTURE_ROOT = resolve(__dirname, 'fixtures/codemap');
const SCRIPT_PATH = resolve(REPO_ROOT, 'scripts/generate-codemap.ts');

type CodemapResult = { markdown: string; sourceHash: string };

interface PublicApiEntry {
    name: string;
    kind: string;
    file: string;
    line: number;
    signature: string;
    jsdoc?: string;
    typeOnly?: boolean;
}

interface FileSymbol {
    name: string;
    kind: string;
    line: number;
    exported: boolean;
    signature: string;
    members?: { name: string; kind: string; line: number }[];
}

interface FileEntry {
    path: string;
    imports: string[];
    reExports: string[];
    symbols: FileSymbol[];
}

interface Codemap {
    schema: string;
    repo: { name: string; version: string };
    sourceHash: string;
    entrypoints: string[];
    publicApi: PublicApiEntry[];
    files: FileEntry[];
}

function extractJson(markdown: string): Codemap {
    // CRLF-tolerant: matches both LF and CRLF newlines around the fenced block,
    // so the test works on Windows checkouts with autocrlf=true.
    const m = /```json\r?\n([\s\S]+?)\r?\n```/.exec(markdown);
    if (m === null) throw new Error('no JSON block in markdown');
    return JSON.parse(m[1] as string) as Codemap;
}

function build(rootDir: string): CodemapResult {
    return buildCodemap({ rootDir });
}

function collectTypeScriptFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return collectTypeScriptFiles(path);
        return entry.isFile() && entry.name.endsWith('.ts') ? [path] : [];
    });
}

function repositoryRelative(path: string): string {
    return relative(REPO_ROOT, path).split('\\').join('/');
}

describe('buildCodemap — basic', () => {
    it('produces byte-identical output on two runs (determinism)', () => {
        const a = build(join(FIXTURE_ROOT, 'basic'));
        const b = build(join(FIXTURE_ROOT, 'basic'));
        expect(a.markdown).toBe(b.markdown);
    });

    it('exposes only transitively-reexported symbols in publicApi', () => {
        const { markdown } = build(join(FIXTURE_ROOT, 'basic'));
        const data = extractJson(markdown);
        const names = data.publicApi.map((e) => e.name).sort();
        expect(names).toEqual(['Greeting', 'greet']);
    });

    it('marks type-only exports with typeOnly: true', () => {
        const { markdown } = build(join(FIXTURE_ROOT, 'basic'));
        const data = extractJson(markdown);
        const greeting = data.publicApi.find((e) => e.name === 'Greeting');
        const greet = data.publicApi.find((e) => e.name === 'greet');
        expect(greeting?.typeOnly).toBe(true);
        expect(greet?.typeOnly).toBeUndefined();
    });

    it('lists private (non-exported) symbols in files[].symbols but not in publicApi', () => {
        const { markdown } = build(join(FIXTURE_ROOT, 'basic'));
        const data = extractJson(markdown);
        expect(data.publicApi.find((e) => e.name === 'PRIVATE_CONST')).toBeUndefined();
        const greet = data.files.find((f) => f.path === 'src/greet.ts');
        const priv = greet?.symbols.find((s) => s.name === 'PRIVATE_CONST');
        expect(priv).toBeDefined();
        expect(priv?.exported).toBe(false);
    });

    it('captures function signature without the implementation body', () => {
        const { markdown } = build(join(FIXTURE_ROOT, 'basic'));
        const data = extractJson(markdown);
        const greet = data.publicApi.find((e) => e.name === 'greet');
        expect(greet?.signature).toBe('export function greet(name: string): Greeting');
        expect(greet?.signature).not.toContain('return');
    });
});

describe('buildCodemap — sourceHash sensitivity', () => {
    it('changes when a tracked source file changes', () => {
        const dir = mkdtempSync(join(tmpdir(), 'codemap-hash-'));
        try {
            writeFileSync(join(dir, 'package.json'), '{"name":"h","version":"0.0.0"}\n');
            writeFileSync(
                join(dir, 'codemap.config.json'),
                JSON.stringify({ sourceDirs: ['src'], entrypoints: ['src/index.ts'], exclude: [] }),
            );
            const srcDir = join(dir, 'src');
            mkdirSync(srcDir, { recursive: true });
            writeFileSync(join(srcDir, 'index.ts'), 'export const X = 1;\n');
            const r1 = build(dir);
            writeFileSync(join(srcDir, 'index.ts'), 'export const X = 2;\n');
            const r2 = build(dir);
            expect(r2.sourceHash).not.toBe(r1.sourceHash);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('buildCodemap — exclude globs', () => {
    it('drops files matching exclude patterns from publicApi and files[]', () => {
        const { markdown } = build(join(FIXTURE_ROOT, 'excludes'));
        const data = extractJson(markdown);
        expect(data.publicApi.find((e) => e.name === 'SHOULD_NOT_APPEAR')).toBeUndefined();
        expect(data.files.find((f) => f.path.endsWith('dropped.test.ts'))).toBeUndefined();
        expect(data.files.find((f) => f.path === 'src/index.ts')).toBeDefined();
    });
});

describe('buildCodemap — JSDoc extraction', () => {
    it('keeps first paragraph, drops @param/@returns, preserves @deprecated / @since / @example inline', () => {
        const { markdown } = build(join(FIXTURE_ROOT, 'jsdoc'));
        const data = extractJson(markdown);
        const compare = data.publicApi.find((e) => e.name === 'comparePng');
        expect(compare?.jsdoc).toBeDefined();
        const doc = compare?.jsdoc ?? '';
        expect(doc).toContain('Compares two PNG images pixel-by-pixel');
        expect(doc).not.toContain('Second paragraph');
        expect(doc).not.toContain('@param');
        expect(doc).not.toContain('@returns');
        expect(doc).toContain('@deprecated since 6.0.0, use comparePngAsync');
        expect(doc).toContain('@since 1.0.0');
        expect(doc).toContain('@example');
    });

    it('preserves whitespace inside string literals when normalizing signatures', () => {
        const { markdown } = build(join(FIXTURE_ROOT, 'jsdoc'));
        const data = extractJson(markdown);
        const withLit = data.publicApi.find((e) => e.name === 'withLiteral');
        expect(withLit?.signature).toContain("'a   b   c'");
    });
});

describe('buildCodemap — compiler AST offset contract', () => {
    it('preserves Unicode text and UTF-16-based source positions', () => {
        const dir = mkdtempSync(join(tmpdir(), 'codemap-unicode-'));
        try {
            writeFileSync(join(dir, 'package.json'), '{"name":"unicode-fixture","version":"0.0.0"}\n');
            writeFileSync(
                join(dir, 'codemap.config.json'),
                JSON.stringify({ sourceDirs: ['src'], entrypoints: ['src/index.ts'], exclude: [] }),
            );
            const srcDir = join(dir, 'src');
            mkdirSync(srcDir, { recursive: true });
            writeFileSync(
                join(srcDir, 'index.ts'),
                [
                    "const prefix = '😀 café 漢字';",
                    '',
                    '/**',
                    ' * Greets Zoë in Ukrainian: Привіт 🚀.',
                    ' */',
                    "export function unicodeGreeting(name: 'Zoë 😀'): 'Привіт 🚀' {",
                    "    return 'Привіт 🚀';",
                    '}',
                    '',
                    'export class UnicodeBox {',
                    "    'élément😀'(): string {",
                    '        return prefix;',
                    '    }',
                    '}',
                    '',
                ].join('\n'),
            );

            const data = extractJson(build(dir).markdown);
            const greeting = data.publicApi.find((entry) => entry.name === 'unicodeGreeting');
            expect(greeting).toMatchObject({
                file: 'src/index.ts',
                line: 6,
                signature: "export function unicodeGreeting(name: 'Zoë 😀'): 'Привіт 🚀'",
                jsdoc: 'Greets Zoë in Ukrainian: Привіт 🚀.',
            });

            const symbols = data.files.find((entry) => entry.path === 'src/index.ts')?.symbols;
            expect(symbols?.find((symbol) => symbol.name === 'prefix')).toMatchObject({
                line: 1,
                signature: "const prefix = '😀 café 漢字'",
            });
            expect(symbols?.find((symbol) => symbol.name === 'UnicodeBox')).toMatchObject({
                line: 10,
                signature: 'export class UnicodeBox',
                members: [{ name: 'élément😀', kind: 'method', line: 11 }],
            });
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('buildCodemap — signature scanning', () => {
    it('keeps a # that starts no private name instead of stalling the TypeScript 7 scanner', () => {
        const dir = mkdtempSync(join(tmpdir(), 'codemap-hash-'));
        try {
            writeFileSync(join(dir, 'package.json'), '{"name":"hash-fixture","version":"0.0.0"}\n');
            writeFileSync(
                join(dir, 'codemap.config.json'),
                JSON.stringify({ sourceDirs: ['src'], entrypoints: ['src/index.ts'], exclude: [] }),
            );
            mkdirSync(join(dir, 'src'), { recursive: true });
            writeFileSync(
                join(dir, 'src', 'index.ts'),
                [
                    'export const HEX_COLOR = /^#[0-9a-f]{6}$/i;',
                    'export type Tagged<T extends string> = `${T}#   suffix`;',
                    'export class Box {',
                    '    #hidden = 1;',
                    '    reveal(): number {',
                    '        return this.#hidden;',
                    '    }',
                    '}',
                    '',
                ].join('\n'),
            );

            const data = extractJson(build(dir).markdown);
            const byName = (name: string): PublicApiEntry | undefined => data.publicApi.find((e) => e.name === name);
            expect(byName('HEX_COLOR')?.signature).toBe('export const HEX_COLOR = /^#[0-9a-f]{6}$/i');
            // Whitespace after the # is still collapsed to one space; the # itself survives.
            expect(byName('Tagged')?.signature).toBe('export type Tagged<T extends string> = `${T}# suffix`');
            expect(byName('Box')?.signature).toBe('export class Box');
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('TypeScript compiler API boundary', () => {
    const ADAPTER = 'scripts/ts-source.ts';
    const TYPESCRIPT_SPECIFIER = /^typescript(?:\/|$)/;
    const RETIRED_NATIVE_PACKAGE = /['"]@typescript\/(?:native|native-preview)['"]/;
    const NATIVE_MANIFEST_ENTRY = /@typescript\/native/;

    function isModuleSpecifier(literal: ts.StringLiteral | ts.NoSubstitutionTemplateLiteral): boolean {
        const { parent } = literal;
        if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isExternalModuleReference(parent)) {
            return true;
        }
        if (ts.isCallExpression(parent)) {
            const callee = parent.expression;
            return (
                callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === 'require')
            );
        }
        return ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent);
    }

    /** Module specifiers (`typescript` or `typescript/...`) used by imports, re-exports, `import()` and `require()`. */
    function typescriptSpecifiers(path: string, text: string): string[] {
        const found: string[] = [];
        const visit = (node: ts.Node): void => {
            if (
                (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
                TYPESCRIPT_SPECIFIER.test(node.text) &&
                isModuleSpecifier(node)
            ) {
                found.push(node.text);
            }
            node.forEachChild(visit);
        };
        visit(parseSource(path, text));
        return found;
    }

    function typescriptImporters(): { file: string; specifier: string }[] {
        return ['src', 'scripts', 'tests']
            .flatMap((directory) => collectTypeScriptFiles(join(REPO_ROOT, directory)))
            .flatMap((path) => {
                const text = readFileSync(path, 'utf8');
                // Cheap prefilter: only files that mention the package at all are parsed.
                if (!text.includes('typescript')) return [];
                return typescriptSpecifiers(path, text).map((specifier) => ({
                    file: repositoryRelative(path),
                    specifier,
                }));
            })
            .sort((a, b) => a.file.localeCompare(b.file) || a.specifier.localeCompare(b.specifier));
    }

    it('detects the typescript specifier in every import form but not in comments or plain strings', () => {
        const detected = (text: string): string[] => typescriptSpecifiers('sample.ts', text);

        expect(detected("import ts from 'typescript';")).toEqual(['typescript']);
        expect(detected('import * as ts from "typescript/unstable/ast";')).toEqual(['typescript/unstable/ast']);
        expect(detected("import 'typescript';")).toEqual(['typescript']);
        expect(detected("export { a } from 'typescript/unstable/sync';")).toEqual(['typescript/unstable/sync']);
        expect(detected("const ts = await import('typescript');")).toEqual(['typescript']);
        expect(detected('const ts = await import(`typescript/unstable/sync`);')).toEqual(['typescript/unstable/sync']);
        expect(detected("const ts = require('typescript');")).toEqual(['typescript']);
        expect(detected("import ts = require('typescript');")).toEqual(['typescript']);
        expect(detected("type Ts = import('typescript').Node;")).toEqual(['typescript']);

        expect(detected("// import ts from 'typescript';\nconst a = 1;")).toEqual([]);
        expect(detected("const packagePath = ['node_modules', 'typescript'];")).toEqual([]);
        expect(detected("import { x } from './typescript.js'; import y from 'typescript-eslint';")).toEqual([]);
    });

    it('keeps the compiler API out of src/', () => {
        expect(typescriptImporters().filter(({ file }) => file.startsWith('src/'))).toEqual([]);
    });

    it('confines typescript/unstable/* to the scripts/ts-source.ts adapter', () => {
        const unstableImporters = typescriptImporters()
            .filter(({ specifier }) => specifier.startsWith('typescript/unstable/'))
            .map(({ file }) => file);
        expect([...new Set(unstableImporters)]).toEqual([ADAPTER]);
    });

    it('never imports the bare typescript specifier, which is only a version string under TypeScript 7', () => {
        expect(typescriptImporters().filter(({ specifier }) => specifier === 'typescript')).toEqual([]);
    });

    it('does not reference the retired native compiler preview package', () => {
        const referencingFiles = ['src', 'scripts', 'tests']
            .flatMap((directory) => collectTypeScriptFiles(join(REPO_ROOT, directory)))
            .filter((path) => RETIRED_NATIVE_PACKAGE.test(readFileSync(path, 'utf8')))
            .map(repositoryRelative);
        const manifest = readFileSync(join(REPO_ROOT, 'package.json'), 'utf8');

        expect(referencingFiles).toEqual([]);
        expect(NATIVE_MANIFEST_ENTRY.test(manifest)).toBe(false);
    });
});

describe('buildCodemap — transitive re-exports', () => {
    it('flattens export * and renamed export-from through multiple hops', () => {
        const { markdown } = build(join(FIXTURE_ROOT, 'reexports'));
        const data = extractJson(markdown);
        const names = data.publicApi.map((e) => e.name).sort();
        expect(names).toEqual(['Beta', 'alpha', 'exposedRenamed']);

        const renamed = data.publicApi.find((e) => e.name === 'exposedRenamed');
        expect(renamed?.file).toBe('src/inner/deep.ts');

        const beta = data.publicApi.find((e) => e.name === 'Beta');
        expect(beta?.typeOnly).toBe(true);

        expect(data.publicApi.find((e) => e.name === 'privateOnly')).toBeUndefined();
    });
});

describe('runCli — --check mode exit codes', () => {
    function withTempCopy(srcDir: string, fn: (dir: string) => void): void {
        const dir = mkdtempSync(join(tmpdir(), 'codemap-check-'));
        try {
            cpSync(srcDir, dir, { recursive: true });
            fn(dir);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    }

    it('exits 0 when CODEMAP.md matches generator output', () => {
        withTempCopy(join(FIXTURE_ROOT, 'basic'), (dir) => {
            const { markdown } = build(dir);
            writeFileSync(join(dir, 'CODEMAP.md'), markdown);
            let stdout = '';
            const code = runCli({
                rootDir: dir,
                check: true,
                stdout: { write: (s: string) => (stdout += s) },
                stderr: { write: () => {} },
            });
            expect(code).toBe(0);
            expect(stdout).toContain('up to date');
        });
    });

    it('exits 1 with a diff preview when CODEMAP.md is stale', () => {
        withTempCopy(join(FIXTURE_ROOT, 'basic'), (dir) => {
            writeFileSync(join(dir, 'CODEMAP.md'), '# CODEMAP\n\nStale content\n');
            let stderr = '';
            const code = runCli({
                rootDir: dir,
                check: true,
                stdout: { write: () => {} },
                stderr: { write: (s: string) => (stderr += s) },
            });
            expect(code).toBe(1);
            expect(stderr).toContain('is stale');
            expect(stderr).toContain('Stale content');
        });
    });

    it('exits 1 when CODEMAP.md is missing entirely', () => {
        withTempCopy(join(FIXTURE_ROOT, 'basic'), (dir) => {
            const target = join(dir, 'CODEMAP.md');
            if (existsSync(target)) rmSync(target);
            let stderr = '';
            const code = runCli({
                rootDir: dir,
                check: true,
                stdout: { write: () => {} },
                stderr: { write: (s: string) => (stderr += s) },
            });
            expect(code).toBe(1);
            expect(stderr).toContain('missing');
        });
    });

    it('subprocess invocation: `npx tsx generate-codemap.ts --check` exits 0 on the live repo', () => {
        const out = execFileSync('npx', ['tsx', SCRIPT_PATH, '--check'], { cwd: REPO_ROOT, encoding: 'utf8' });
        expect(out).toContain('up to date');
    });
});

describe('CODEMAP.md structural invariants', () => {
    it('parses as valid JSON with required top-level fields', () => {
        const md = readFileSync(join(REPO_ROOT, 'CODEMAP.md'), 'utf8');
        const data = extractJson(md);
        expect(data.schema).toBe('codemap.v2');
        expect(data.repo).toMatchObject({ name: expect.any(String), version: expect.any(String) });
        expect(typeof data.sourceHash).toBe('string');
        expect(Array.isArray(data.entrypoints)).toBe(true);
        expect(Array.isArray(data.publicApi)).toBe(true);
        expect(Array.isArray(data.files)).toBe(true);
    });

    it('size is under the 560 KB sanity bound', () => {
        // Guards against runaway generation (duplicated entries, an unbounded
        // loop), not against ordinary growth. The bound includes modest
        // headroom for the internal pagination, cache, and CLI diagnostic interfaces that
        // are deliberately indexed alongside the public API.
        //
        // Raised from 460 KB after adding the multipart owner and explicit CLI
        // stdin types. The index grew from 458,079 to about 463,000 bytes:
        // one new file, unchanged public exports, and no duplicate symbol keys.
        // Keep roughly 4% headroom for ordinary growth while detecting runaway
        // generation before it makes the index expensive to consume.
        //
        // Raised from 480 KB for the TestRail 10.8-10.10 surface: nine endpoint
        // methods, seven compact row schemas, cursor pagination, and new list
        // filters. The index grew to about 516,000 bytes with no duplicate
        // symbol keys; the new bound keeps about 8% headroom.
        const md = readFileSync(join(REPO_ROOT, 'CODEMAP.md'), 'utf8');
        expect(Buffer.byteLength(md, 'utf8')).toBeLessThan(560_000);
    });
});
