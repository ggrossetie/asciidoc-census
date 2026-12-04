// Measures how the characters that a host language may treat as spacing are used, for SDR-13 (Define Gap
// Characters as a Closed Set). These are the Unicode spaces, the tab, the form feed, the vertical tab, and a carriage
// return that isn't part of a line ending.
//
// Asciidoctor 2.0.26 inherits its definitions from Ruby, and Asciidoctor.js from JavaScript.
// - \s is [ \t\r\n\f\v] in Ruby. In JavaScript it also matches the Unicode spaces listed below.
// - String#rstrip removes [ \t\r\n\f\v\0] in Ruby, and String#trimEnd removes the same characters as \s in JavaScript.
// - Block markers, indentation, and attribute lists use [ \t] in both (lib/asciidoctor/rx.rb).
//
// The study reads the lines as they are in the file (rawLines), since the default trimming removes these characters.
// It works line by line, so a span that continues on the next line isn't seen.

// The characters that \s matches in JavaScript but not in Ruby
const UNICODE_SPACES = '\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff'
// Also reported for information (next line, zero width space, form feed, vertical tab)
const REPORTED = `${UNICODE_SPACES}\\u0085\\u200b\\f\\v`

const NAMES = {
  'U+000B': 'vertical tab',
  'U+000C': 'form feed',
  'U+0085': 'next line',
  'U+00A0': 'no-break space',
  'U+1680': 'ogham space mark',
  'U+2000': 'en quad',
  'U+2001': 'em quad',
  'U+2002': 'en space',
  'U+2003': 'em space',
  'U+2004': 'three-per-em space',
  'U+2005': 'four-per-em space',
  'U+2006': 'six-per-em space',
  'U+2007': 'figure space',
  'U+2008': 'punctuation space',
  'U+2009': 'thin space',
  'U+200A': 'hair space',
  'U+200B': 'zero width space (not matched by \\s in Ruby nor in JavaScript)',
  'U+2028': 'line separator',
  'U+2029': 'paragraph separator',
  'U+202F': 'narrow no-break space',
  'U+205F': 'medium mathematical space',
  'U+3000': 'ideographic space',
  'U+FEFF': 'byte order mark, when it is not the first character of the file',
}

const UNICODE_CASES = {
  'span-differs': 'a Unicode space at the boundary of a constrained span, or inside a subscript or a superscript, so the span is recognized with the Ruby definition of \\s and not with the JavaScript one, or the other way around',
  'only-unicode-spaces': 'a line made only of Unicode spaces (and spaces or tabs), which is an empty line for Asciidoctor.js but not for Asciidoctor',
  trailing: 'a Unicode space at the end of a line that has other content, kept by Asciidoctor and removed by Asciidoctor.js',
  leading: 'a Unicode space at the start of a line that has other content',
  'after-block-marker': 'a Unicode space directly after a block marker (list marker, section marker, attribute entry name, admonition label, description list marker), so the line is not a block for Asciidoctor nor for Asciidoctor.js',
  'inside-bare-url': 'a Unicode space inside what Asciidoctor reads as a bare URL, since Asciidoctor extends the link across it',
  'macro-target': 'a Unicode space in the target of a link, image, or xref macro, or at the end of the target of a block macro',
  'block-attribute-line': 'a Unicode space in a block attribute line',
  'table-cell-edge': 'a Unicode space directly after or before a cell separator, kept by Asciidoctor and removed by Asciidoctor.js',
}

const SPANS = {
  strong: '*strong*',
  emphasis: '_emphasis_',
  monospace: '`monospace`',
  mark: '#mark#',
  'double-quote': '"`double-quoted`"',
  'single-quote': "'`single-quoted`'",
  superscript: '^superscript^',
  subscript: '~subscript~',
}

const TAB_CASES = {
  'indented-line': 'a line indented with a tab',
  'inside-line': 'a tab between two other characters of a line',
  'inside-formatting-mark': 'a tab directly after an opening formatting mark or before a closing one',
  'after-block-marker': 'a tab directly after a block marker (list marker, section marker, attribute entry name, admonition label, description list marker)',
  'block-attribute-line': 'a tab in a block attribute line',
  'before-hard-line-break-plus': 'a tab followed by a plus at the end of a line, which is not a hard line break',
}

const ROLE_CASES = {
  tab: 'a quoted role value that contains a tab',
  'repeated-spaces': 'a quoted role value with more than one space between two role names',
}

const CONTROL_CASES = {
  'form-feed': 'a line that contains a form feed',
  'vertical-tab': 'a line that contains a vertical tab',
  'alone-on-line': 'a line made only of form feeds or vertical tabs (and spaces or tabs), which is an empty line for Asciidoctor and Asciidoctor.js',
  trailing: 'a form feed or a vertical tab at the end of a line that has other content, removed by Asciidoctor and Asciidoctor.js',
  'table-cell-edge': 'a form feed or a vertical tab directly after or before a cell separator, removed by Asciidoctor and Asciidoctor.js',
  'carriage-return-inside-line': 'a carriage return that is not followed by a line feed (a file that uses the carriage return as its line ending is read as a single line)',
  'carriage-return-before-line-ending': 'a carriage return before the carriage return and line feed that end the line, removed by Asciidoctor and Asciidoctor.js',
}

const DOCUMENTS = {
  binary: 'files with a NUL character in their first 8000 characters, which are not text and are skipped',
}

// Ruby's \p{Word}
const W = '\\p{L}\\p{M}\\p{N}\\p{Pc}'
// QuoteAttributeListRxt
const ATTRLIST = '(?:\\[[^\\[\\]]+\\])?'

// The constrained spans, the superscript, and the subscript of QUOTE_SUBS (lib/asciidoctor.rb), where S is \S
const spanPatterns = (S) => {
  const content = `(${S}|${S}.*?${S})`
  return {
    strong: `(^|[^${W};:}])${ATTRLIST}\\*${content}\\*(?![${W}])`,
    'double-quote': `(^|[^${W};:}])${ATTRLIST}"\`${content}\`"(?![${W}])`,
    'single-quote': `(^|[^${W};:\`}])${ATTRLIST}'\`${content}\`'(?![${W}])`,
    monospace: `(^|[^${W};:"'\`}])${ATTRLIST}\`${content}\`(?![${W}"'\`])`,
    emphasis: `(^|[^${W};:}])${ATTRLIST}_${content}_(?![${W}])`,
    mark: `(^|[^${W}&;:}])${ATTRLIST}#${content}#(?![${W}])`,
    superscript: `\\\\?${ATTRLIST}\\^(${S}+?)\\^`,
    subscript: `\\\\?${ATTRLIST}~(${S}+?)~`,
  }
}
const compile = (patterns) => Object.entries(patterns).map(([name, source]) => [name, new RegExp(source, 'gu')])
const RUBY_SPANS = compile(spanPatterns('[^ \\t\\r\\n\\f\\v]'))
const JS_SPANS = compile(spanPatterns('\\S'))
const matchesOf = (rx, text) => [...text.matchAll(rx)].map((m) => `${m.index}:${m[0]}`).join('\n')

/**
 * Returns the spans that are recognized differently with the Ruby and the JavaScript definitions of \s.
 */
export function differingSpans (text) {
  return RUBY_SPANS.filter(([, rx], i) => matchesOf(rx, text) !== matchesOf(JS_SPANS[i][1], text)).map(([name]) => name)
}

// A block marker at the start of a line (list marker, section marker, attribute entry name, admonition label, or
// description list marker). It's an approximation of the block rules of lib/asciidoctor/rx.rb, followed by one character.
const BLOCK_MARKER = '^(?:[ \\t]*(?:-|\\*+|\\.+|\\d+\\.)|={1,6}|:[\\w-]+:|[A-Z]+:|.*?::+)'
// A line that looks like a block delimiter or a thematic break isn't a list item
const DelimiterLikeRx = /^[.*-]{3,}/

const U = UNICODE_SPACES
const HasUnicodeSpaceRx = new RegExp(`[${U}]`)
const ReportedRx = new RegExp(`[${REPORTED}]`, 'g')
const UNICODE_TESTS = {
  'only-unicode-spaces': new RegExp(`^[${U} \\t]*[${U}][${U} \\t]*$`),
  trailing: new RegExp(`[^${U} \\t][${U}]+[ \\t]*$`),
  leading: new RegExp(`^[${U}]+[^${U} \\t]`),
  'after-block-marker': new RegExp(`${BLOCK_MARKER}[${U}]`),
  'inside-bare-url': new RegExp(`(?:https?|ftp)://[^ \\t\\r\\n\\f\\v\\[\\]<]*[${U}]`),
  'macro-target': new RegExp(`^\\w+::[^\\[]*[${U}]\\[|\\b(?:link|image|xref):[^ \\t\\r\\n\\f\\v\\[]*[${U}][^\\[\\n]*\\[`),
  'block-attribute-line': /^\[.*\]$/,
  'table-cell-edge': new RegExp(`\\|[${U}]|[${U}]\\|`),
}
const TAB_TESTS = {
  'indented-line': /^\t+[^ \t\r\n\f\v]/,
  'inside-line': /[^ \t\r\n\f\v]\t+[^ \t\r\n\f\v]/,
  'inside-formatting-mark': /(?:^|[^\w;:}])[*_`#]\t[^ \t\r\n\f\v]|[^ \t\r\n\f\v]\t[*_`#](?!\w)/,
  'after-block-marker': new RegExp(`${BLOCK_MARKER}\\t`),
  'block-attribute-line': /^\[.*\t.*\]$/,
  'before-hard-line-break-plus': /[^ \t\r\n\f\v]\t\+$/,
}
const ROLE_TESTS = {
  tab: /role=["'][^"']*\t/,
  'repeated-spaces': /role=["'][^"' ]+ {2,}[^"' ]/,
}
const CONTROL_TESTS = {
  'form-feed': /\f/,
  'vertical-tab': /\v/,
  'alone-on-line': /^[ \t\f\v]*[\f\v][ \t\f\v]*$/,
  trailing: /[^ \t\f\v][ \t]*[\f\v][ \t\f\v]*$/,
  'table-cell-edge': /\|[ \t]*[\f\v]|[\f\v][ \t]*\|/,
  'carriage-return-inside-line': /\r(?!$)/,
  'carriage-return-before-line-ending': /\r$/,
}
const QuickRx = new RegExp(`[${REPORTED}\\t\\r]|role=`)

const passing = (tests, text) => Object.keys(tests).filter((key) => tests[key].test(text))
const codePoint = (ch) => `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`

/**
 * Analyzes a line, without its line ending. Returns undefined when the line has nothing to report.
 */
export function analyzeLine (text) {
  if (!QuickRx.test(text)) return undefined
  const characters = [...new Set(text.match(ReportedRx)?.map(codePoint))]
  let unicode = []
  let spans = []
  if (HasUnicodeSpaceRx.test(text)) {
    spans = differingSpans(text)
    unicode = passing(UNICODE_TESTS, text)
    if (DelimiterLikeRx.test(text)) unicode = unicode.filter((key) => key !== 'after-block-marker')
    if (spans.length) unicode.unshift('span-differs')
  }
  let tab = []
  if (text.includes('\t')) {
    tab = passing(TAB_TESTS, text)
    if (DelimiterLikeRx.test(text)) tab = tab.filter((key) => key !== 'after-block-marker')
  }
  const role = text.includes('role=') ? passing(ROLE_TESTS, text) : []
  const control = passing(CONTROL_TESTS, text)
  if (!(characters.length || unicode.length || tab.length || role.length || control.length)) return undefined
  return { characters, unicode, spans, tab, role, control }
}

// Like Git, a file is binary when a NUL character is found in its first 8000 characters (buffer_is_binary in xdiff-interface.c).
function binaryLine (lines) {
  for (let idx = 0, read = 0; idx < lines.length && read < 8000; read += lines[idx].length + 1, idx++) {
    const nul = lines[idx].indexOf('\0')
    if (nul >= 0 && read + nul < 8000) return idx
  }
  return -1
}

export function extractDocument (lines) {
  const binary = binaryLine(lines)
  if (binary >= 0) return [{ line: binary + 1, record: { document: 'binary' } }]
  return lines.flatMap((text, idx) => {
    // a byte order mark at the start of the file isn't part of the first line
    const record = analyzeLine(idx === 0 && text.startsWith('﻿') ? text.slice(1) : text)
    return record ? [{ line: idx + 1, record }] : []
  })
}

export function classify (record) {
  if (record.document) return { document: record.document }
  return { character: record.characters, unicode: record.unicode, span: record.spans, tab: record.tab, role: record.role, control: record.control }
}

const InvisibleRx = new RegExp(`[\\u0000-\\u0008\\u000b-\\u001f\\u007f${REPORTED}]`, 'g')

/**
 * Makes the tabs and the invisible characters of a line visible, and shortens the line.
 */
export function formatExample (text) {
  const visible = text.replace(/\t/g, '→').replace(InvisibleRx, (ch) => `<${codePoint(ch).slice(2)}>`)
  const chars = [...visible]
  return chars.length > 160 ? `${chars.slice(0, 160).join('')}…` : visible
}

export default {
  name: 'gap-characters',
  description: 'Unicode spaces, tabs, and control characters where the syntax depends on spacing (SDR-13)',
  dimensions: [
    { key: 'character', title: 'Lines that contain a Unicode space or a control character', describe: (v) => NAMES[v] },
    { key: 'unicode', title: 'Unicode spaces that touch the syntax', describe: (v) => UNICODE_CASES[v] },
    { key: 'span', title: 'Spans recognized differently with the Ruby and the JavaScript definitions of \\s', describe: (v) => SPANS[v] },
    { key: 'tab', title: 'Tabs', describe: (v) => TAB_CASES[v] },
    { key: 'role', title: 'Role values', describe: (v) => ROLE_CASES[v] },
    { key: 'control', title: 'Form feeds, vertical tabs, and carriage returns', describe: (v) => CONTROL_CASES[v] },
    { key: 'document', title: 'Skipped files', describe: (v) => DOCUMENTS[v] },
  ],
  rawLines: true,
  formatExample,
  extractDocument,
  classify,
}
