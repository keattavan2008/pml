import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { parsePml, PmlNode } from './blocks';
import { allMethods, allThisFields, attachMethods, documentLines } from './outline';
import { textContextAt } from './textContext';

/*
 * PMLLIB: the functions, objects and forms defined in the user's PML library folders (setting pml.pmllib.paths)
 * and in the open workspace, for completion, hover and go to definition in any PML file.
 * Only definitions are read: define function / object / method, member lines, layout form and its gadgets.
 */

export interface Definition {
	/** As written: `!!myFunction`, `MYOBJECT`, `!!myForm`, `.myMethod`, `.myMember`. */
	name: string;
	/** `(!a is REAL, !b is STRING)`; empty when there are none or for members and gadgets. */
	parameters: string;
	/** Return type of a function or method, member type, or gadget keyword. */
	type: string;
	/** The comment lines just above the definition. */
	documentation: string;
	file: string;
	line: number;
	/** Lowercase module: the folder above Forms, Functions, Objects or Commands (see moduleOf). */
	module: string;
}

export interface Library {
	/** Global functions by lowercase name (`!!name`). */
	functions: Map<string, Definition>;
	/** Objects by lowercase name, with their methods and members. */
	objects: Map<string, Owner>;
	/** Forms by lowercase name (`!!name`), with their methods, members and gadgets. */
	forms: Map<string, Owner>;
}

export interface Owner extends Definition {
	methods: Definition[];
	/** Members, gadgets and frames. */
	fields: Definition[];
}

export const PML_FILE = /\.pml(?:fnc|obj|frm|cmd|mac)$/i;

/**
 * The module of a file, as in AVEVA's PMLLIB: the folder above its Forms, Functions, Objects or Commands folder
 * (`design\functions\x.pmlfnc` is in `design`); otherwise its own folder. Lowercase.
 */
export function moduleOf(file: string): string {
	const folder = path.dirname(file);
	const name = path.basename(folder);
	return (/^(?:forms|functions|objects|commands)$/i.test(name) ? path.basename(path.dirname(folder)) : name).toLowerCase();
}

/** The comment just above a line: `--` or `$*` lines, without markers and without rulers such as `-----`. */
function commentAbove(lines: readonly string[], line: number): string {
	const comment: string[] = [];
	for (let i = line - 1; i >= 0 && comment.length < 15; i--) {
		const match = /^\s*(?:--|\$\*)(.*)$/.exec(lines[i]);
		if (!match) {
			break;
		}
		const text = match[1].replace(/^[\s-]*$/, '').trim();
		if (text || comment.length) {
			comment.unshift(text);
		}
	}
	return comment.join('\n').trim();
}

function definition(node: PmlNode, lines: readonly string[], file: string): Definition {
	const text = lines[node.startLine] ?? '';
	const returns = node.kind === 'function' || node.kind === 'method' ? /\)\s*is\s+(\w+)/i.exec(text)?.[1] ?? '' : node.detail;
	return {
		name: node.name,
		parameters: node.kind === 'function' || node.kind === 'method' ? node.detail : '',
		type: returns,
		documentation: commentAbove(lines, node.startLine),
		file,
		line: node.startLine,
		module: moduleOf(file),
	};
}

/** The functions, objects and forms one file defines. */
export function parseDefinitions(lines: readonly string[], file: string): Library {
	const library: Library = { functions: new Map(), objects: new Map(), forms: new Map() };
	const roots = attachMethods(parsePml(lines));
	for (const node of roots) {
		if (node.kind === 'function') {
			library.functions.set(node.name.toLowerCase(), definition(node, lines, file));
		} else if (node.kind === 'object' || node.kind === 'form') {
			const owner: Owner = {
				...definition(node, lines, file),
				methods: allMethods(node.children).map(method => definition(method, lines, file)),
				fields: allThisFields(node.children).map(field => definition(field, lines, file)),
			};
			(node.kind === 'object' ? library.objects : library.forms).set(node.name.toLowerCase(), owner);
		}
	}
	return library;
}

// ---------------------------------------------------------------------------------------------------------------
// Index
// ---------------------------------------------------------------------------------------------------------------

/** The library folders: pml.pmllib.paths and the workspace folders. */
/**
 * The folders of the paths setting: `%NAME%` expanded, then each entry split on `;` as in AVEVA's PMLLIB variable
 * (so `"C:\\A;C:\\B"` and `"%PMLLIB%"` work), surrounding quotes and blanks removed.
 */
export function expandPaths(entries: readonly string[], env: NodeJS.ProcessEnv = process.env): string[] {
	return entries
		.map(entry => entry.replace(/%([^%]+)%/g, (all, name: string) => env[name] ?? all))
		.flatMap(entry => entry.split(';'))
		.map(folder => folder.trim().replace(/^"(.*)"$/, '$1').trim())
		.filter(folder => folder);
}

/** The shared modules setting: entries may also list several modules separated by `;` or `,`. */
export function expandModules(entries: readonly string[]): string[] {
	return entries.flatMap(entry => entry.split(/[;,]/)).map(module => module.trim().toLowerCase()).filter(module => module);
}

function roots(): string[] {
	const configured = expandPaths(vscode.workspace.getConfiguration('pml.pmllib').get<string[]>('paths', []));
	const workspace = (vscode.workspace.workspaceFolders ?? []).map(folder => folder.uri.fsPath);
	return [...new Set([...configured, ...workspace].map(folder => path.resolve(folder)))];
}

async function pmlFiles(folder: string, found: string[] = []): Promise<string[]> {
	let entries: fs.Dirent[];
	try {
		entries = await fs.promises.readdir(folder, { withFileTypes: true });
	} catch {
		return found;
	}
	for (const entry of entries) {
		const full = path.join(folder, entry.name);
		if (entry.isDirectory()) {
			if (!/^(?:\.git|node_modules|\.vscode-test|out|dist)$/i.test(entry.name)) {
				await pmlFiles(full, found);
			}
		} else if (PML_FILE.test(entry.name)) {
			found.push(full);
		}
	}
	return found;
}

export class PmlLibrary implements vscode.Disposable {
	private readonly files = new Map<string, Library>();
	private merged: Library | undefined;
	private watchers: vscode.Disposable[] = [];
	private scan: Promise<void> | undefined;

	constructor() {
		this.refresh();
	}

	/** Re-reads every folder; called at start and when the folders change. */
	refresh(): Promise<void> {
		for (const watcher of this.watchers) {
			watcher.dispose();
		}
		this.watchers = [];
		this.files.clear();
		this.merged = undefined;
		const folders = roots();
		for (const folder of folders) {
			const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(folder), '**/*.{pmlfnc,pmlobj,pmlfrm,pmlcmd,pmlmac}'));
			watcher.onDidChange(uri => void this.readFile(uri.fsPath));
			watcher.onDidCreate(uri => void this.readFile(uri.fsPath));
			watcher.onDidDelete(uri => this.forget(uri.fsPath));
			this.watchers.push(watcher);
		}
		this.scan = (async () => {
			const files = (await Promise.all(folders.map(folder => pmlFiles(folder)))).flat();
			for (let i = 0; i < files.length; i += 50) {
				await Promise.all(files.slice(i, i + 50).map(file => this.readFile(file)));
			}
			if (files.length) {
				vscode.window.setStatusBarMessage(`PML: ${this.definitionCount()} definitions from ${files.length} PMLLIB files`, 5000);
			}
		})();
		return this.scan;
	}

	/** Resolves when the first scan is complete. */
	ready(): Promise<void> {
		return this.scan ?? Promise.resolve();
	}

	private async readFile(file: string): Promise<void> {
		try {
			const text = await fs.promises.readFile(file, 'utf8');
			this.files.set(file, parseDefinitions(text.replace(/^\uFEFF/, '').split(/\r?\n/), file));
		} catch {
			this.files.delete(file);
		}
		this.merged = undefined;
	}

	private forget(file: string): void {
		this.files.delete(file);
		this.merged = undefined;
	}

	private definitionCount(): number {
		const library = this.library();
		return library.functions.size + library.objects.size + library.forms.size;
	}

	/** Everything defined in the folders. The first file read wins when a name is defined twice. */
	library(): Library {
		if (!this.merged) {
			const merged: Library = { functions: new Map(), objects: new Map(), forms: new Map() };
			for (const library of this.files.values()) {
				for (const kind of ['functions', 'objects', 'forms'] as const) {
					for (const [name, value] of library[kind] as Map<string, Definition>) {
						if (!merged[kind].has(name)) {
							(merged[kind] as Map<string, Definition>).set(name, value);
						}
					}
				}
			}
			this.merged = merged;
		}
		return this.merged;
	}

	dispose(): void {
		for (const watcher of this.watchers) {
			watcher.dispose();
		}
	}
}

// ---------------------------------------------------------------------------------------------------------------
// What is under or before the cursor
// ---------------------------------------------------------------------------------------------------------------

/** The object type of a variable in the document: `!x = object NAME(` or `!x is NAME`. */
export function variableType(lines: readonly string[], variable: string): string | undefined {
	const name = variable.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const pattern = new RegExp(`(?<![\\w!])${name}\\s*(?:=\\s*object\\s+(\\w+)\\s*\\(|\\s+is\\s+(\\w+))`, 'i');
	for (const line of lines) {
		const match = pattern.exec(line);
		if (match) {
			return (match[1] ?? match[2]).toLowerCase();
		}
	}
	return undefined;
}

/** The form or object whose methods and members follow `receiver.`: `!!form` or a variable of a known object type. */
export function receiverOwner(library: Library, lines: readonly string[], receiver: string): Owner | undefined {
	if (receiver.startsWith('!!')) {
		return library.forms.get(receiver.toLowerCase());
	}
	const type = variableType(lines, receiver);
	return type ? library.objects.get(type) : undefined;
}

type Target = { kind: 'function' | 'form' | 'object'; definition: Definition } | { kind: 'method' | 'field'; definition: Definition; owner: Owner };

/** The library definition at a position: a `!!name`, an object type after `object` or `is`, or `.name` after a known receiver. */
export function targetAt(library: Library, lines: readonly string[], line: number, character: number): { target: Target; start: number; end: number } | undefined {
	const text = lines[line];
	const words = /!!\w+|!\w+(?:\.\w+)+|\w+/g;
	for (const match of text.matchAll(words)) {
		const start = match.index ?? 0;
		const end = start + match[0].length;
		if (character < start || character > end) {
			continue;
		}
		const word = match[0];
		if (word.startsWith('!!')) {
			const fn = library.functions.get(word.toLowerCase());
			if (fn) {
				return { target: { kind: 'function', definition: fn }, start, end };
			}
			const form = library.forms.get(word.toLowerCase());
			if (form) {
				return { target: { kind: 'form', definition: form }, start, end };
			}
			continue;
		}
		if (/^\w+$/.test(word) && /(?:\bobject|\bis)\s+$/i.test(text.substring(0, start))) {
			const object = library.objects.get(word.toLowerCase());
			if (object) {
				return { target: { kind: 'object', definition: object }, start, end };
			}
		}
	}
	// `.name` after `!!form` or a typed variable.
	for (const match of text.matchAll(/(!!?\w+)\.(\w+)/g)) {
		const start = (match.index ?? 0) + match[1].length + 1;
		const end = start + match[2].length;
		if (character < start || character > end) {
			continue;
		}
		const owner = receiverOwner(library, lines, match[1]);
		const name = '.' + match[2].toLowerCase();
		const method = owner?.methods.find(m => m.name.toLowerCase() === name);
		if (owner && method) {
			return { target: { kind: 'method', definition: method, owner }, start, end };
		}
		const field = owner?.fields.find(f => f.name.toLowerCase() === name);
		if (owner && field) {
			return { target: { kind: 'field', definition: field, owner }, start, end };
		}
	}
	return undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------------------------------------------

function signature(definition: Definition): string {
	return `${definition.name}${definition.parameters}${definition.type ? ` is ${definition.type}` : ''}`;
}

function documentation(definition: Definition, heading: string): vscode.MarkdownString {
	const markdown = new vscode.MarkdownString();
	markdown.appendCodeblock(heading, 'pml');
	if (definition.documentation) {
		markdown.appendText(definition.documentation + '\n\n');
	}
	markdown.appendMarkdown(`*${definition.module ? `${definition.module} · ` : ''}${path.basename(definition.file)}*`);
	return markdown;
}

/**
 * The definitions to suggest in a document, each with its rank: 0 = the document's own module, 1 = a shared module,
 * 2 = any other module. With pml.pmllib.otherModules "hide", rank 2 is left out, unless the document is in no
 * module (an untitled file). The document's own definitions are left out: its own completion offers them.
 */
export function rankByModule<T extends Definition>(definitions: Iterable<T>, documentFile: string | undefined, shared: string[], hideOthers: boolean): [T, number][] {
	const own = documentFile && PML_FILE.test(documentFile) ? moduleOf(documentFile) : undefined;
	const sharedModules = new Set(expandModules(shared));
	const ranked: [T, number][] = [];
	for (const definition of definitions) {
		if (documentFile && path.resolve(definition.file) === path.resolve(documentFile)) {
			continue;
		}
		const rank = definition.module === own ? 0 : sharedModules.has(definition.module) ? 1 : 2;
		if (rank === 2 && hideOthers && own) {
			continue;
		}
		ranked.push([definition, rank]);
	}
	return ranked;
}

function visible<T extends Definition>(map: Map<string, T>, document: vscode.TextDocument): [T, number][] {
	const config = vscode.workspace.getConfiguration('pml.pmllib', document);
	return rankByModule(map.values(), document.isUntitled ? undefined : document.uri.fsPath,
		config.get<string[]>('sharedModules', ['common']), config.get<string>('otherModules', 'last') === 'hide');
}

const describe = (kind: string, definition: Definition) => definition.module ? `${kind} · ${definition.module}` : kind;

function callSnippet(definition: Definition): vscode.SnippetString {
	const bare = definition.name.replace(/^\./, '');
	return new vscode.SnippetString(definition.parameters && !/^\(\s*\)$/.test(definition.parameters) ? `${bare}($1)` : `${bare}()`);
}

export function registerPmlLibrary(context: vscode.ExtensionContext): PmlLibrary {
	const library = new PmlLibrary();
	context.subscriptions.push(library);
	context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
		if (event.affectsConfiguration('pml.pmllib.paths')) {
			void library.refresh();
		}
	}));
	context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(() => void library.refresh()));

	context.subscriptions.push(vscode.languages.registerCompletionItemProvider('pml', {
		provideCompletionItems(document, position) {
			if (textContextAt(document, position) !== 'code') {
				return undefined;
			}
			const before = document.lineAt(position).text.substring(0, position.character);
			const lib = library.library();

			// !!function and !!form
			const global = /(?<![\w!])!!\w*$/.exec(before);
			if (global) {
				const range = new vscode.Range(position.translate(0, -global[0].length), position);
				const functions = visible(lib.functions, document).map(([fn, rank]) => {
					const item = new vscode.CompletionItem({ label: fn.name, detail: fn.parameters, description: describe(fn.type ? `is ${fn.type}` : 'function', fn) }, vscode.CompletionItemKind.Function);
					item.sortText = `${rank}${fn.name.toLowerCase()}`;
					item.insertText = callSnippet(fn);
					item.documentation = documentation(fn, signature(fn));
					item.range = range;
					return item;
				});
				const forms = visible(lib.forms, document).map(([form, rank]) => {
					const item = new vscode.CompletionItem({ label: form.name, description: describe('form', form) }, vscode.CompletionItemKind.Class);
					item.sortText = `${rank}${form.name.toLowerCase()}`;
					item.documentation = documentation(form, `layout form ${form.name}`);
					item.range = range;
					return item;
				});
				return [...functions, ...forms];
			}

			// object NAME( and is NAME
			const type = /(?:\bobject|\bis)\s+(\w*)$/i.exec(before);
			if (type) {
				const range = new vscode.Range(position.translate(0, -type[1].length), position);
				const isObject = /\bobject\s+\w*$/i.test(before);
				return visible(lib.objects, document).map(([object, rank]) => {
					const item = new vscode.CompletionItem({ label: object.name, description: describe('object', object) }, vscode.CompletionItemKind.Class);
					item.sortText = `${rank}${object.name.toLowerCase()}`;
					item.insertText = isObject ? new vscode.SnippetString(`${object.name}($1)`) : object.name;
					item.documentation = documentation(object, `define object ${object.name}`);
					item.range = range;
					return item;
				});
			}

			// receiver.method / receiver.member
			const member = /(!!?\w+)\.(\w*)$/.exec(before);
			if (member && member[1].toLowerCase() !== '!this') {
				const owner = receiverOwner(lib, documentLines(document), member[1]);
				if (!owner) {
					return undefined;
				}
				const range = new vscode.Range(position.translate(0, -member[2].length), position);
				const methods = owner.methods.map(method => {
					const item = new vscode.CompletionItem({ label: method.name.substring(1), detail: method.parameters, description: method.type ? `is ${method.type}` : owner.name }, vscode.CompletionItemKind.Method);
					item.insertText = callSnippet(method);
					item.documentation = documentation(method, `${owner.name}${signature(method)}`);
					item.range = range;
					return item;
				});
				const fields = owner.fields.map(field => {
					const item = new vscode.CompletionItem({ label: field.name.substring(1), description: field.type }, vscode.CompletionItemKind.Field);
					item.documentation = documentation(field, `${owner.name}${field.name} ${field.type}`);
					item.range = range;
					return item;
				});
				return [...methods, ...fields];
			}
			return undefined;
		},
	}, '!', '.', ' '));

	context.subscriptions.push(vscode.languages.registerHoverProvider('pml', {
		provideHover(document, position) {
			const found = targetAt(library.library(), documentLines(document), position.line, position.character);
			if (!found) {
				return undefined;
			}
			const { target } = found;
			let heading: string;
			switch (target.kind) {
				case 'form': heading = `layout form ${target.definition.name}`; break;
				case 'object': heading = `define object ${target.definition.name}`; break;
				case 'function': heading = `define function ${signature(target.definition)}`; break;
				case 'method': heading = `${target.owner.name}${signature(target.definition)}`; break;
				default: heading = `${target.owner.name}${target.definition.name} ${target.definition.type}`;
			}
			return new vscode.Hover(documentation(target.definition, heading), new vscode.Range(position.line, found.start, position.line, found.end));
		},
	}));

	context.subscriptions.push(vscode.languages.registerDefinitionProvider('pml', {
		provideDefinition(document, position) {
			const found = targetAt(library.library(), documentLines(document), position.line, position.character);
			return found ? new vscode.Location(vscode.Uri.file(found.target.definition.file), new vscode.Position(found.target.definition.line, 0)) : undefined;
		},
	}));

	return library;
}
