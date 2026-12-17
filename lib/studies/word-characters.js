// Measures how the characters on which the definitions of a word character disagree are used.
//
// Asciidoctor 2.0.26 uses \p{Word} wherever the syntax needs to know whether a character is part of a word
// (lib/asciidoctor/rx.rb and QUOTE_SUBS in lib/asciidoctor.rb): around the formatting marks of a constrained span,
// in the name of an attribute, in the id of an anchor, in the id generated from a section title, and around the two
// hyphens that are replaced with an em dash.
// In Ruby, \p{Word} is an alphabetic character, a mark, a decimal digit, or a connector punctuation.
// It's the same set as [\p{Alphabetic}\p{M}\p{Nd}\p{Pc}] in JavaScript (compared on every code point of Unicode 15).
//
// Other definitions exist.
// - The draft of the strong span in the specification uses alpha\d, which is [\p{Alpha}\d].
//   It has no mark that isn't alphabetic, no connector punctuation, and no decimal digit apart from 0 to 9.
// - Asciidoctor.js 4.4.0 uses [\p{Alphabetic}\p{N}\p{Pc}], which has no mark that isn't alphabetic, and which adds the
//   other numbers such as ² and ½.
// - Asciidoctor.js adds the marks in asciidoctor/asciidoctor.js#1970, and keeps the other numbers.
//
// The study skips the delimited verbatim blocks and the comment blocks.
// It works line by line, so a span that continues on the next line isn't seen.

// Ruby's \p{Word}
const WORD = '\\p{Alphabetic}\\p{M}\\p{Nd}\\p{Pc}'
// The connector punctuation (Pc) without the underscore
const CONNECTORS = '\\u203f\\u2040\\u2054\\ufe33\\ufe34\\ufe4d-\\ufe4f\\uff3f'
// The variation selectors, which choose the text or emoji presentation of the previous character
const VARIATION_SELECTORS = '\\ufe00-\\ufe0f\\u{e0100}-\\u{e01ef}'

const DEFINITIONS = {
  'alpha-d': '\\p{Alphabetic}0-9',
  'asciidoctor-js-4.4': '\\p{Alphabetic}\\p{N}\\p{Pc}',
  'asciidoctor-js-1970': '\\p{Alphabetic}\\p{M}\\p{N}\\p{Pc}',
}

const DEFINITION_NAMES = {
  'alpha-d': 'alpha\\d, the definition of the draft of the strong span, [\\p{Alpha}\\d]',
  'asciidoctor-js-4.4': 'the definition of Asciidoctor.js 4.4.0, which has no mark that is not alphabetic and adds the other numbers',
  'asciidoctor-js-1970': 'the definition of asciidoctor/asciidoctor.js#1970, which adds the other numbers',
}

// \p{Word} without one group of characters. A group decides a span when the result changes without it.
const WITHOUT = {
  underscore: `\\p{Alphabetic}\\p{M}\\p{Nd}${CONNECTORS}`,
  'connector-punctuation': '\\p{Alphabetic}\\p{M}\\p{Nd}_',
  mark: '\\p{Alphabetic}\\p{Nd}\\p{Pc}',
  'decimal-digit': '\\p{Alphabetic}\\p{M}0-9\\p{Pc}',
}

const GROUPS = {
  mark: 'a mark that is not alphabetic, such as a combining accent (U+0301) or a virama (U+094D), a word character for Asciidoctor only',
  'variation-selector': 'a variation selector, a mark that chooses the text or emoji presentation of the previous character (U+FE0F after an emoji), a word character for Asciidoctor only',
  'decimal-digit': 'a decimal digit other than 0 to 9, such as a Devanagari or a fullwidth digit, a word character for Asciidoctor and Asciidoctor.js',
  'other-number': 'a number that is not a decimal digit, such as ² or ½, a word character for Asciidoctor.js only',
  'connector-punctuation': 'a connector punctuation other than the underscore, such as the undertie (U+203F), a word character for Asciidoctor and Asciidoctor.js',
}

const CAUSES = {
  underscore: 'the underscore next to a formatting mark, a word character for Asciidoctor and not for alpha\\d',
  'connector-punctuation': 'a connector punctuation other than the underscore next to a formatting mark',
  mark: 'a mark that is not alphabetic next to a formatting mark (a variation selector included)',
  'decimal-digit': 'a decimal digit other than 0 to 9 next to a formatting mark',
}

const UNDERSCORE_CONTEXTS = {
  'nested-span': 'an emphasis whose text starts or ends with another formatting mark, such as _*text*_, in which Asciidoctor does not recognize the inner span',
  identifier: 'an underscore between a letter or a digit and a formatting mark, such as the wildcard of get_* or a monospace span inside a name',
  'underscore-run': 'three underscores or more in a row, such as a blank to fill in',
  other: 'an underscore next to a formatting mark in another context',
}

const SPAN_LINES = {
  'with-span': 'a line on which Asciidoctor recognizes at least one span (unconstrained spans included)',
}

const SPANS = {
  strong: '*strong*',
  emphasis: '_emphasis_',
  monospace: '`monospace`',
  mark: '#mark#',
  'double-quote': '"`double-quoted`"',
  'single-quote': "'`single-quoted`'",
  boundaries: 'the same number of spans of each kind, with other boundaries',
}

const EFFECTS = {
  'more-spans': 'alpha\\d recognizes more spans than Asciidoctor on the line',
  'fewer-spans': 'alpha\\d recognizes fewer spans than Asciidoctor on the line',
  'other-spans': 'alpha\\d recognizes as many spans as Asciidoctor on the line, but not the same ones',
}

const NAME_CASES = {
  'ascii-word': 'a name made of ASCII letters, digits, underscores, and hyphens',
  'letter-not-ascii': 'a name with a letter that is not ASCII',
  'starts-with-underscore': 'a name that starts with an underscore, which is a word character and not a letter',
  'starts-with-digit': 'a name that starts with a digit',
  'removed-character': 'a name with a character that is not a word character nor a hyphen, such as a space or a dot, which Asciidoctor removes from the name',
  ...GROUPS,
}

const ID_CASES = {
  'ascii-word': 'an id made of ASCII letters, digits, underscores, hyphens, colons, and dots, that starts with a letter, an underscore, or a colon',
  'letter-not-ascii': 'an id with a letter that is not ASCII',
  'starts-with-digit': 'an id that starts with a digit, which is not an anchor for Asciidoctor when it is written with double square brackets',
  'attribute-reference': 'an id with an attribute reference',
  'invalid-character': 'an id with a character that is not a word character, a hyphen, a colon, nor a dot, such as a space',
  ...GROUPS,
}

const TITLE_CASES = {
  'ascii-only': 'a section title made of ASCII characters',
  'letter-not-ascii': 'a section title with a letter that is not ASCII',
  mark: 'a section title with a mark that is not alphabetic, kept in the generated id by Asciidoctor and removed by Asciidoctor.js 4.4.0',
  'variation-selector': 'a section title with a variation selector, kept in the generated id by Asciidoctor although it is invisible, and removed by Asciidoctor.js 4.4.0',
  'decimal-digit': 'a section title with a decimal digit other than 0 to 9, kept in the generated id by Asciidoctor and Asciidoctor.js',
  'other-number': 'a section title with a number that is not a decimal digit, removed from the generated id by Asciidoctor and kept by Asciidoctor.js',
  'connector-punctuation': 'a section title with a connector punctuation other than the underscore, kept in the generated id by Asciidoctor and Asciidoctor.js',
  'id-differs-asciidoctor-js-4.4': 'the id that Asciidoctor.js 4.4.0 generates is not the id that Asciidoctor generates',
  'id-differs-asciidoctor-js-1970': 'the id that Asciidoctor.js generates with asciidoctor/asciidoctor.js#1970 is not the id that Asciidoctor generates',
}

const EM_DASH_CASES = {
  underscore: 'an underscore next to the two hyphens, replaced with an em dash by Asciidoctor and not with alpha\\d',
  mark: 'a mark that is not alphabetic next to the two hyphens, replaced by Asciidoctor and not by Asciidoctor.js 4.4.0',
  'decimal-digit': 'a decimal digit other than 0 to 9 next to the two hyphens, replaced by Asciidoctor and Asciidoctor.js',
  'other-number': 'a number that is not a decimal digit next to the two hyphens, replaced by Asciidoctor.js and not by Asciidoctor',
  'connector-punctuation': 'a connector punctuation other than the underscore next to the two hyphens',
}

const DOCUMENTS = {
  binary: 'files with a NUL character in their first 8000 characters, which are not text and are skipped',
}

// The groups of characters, as classes that need the v flag
const GROUP_CLASSES = {
  mark: `[\\p{M}--\\p{Alphabetic}--[${VARIATION_SELECTORS}]]`,
  'variation-selector': `[${VARIATION_SELECTORS}]`,
  'decimal-digit': '[\\p{Nd}--[0-9]]',
  'other-number': '[\\p{N}--\\p{Nd}--\\p{Alphabetic}]',
  'connector-punctuation': `[${CONNECTORS}]`,
}
const GROUP_TESTS = Object.fromEntries(Object.entries(GROUP_CLASSES).map(([key, cls]) => [key, new RegExp(cls, 'v')]))
const NotAlphabeticMarkRx = /[\p{M}--\p{Alphabetic}]/gv
const NotAsciiRx = /[^\p{ASCII}]/u
const LetterNotAsciiRx = /[\p{Alphabetic}--[A-Za-z]]/v

const passing = (tests, text) => Object.keys(tests).filter((key) => tests[key].test(text))
const codePoint = (ch) => `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`

/**
 * Returns the groups of characters of a text on which the definitions of a word character disagree.
 */
export function groupsOf (text) {
  return NotAsciiRx.test(text) ? passing(GROUP_TESTS, text) : []
}

const SCRIPTS = ['Inherited', 'Latin', 'Greek', 'Cyrillic', 'Hebrew', 'Arabic', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Sinhala', 'Thai', 'Lao', 'Tibetan', 'Myanmar', 'Khmer', 'Hangul', 'Hiragana', 'Katakana', 'Han', 'Common']
const SCRIPT_TESTS = SCRIPTS.map((name) => [name, new RegExp(`\\p{Script=${name}}`, 'u')])
const MARK_NAMES = {
  'U+0300': 'combining grave accent',
  'U+0301': 'combining acute accent',
  'U+0302': 'combining circumflex accent',
  'U+0303': 'combining tilde',
  'U+0308': 'combining diaeresis',
  'U+030A': 'combining ring above',
  'U+030C': 'combining caron',
  'U+0327': 'combining cedilla',
  'U+093C': 'Devanagari nukta',
  'U+094D': 'Devanagari virama',
  'U+3099': 'combining voiced sound mark',
  'U+309A': 'combining semi-voiced sound mark',
  'U+20E3': 'combining enclosing keycap',
  'U+FE0E': 'variation selector-15 (text presentation)',
  'U+FE0F': 'variation selector-16 (emoji presentation)',
}

/**
 * Describes a mark given as a code point (U+0301), with its name when it's a common one and its script.
 */
export function describeMark (value) {
  const ch = String.fromCodePoint(Number.parseInt(value.slice(2), 16))
  const script = SCRIPT_TESTS.find(([, rx]) => rx.test(ch))?.[0]
  const where = script === 'Inherited' ? 'used with several scripts' : script ? `${script} script` : 'another script'
  return MARK_NAMES[value] ? `${MARK_NAMES[value]} (${where})` : where
}

// ── Constrained spans ────────────────────────────────────────────────────────────────────────────────────────────────

// \S in Ruby
const S = '[^ \\t\\r\\n\\f\\v]'
const CONTENT = `(${S}|${S}.*?${S})`
const ATTRLIST = '(?:\\[([^\\]]+)\\])?'

// QUOTE_SUBS without the superscript and the subscript, in the order in which Asciidoctor applies them, where W is \p{Word}
function quoteSubs (W) {
  const constrained = (before, open, close, after) => new RegExp(`(^|[^${W}${before}])${ATTRLIST}${open}${CONTENT}${close}(?![${W}${after}])`, 'gu')
  const unconstrained = (mark) => new RegExp(`\\\\?${ATTRLIST}${mark}(.+?)${mark}`, 'gu')
  return [
    ['strong', false, unconstrained('\\*\\*')],
    ['strong', true, constrained(';:}', '\\*', '\\*', '')],
    ['double-quote', true, constrained(';:}', '"`', '`"', '')],
    ['single-quote', true, constrained(';:`}', "'`", "`'", '')],
    ['monospace', false, unconstrained('``')],
    ['monospace', true, constrained(';:"\'`}', '`', '`', '"\'`')],
    ['emphasis', false, unconstrained('__')],
    ['emphasis', true, constrained(';:}', '_', '_', '')],
    ['mark', false, unconstrained('##')],
    ['mark', true, constrained('&;:}', '#', '#', '')],
  ]
}

const TAGS = {
  strong: ['<strong>', '</strong>'],
  emphasis: ['<em>', '</em>'],
  monospace: ['<code>', '</code>'],
  mark: ['<mark>', '</mark>'],
  'double-quote': ['&#8220;', '&#8221;'],
  'single-quote': ['&#8216;', '&#8217;'],
}
const wrap = (type, content) => `${TAGS[type][0]}${content}${TAGS[type][1]}`
const SPECIAL_CHARS = { '&': '&amp;', '<': '&lt;', '>': '&gt;' }

// Applies the substitutions like Substitutors#convert_quoted_text, so that an unconstrained span is recognized
// before a constrained one, and a span is recognized in the output of the previous ones.
function applyQuotes (text, subs) {
  let out = text.replace(/[&<>]/g, (ch) => SPECIAL_CHARS[ch])
  for (const [type, constrained, rx] of subs) {
    out = out.replace(rx, (match, ...groups) => {
      if (!constrained) return match.startsWith('\\') ? match.slice(1) : wrap(type, groups[1])
      const [before, attrs, content] = groups
      if (match.startsWith('\\')) return attrs === undefined ? match.slice(1) : `[${attrs}]${wrap(type, content)}`
      return `${before}${wrap(type, content)}`
    })
  }
  return out
}

const compileAll = (classes) => Object.entries(classes).map(([key, W]) => [key, quoteSubs(W)])
const WORD_SUBS = quoteSubs(WORD)
const DEFINITION_SUBS = compileAll(DEFINITIONS)
const WITHOUT_SUBS = compileAll(WITHOUT)
const ALPHA_D_SUBS = DEFINITION_SUBS.find(([key]) => key === 'alpha-d')[1]

// A character on which two definitions disagree, directly before an opening mark (or its attribute list) or after a closing one
const DISPUTED = '[[\\p{Pc}\\p{M}\\p{N}]--[0-9]]'
const NearFormattingMarkRx = new RegExp(`${DISPUTED}[\\[\\*_\\\`\\#"']|[\\*_\\\`\\#"']${DISPUTED}`, 'v')

const count = (text, needle) => text.split(needle).length - 1

const MARKS = '[*`#"\']'
const UNDERSCORE_CONTEXT_TESTS = {
  'nested-span': new RegExp(`(?:^|[^\\w])_${MARKS}[^ \\t]|[^ \\t]${MARKS}_(?!\\w)`),
  identifier: new RegExp(`[A-Za-z0-9]_${MARKS}|${MARKS}_[A-Za-z0-9]`),
  'underscore-run': /_{3,}/,
}

/**
 * Returns the contexts in which an underscore is next to a formatting mark.
 */
export function underscoreContexts (text) {
  const contexts = passing(UNDERSCORE_CONTEXT_TESTS, text)
  return contexts.length ? contexts : ['other']
}

const FormattingMarkRx = /[*_`#]/
const SpanRx = /<(?:strong|em|code|mark)>|&#82(?:20|16);/

/**
 * Tells whether Asciidoctor recognizes at least one span on a line.
 */
export function hasSpan (text) {
  return FormattingMarkRx.test(text) && SpanRx.test(applyQuotes(text, WORD_SUBS))
}

/**
 * Compares the spans that a line gets with \p{Word} and with the other definitions.
 * Returns undefined when every definition gives the same result.
 */
export function compareSpans (text) {
  if (!NearFormattingMarkRx.test(text)) return undefined
  const reference = applyQuotes(text, WORD_SUBS)
  const differing = (all) => all.filter(([, subs]) => applyQuotes(text, subs) !== reference).map(([key]) => key)
  const definitions = differing(DEFINITION_SUBS)
  if (!definitions.length) return undefined
  const result = { definitions, causes: differing(WITHOUT_SUBS), spans: [], effect: undefined }
  if (result.causes.includes('underscore')) result.underscore = underscoreContexts(text)
  if (definitions.includes('alpha-d')) {
    const alphaD = applyQuotes(text, ALPHA_D_SUBS)
    const deltas = Object.keys(TAGS).map((type) => [type, count(alphaD, TAGS[type][0]) - count(reference, TAGS[type][0])])
    result.spans = deltas.filter(([, delta]) => delta !== 0).map(([type]) => type)
    if (!result.spans.length) result.spans = ['boundaries']
    const total = deltas.reduce((sum, [, delta]) => sum + delta, 0)
    result.effect = total > 0 ? 'more-spans' : total < 0 ? 'fewer-spans' : 'other-spans'
  }
  return result
}

// ── Names, ids, section titles, and em dashes ────────────────────────────────────────────────────────────────────────

// AttributeEntryRx, where the name starts with a word character and continues up to the next colon
const AttributeEntryRx = new RegExp(`^:(!?[${WORD}][^:]*):(?:[ \\t]+.*)?$`, 'u')
// InvalidAttributeNameCharsRx
const InvalidNameCharRx = new RegExp(`[^${WORD}\\-]`, 'u')
const AsciiNameRx = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/

/**
 * Classifies the name of an attribute entry. Returns undefined when the line isn't an attribute entry.
 */
export function attributeName (text) {
  if (text.charCodeAt(0) !== 58) return undefined
  const m = AttributeEntryRx.exec(text)
  if (!m) return undefined
  const name = m[1].replace(/^!|!$/g, '')
  if (!name) return undefined
  const cases = AsciiNameRx.test(name) ? ['ascii-word'] : []
  if (LetterNotAsciiRx.test(name)) cases.push('letter-not-ascii')
  if (name.startsWith('_')) cases.push('starts-with-underscore')
  if (/^\d/.test(name)) cases.push('starts-with-digit')
  if (InvalidNameCharRx.test(name)) cases.push('removed-character')
  return [...cases, ...groupsOf(name)]
}

// The anchors ([[id]], [[[id]]], and anchor:id[]) and the id of the shorthand of an attribute list ([#id]).
// The patterns are more lenient than InlineAnchorRx and BlockAttributeListRx, to find the ids that Asciidoctor rejects.
// An anchor is not read after a colon, since latexmath:[[0.5, 2.0\]] is the text of a macro.
const AnchorRx = /(?<!:)\[\[\[?([^\s[\],][^[\],]*?)(?:,[^\]]*)?\]\]|\banchor:([^\s[]+)\[/g
// The shorthand is only read in a block attribute line and before a formatting mark, since [#123] is also a common link text.
const BlockShorthandRx = /^\[[\w-]*#([^\s\].%,#=]+)[^\]]*\]$/
const InlineShorthandRx = /\[[\w-]*#([^\s\].%,#=]+)[^\]]*\](?=[*_`#])/g
const AsciiIdRx = /^[A-Za-z_:][\w\-:.]*$/
const InvalidIdCharRx = new RegExp(`[^${WORD}\\-:.]`, 'u')

/**
 * Classifies the ids that a line declares.
 */
export function idsOf (text) {
  if (!text.includes('[') && !text.includes('anchor:')) return []
  const cases = new Set()
  const ids = [...text.matchAll(AnchorRx)].map((m) => m[1] ?? m[2])
  const block = BlockShorthandRx.exec(text)
  if (block) ids.push(block[1])
  else ids.push(...[...text.matchAll(InlineShorthandRx)].map((m) => m[1]))
  for (const id of ids) {
    if (AsciiIdRx.test(id)) cases.add('ascii-word')
    if (LetterNotAsciiRx.test(id)) cases.add('letter-not-ascii')
    if (/^\d/.test(id)) cases.add('starts-with-digit')
    if (id.includes('{')) cases.add('attribute-reference')
    else if (InvalidIdCharRx.test(id)) cases.add('invalid-character')
    for (const group of groupsOf(id)) cases.add(group)
  }
  return [...cases]
}

// ExtAtxSectionTitleRx
const SectionTitleRx = /^(=={0,5}|##{0,5})[ \t]+(.+?)(?:[ \t]+\1)?$/
// InvalidSectionIdCharsRx, where W is \p{Word}
const invalidSectionIdChars = (W) => new RegExp(`<[^>]+>|&(?:[a-z][a-z]+\\d{0,2}|#\\d\\d\\d{0,4}|#x[\\da-f][\\da-f][\\da-f]{0,3});|[^ ${W}\\-.]+?`, 'gu')
const WORD_ID_CHARS = invalidSectionIdChars(WORD)
const DEFINITION_ID_CHARS = ['asciidoctor-js-4.4', 'asciidoctor-js-1970'].map((key) => [key, invalidSectionIdChars(DEFINITIONS[key])])

/**
 * Classifies a section title, from the id that Section.generate_id gives it. Returns undefined when the line isn't a section title.
 */
export function sectionTitle (text) {
  const first = text.charCodeAt(0)
  if (first !== 61 && first !== 35) return undefined
  const m = SectionTitleRx.exec(text)
  if (!m) return undefined
  // the id is generated from the title in lowercase, and the lowercase of some letters has a combining mark (İ)
  const title = m[2].toLowerCase()
  if (!NotAsciiRx.test(title)) return ['ascii-only']
  const cases = LetterNotAsciiRx.test(title) ? ['letter-not-ascii'] : []
  cases.push(...groupsOf(title))
  const reference = title.replace(WORD_ID_CHARS, '')
  for (const [key, rx] of DEFINITION_ID_CHARS) {
    if (title.replace(rx, '') !== reference) cases.push(`id-differs-${key}`)
  }
  return cases.length ? cases : ['ascii-only']
}

// A word character of any definition
const ANY_WORD = '\\p{Alphabetic}\\p{M}\\p{N}\\p{Pc}'
// The replacement of two hyphens between two word characters (REPLACEMENTS in lib/asciidoctor.rb)
const EM_DASH_CLASSES = {
  underscore: '[_]',
  mark: '[\\p{M}--\\p{Alphabetic}]',
  'decimal-digit': GROUP_CLASSES['decimal-digit'],
  'other-number': GROUP_CLASSES['other-number'],
  'connector-punctuation': GROUP_CLASSES['connector-punctuation'],
}
const EM_DASH_TESTS = Object.fromEntries(
  Object.entries(EM_DASH_CLASSES).map(([key, cls]) => [key, new RegExp(`${cls}\\\\?--(?=[${ANY_WORD}])|[${ANY_WORD}]\\\\?--(?=${cls})`, 'v')])
)

/**
 * Returns the groups of characters that decide whether two hyphens are replaced with an em dash.
 */
export function emDashes (text) {
  if (!text.includes('--') || !passing(EM_DASH_TESTS, text).length) return []
  // the replacement is applied after the quotes substitution, in which the underscore of an emphasis is gone
  return passing(EM_DASH_TESTS, applyQuotes(text, WORD_SUBS))
}

// ── Documents ────────────────────────────────────────────────────────────────────────────────────────────────────────

// The delimiter of a listing, literal, passthrough, or comment block, or of a fenced code block
const VerbatimDelimiterRx = /^(?:-{4,}|\.{4,}|\+{4,}|\/{4,}|```.*)$/
// The lines to which the quotes substitution doesn't apply (line comment, block attribute line, block macro, directive,
// and the delimiter of a quote, sidebar, or example block)
const NotTextRx = /^(?:\/\/|\[.*\]$|\w+::\S*\[.*\]$|(?:_{4,}|\*{4,}|={4,})$)/

/**
 * Analyzes a line that isn't in a verbatim block. Returns undefined when the line has nothing to report.
 */
export function analyzeLine (text) {
  if (!text) return undefined
  const record = {}
  const nonAscii = NotAsciiRx.test(text)
  if (nonAscii) {
    const characters = passing(GROUP_TESTS, text)
    if (characters.length) {
      record.characters = characters
      const marks = text.match(NotAlphabeticMarkRx)
      if (marks) record.marks = [...new Set(marks.map(codePoint))]
    }
  }
  const name = attributeName(text)
  if (name) {
    record.name = name
  } else {
    const ids = idsOf(text)
    if (ids.length) record.ids = ids
    const title = sectionTitle(text)
    if (title) record.title = title
    if (!NotTextRx.test(text)) {
      const spans = compareSpans(text)
      if (spans) record.spans = spans
      if (hasSpan(text)) record.span = 'with-span'
      const emDash = emDashes(text)
      if (emDash.length) record.emDash = emDash
    }
  }
  return Object.keys(record).length ? record : undefined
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
  const records = []
  let delimiter
  lines.forEach((text, idx) => {
    if (delimiter) {
      if (text === delimiter) delimiter = undefined
      return
    }
    if (VerbatimDelimiterRx.test(text)) {
      // a fenced code block is closed by three backticks, whatever follows the ones that open it
      delimiter = text.startsWith('`') ? '```' : text
      return
    }
    const record = analyzeLine(text)
    if (record) records.push({ line: idx + 1, record })
  })
  return records
}

export function classify (record) {
  if (record.document) return { document: record.document }
  return {
    character: record.characters,
    mark: record.marks,
    definition: record.spans?.definitions,
    cause: record.spans?.causes,
    'alpha-d-span': record.spans?.spans,
    'alpha-d-effect': record.spans?.effect,
    'underscore-context': record.spans?.underscore,
    'span-line': record.span,
    'attribute-name': record.name,
    id: record.ids,
    'section-title': record.title,
    'em-dash': record.emDash,
  }
}

/**
 * Shortens the line of an example.
 */
export function formatExample (text) {
  const chars = [...text]
  return chars.length > 160 ? `${chars.slice(0, 160).join('')}…` : text
}

export default {
  name: 'word-characters',
  description: 'Characters on which the definitions of a word character disagree, where the syntax depends on them',
  dimensions: [
    { key: 'character', title: 'Lines that contain a character on which the definitions disagree', describe: (v) => GROUPS[v] },
    { key: 'mark', title: 'Marks that are not alphabetic', describe: describeMark },
    { key: 'definition', title: 'Lines whose spans change when \\p{Word} is replaced with another definition', describe: (v) => DEFINITION_NAMES[v] },
    { key: 'cause', title: 'Characters that decide a span, since the result changes when they are not word characters', describe: (v) => CAUSES[v] },
    { key: 'alpha-d-span', title: 'Spans that change with alpha\\d', describe: (v) => SPANS[v] },
    { key: 'alpha-d-effect', title: 'Effect of alpha\\d on a line', describe: (v) => EFFECTS[v] },
    { key: 'underscore-context', title: 'Context of the underscore that decides a span', describe: (v) => UNDERSCORE_CONTEXTS[v] },
    { key: 'span-line', title: 'Lines with a span, to compare with', describe: (v) => SPAN_LINES[v] },
    { key: 'attribute-name', title: 'Names of attribute entries', describe: (v) => NAME_CASES[v] },
    { key: 'id', title: 'Ids of anchors and of attribute lists', describe: (v) => ID_CASES[v] },
    { key: 'section-title', title: 'Section titles, from which an id is generated', describe: (v) => TITLE_CASES[v] },
    { key: 'em-dash', title: 'Two hyphens next to a character on which the definitions disagree', describe: (v) => EM_DASH_CASES[v] },
    { key: 'document', title: 'Skipped files', describe: (v) => DOCUMENTS[v] },
  ],
  formatExample,
  extractDocument,
  classify,
}
