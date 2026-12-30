import * as vscode from 'vscode';
import { parsePml, PmlNode } from './blocks';
import { documentLines } from './outline';
import { blockCommentLines, codeOnly, withoutComments } from './textContext';

export type KeywordCase = 'preserve' | 'lower' | 'upper' | 'pascal';

export interface FormatOptions {
	insertSpaces: boolean;
	tabSize: number;
	keywordCase: KeywordCase;
}

/** Keywords whose case the keywordCase setting changes. Built-in types and method names are left alone. */
const KEYWORDS = [
	'define', 'function', 'method', 'object', 'endfunction', 'endmethod', 'endobject', 'member', 'is',
	'setup', 'layout', 'form', 'frame', 'exit',
	'if', 'then', 'elseif', 'else', 'endif',
	'do', 'enddo', 'values', 'indices', 'from', 'to', 'by', 'skip', 'break', 'return',
	'handle', 'elsehandle', 'endhandle', 'any',
	'and', 'or', 'not', 'eq', 'ne', 'gt', 'lt', 'ge', 'le',
	'using', 'namespace', 'var', 'golabel', 'label',
];
// A keyword is a whole word not preceded by ! (variable), . (method, member, gadget) or $ (macro syntax).
const KEYWORD_PATTERN = new RegExp(`(?<![!.$\\w])(${KEYWORDS.join('|')})(?!\\w)`, 'gi');

/** Pascal style: how each keyword is spelled. Keywords not listed here (the operators) are written in lowercase. */
const PASCAL_KEYWORDS = new Map([
	'Define', 'Function', 'Method', 'Object', 'EndFunction', 'EndMethod', 'EndObject', 'Member', 'Is',
	'Setup', 'Layout', 'Form', 'Frame', 'Exit',
	'If', 'Then', 'ElseIf', 'Else', 'EndIf',
	'Do', 'EndDo', 'Values', 'Indices', 'From', 'To', 'By', 'Skip', 'Break', 'Return',
	'Handle', 'ElseHandle', 'EndHandle', 'Any',
	'Using', 'Namespace', 'Var', 'GoLabel', 'Label',
].map(word => [word.toLowerCase(), word]));

/** Pascal style: built-in types, changed only after `is` or `object` (`!a is String`, `object Array()`). */
const PASCAL_TYPES = new Map([
	'String', 'Real', 'Integer', 'Boolean', 'Array', 'DbRef', 'Any', 'Gadget', 'Form', 'Position', 'Direction',
	'Orientation', 'File', 'Format', 'DateTime', 'Collection', 'Block', 'Expression',
].map(word => [word.toLowerCase(), word]));
const TYPE_PATTERN = /(?<![!.$\w])(?:is|object)\s+(\w+)/gi;

/** Pascal style: commands for showing forms, anywhere (`Show !!myForm`). */
const PASCAL_COMMANDS = new Map(['Show', 'Hide', 'Kill'].map(word => [word.toLowerCase(), word]));

/**
 * Pascal style: gadgets, form and gadget attributes and layout words. Only changed inside a form definition
 * (`layout form` … `exit`), where they cannot be mistaken for database commands such as `AT` or `TOP`.
 */
const PASCAL_FORM_WORDS = new Map([
	// gadgets and containers
	'Button', 'Toggle', 'RToggle', 'Text', 'TextPane', 'Option', 'Combo', 'ComboBox', 'List', 'Paragraph', 'Para',
	'Slider', 'Container', 'NumericInput', 'Alpha', 'Selector', 'Line', 'View', 'RGroup', 'Toolbar', 'Menu', 'Bar',
	'TabSet', 'PmlNetControl',
	// form attributes
	'Dialog', 'Document', 'Main', 'Resizable', 'Docking', 'Size', 'Title', 'IconTitle', 'InitCall', 'OkCall',
	'CancelCall', 'QuitCall', 'FirstShownCall', 'KillingCall', 'AutoScroll',
	// gadget attributes
	'Callback', 'Tooltip', 'At', 'Width', 'Wid', 'Height', 'Hei', 'Xmin', 'Ymin', 'Xmax', 'Ymax', 'Anchor', 'Dock',
	'Fill', 'Left', 'Right', 'Top', 'Bottom', 'All', 'None', 'Lines', 'Columns', 'Multiple', 'Single', 'Pixmap',
	'Tag', 'NoBox', 'Scroll', 'Default', 'Cancel', 'Ok', 'Apply', 'Reset', 'Help', 'LinkLabel', 'Popup',
	// layout
	'Path', 'Up', 'Down', 'HDistance', 'VDistance', 'HDist', 'VDist', 'HAlign', 'VAlign', 'Centre',
	// gadget options (AVEVA gadget syntax graphs)
	'TagWidth', 'TagWid', 'States', 'NoReselect', 'NoResel', 'ZeroSelection', 'ZeroSel', 'NoEcho', 'Format', 'FixChars',
	'Aspect', 'Length', 'Vertical', 'Vert', 'Horizontal', 'Horiz', 'Range', 'Step', 'Value', 'Val', 'Ndp', 'Database',
	'Members', 'Owners', 'Auto', 'Indent', 'Background', 'Panel', 'FoldUpPanel', 'Xcen', 'Ycen', 'Min', 'Cen', 'Max',
	// form options
	'BlockingDialog', 'Float', 'NoQuit', 'NoAlign', 'AutoAlign', 'NoPadding', 'VarChars',
].map(word => [word.toLowerCase(), word]));
const WORD_PATTERN = /(?<![!.$\w])[A-Za-z]+(?!\w)/g;

const VARIABLE_PATTERN = /(?<![\w!$])!!?[A-Za-z_]\w*/g;
const METHOD_DEFINITION = /^\s*define\s+method\s+\.(\w+)/i;
/** A method call or definition: `.name(`. */
const METHOD_CALL = /(?<=\.)(\w+)(?=\s*\()/g;
/** A method of this object inside a string, such as a callback: `|!this.apply()|`. */
const THIS_METHOD_CALL = /(?<=!this\.)(\w+)(?=\s*\()/gi;

/** Pascal style: how each variable and method is spelled in the document. */
interface NameSpellings {
	/** `!name` and `!!name` by lowercase name (with the !): as at their first use. */
	variables: Map<string, string>;
	/** Methods by lowercase name: as in their `define method`. */
	methods: Map<string, string>;
}

function nameSpellings(lines: readonly string[], code: readonly string[]): NameSpellings {
	const variables = new Map<string, string>();
	const methods = new Map<string, string>();
	code.forEach((line, index) => {
		if (/^\$p/i.test(lines[index].trimStart())) {
			return;
		}
		for (const match of line.matchAll(VARIABLE_PATTERN)) {
			const key = match[0].toLowerCase();
			if (!variables.has(key)) {
				variables.set(key, match[0]);
			}
		}
		const method = METHOD_DEFINITION.exec(line);
		if (method && !methods.has(method[1].toLowerCase())) {
			methods.set(method[1].toLowerCase(), method[1]);
		}
	});
	return { variables, methods };
}

/** Indentation level of each line: the number of blocks it sits inside. */
function indentLevels(lines: readonly string[]): number[] {
	const levels = new Array(lines.length).fill(0);
	const visit = (nodes: PmlNode[]) => {
		for (const node of nodes) {
			// Inside: after the opener, before the closer (or to the end when there is no closer).
			const last = node.closed ? node.endLine - 1 : node.endLine;
			for (let line = node.startLine + 1; line <= last; line++) {
				if (!node.branches.includes(line)) {
					levels[line]++;
				}
			}
			visit(node.children);
		}
	};
	visit(parsePml(lines));
	return levels;
}

/**
 * Formats PML: re-indents every line by its block depth and, if asked, changes the case of keywords.
 * Only leading whitespace and keyword case change. Lines inside a `($ ... $)` comment (after its first line)
 * and `$P` lines are kept exactly; blank lines become empty.
 */
export function formatLines(lines: readonly string[], options: FormatOptions): string[] {
	const levels = indentLevels(lines);
	const code = codeOnly(lines);
	const pascal = options.keywordCase === 'pascal';
	const noComments = pascal ? withoutComments(lines) : [];
	const names = pascal ? nameSpellings(lines, code) : undefined;
	const formLines = new Set<number>();
	if (pascal) {
		for (const node of parsePml(lines).filter(node => node.kind === 'form')) {
			for (let line = node.startLine; line <= node.endLine; line++) {
				formLines.add(line);
			}
		}
	}
	const unit = options.insertSpaces ? ' '.repeat(options.tabSize) : '\t';
	const keep = new Set<number>();
	for (const { start, end } of blockCommentLines(lines)) {
		for (let line = start + 1; line <= end; line++) {
			keep.add(line);
		}
	}

	return lines.map((text, line) => {
		const content = text.trimStart();
		if (keep.has(line) || /^\$p/i.test(content)) {
			return text;
		}
		if (!content) {
			return '';
		}
		let body = content;
		if (options.keywordCase !== 'preserve') {
			const offset = text.length - content.length;
			const codeBody = code[line].substring(offset);
			body = names
				? applyPascalStyle(content, codeBody, noComments[line].substring(offset), names, formLines.has(line))
				: applyKeywordCase(content, codeBody, options.keywordCase);
		}
		return unit.repeat(levels[line]) + body;
	});
}

/** Changes keyword case in `text`, only where `code` (same text with comments and strings blanked) has the keyword. */
function applyKeywordCase(text: string, code: string, keywordCase: KeywordCase): string {
	let result = '';
	let last = 0;
	for (const match of code.matchAll(KEYWORD_PATTERN)) {
		const start = match.index ?? 0;
		const word = text.substring(start, start + match[0].length);
		result += text.substring(last, start) + (keywordCase === 'upper' ? word.toUpperCase() : word.toLowerCase());
		last = start + match[0].length;
	}
	return result + text.substring(last);
}

/**
 * Pascal style: keywords and built-in types in PascalCase (`Define Method`, `EndIf`, `Is String`), operators in
 * lowercase (`and`, `eq`), every variable as at its first use and every method as in its `define method`.
 * `code` has comments and strings blanked, `noComments` only comments: methods of `!this` are also changed in
 * strings (callbacks); nothing else in strings or comments changes.
 */
function applyPascalStyle(text: string, code: string, noComments: string, names: NameSpellings, inForm: boolean): string {
	const edits = new Map<number, { end: number; word: string }>();
	const replace = (start: number, word: string) => edits.set(start, { end: start + word.length, word });

	for (const match of code.matchAll(WORD_PATTERN)) {
		const word = match[0].toLowerCase();
		const spelled = PASCAL_COMMANDS.get(word) ?? (inForm ? PASCAL_FORM_WORDS.get(word) : undefined);
		if (spelled) {
			replace(match.index ?? 0, spelled);
		}
	}

	for (const match of code.matchAll(KEYWORD_PATTERN)) {
		const word = match[0].toLowerCase();
		replace(match.index ?? 0, PASCAL_KEYWORDS.get(word) ?? word);
	}
	for (const match of code.matchAll(TYPE_PATTERN)) {
		const type = PASCAL_TYPES.get(match[1].toLowerCase());
		if (type) {
			replace((match.index ?? 0) + match[0].length - match[1].length, type);
		}
	}
	for (const match of code.matchAll(VARIABLE_PATTERN)) {
		replace(match.index ?? 0, names.variables.get(match[0].toLowerCase()) ?? match[0]);
	}
	const methods = [...code.matchAll(METHOD_CALL), ...noComments.matchAll(THIS_METHOD_CALL)];
	for (const match of methods) {
		const method = names.methods.get(match[1].toLowerCase());
		if (method) {
			replace(match.index ?? 0, method);
		}
	}

	let result = '';
	let last = 0;
	for (const start of [...edits.keys()].sort((a, b) => a - b)) {
		const { end, word } = edits.get(start)!;
		if (start < last) {
			continue;
		}
		result += text.substring(last, start) + word;
		last = end;
	}
	return result + text.substring(last);
}

export function formatOptions(options: vscode.FormattingOptions, document: vscode.TextDocument): FormatOptions {
	const keywordCase = vscode.workspace.getConfiguration('pml.format', document).get<KeywordCase>('keywordCase', 'preserve');
	return { insertSpaces: options.insertSpaces, tabSize: options.tabSize, keywordCase };
}

/** Edits that turn the given lines (all lines when no range is given) into their formatted form. */
export function formatEdits(document: vscode.TextDocument, options: FormatOptions, range?: vscode.Range): vscode.TextEdit[] {
	const lines = documentLines(document);
	const formatted = formatLines(lines, options);
	const first = range?.start.line ?? 0;
	const last = range ? (range.end.character === 0 && range.end.line > range.start.line ? range.end.line - 1 : range.end.line) : lines.length - 1;
	const edits: vscode.TextEdit[] = [];
	for (let line = first; line <= last; line++) {
		if (formatted[line] !== lines[line]) {
			edits.push(vscode.TextEdit.replace(document.lineAt(line).range, formatted[line]));
		}
	}
	return edits;
}

export class PmlFormattingProvider implements vscode.DocumentFormattingEditProvider, vscode.DocumentRangeFormattingEditProvider {
	provideDocumentFormattingEdits(document: vscode.TextDocument, options: vscode.FormattingOptions): vscode.TextEdit[] {
		return formatEdits(document, formatOptions(options, document));
	}

	provideDocumentRangeFormattingEdits(document: vscode.TextDocument, range: vscode.Range, options: vscode.FormattingOptions): vscode.TextEdit[] {
		return formatEdits(document, formatOptions(options, document), range);
	}
}
